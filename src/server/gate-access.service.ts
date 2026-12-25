/**
 * Backend Gate Access Service
 * Handles secure gate access control - called only from server
 * Webhook calls are made server-side only for security
 */

import { createClient } from '@supabase/supabase-js';
import { environment } from '../environments/environment';
import { GATES } from '../app/models/gates';

export interface GateAccessRequest {
  gate_id: string;
  pin_code: string;
  apartment_number?: number;
  visitor_name?: string;
  ip_address?: string;
}

export interface GateAccessResponse {
  success: boolean;
  gateId?: string;
  gateName?: string;
  message?: string;
  errorCode?: string;
  error?: string;
}

interface PinInvitation {
  id: string;
  apartment_number: number;
  visitor_name: string;
  gate_id: string;
  pin_code: string;
  date_from: string;
  date_to: string;
  max_entries: number;
  entries_used: number;
}

interface GateAccessLogEntry {
  gate_id: string;
  success: boolean;
  access_type?: 'pin' | 'request' | 'admin' | null;
  source_id?: string | null;
  apartment_number?: number | null;
  visitor_name?: string | null;
  pin_code?: string | null;
  error_code?: string | null;
  error_message?: string | null;
  ip_address?: string | null;
  granted_by?: string | null;
}

/** Optional keys injected by scripts/set-env.mjs on top of the base environment. */
const gateEnv = environment as typeof environment & {
  gate_device_config?: Record<string, { webhook_url?: string; device_type?: string; switch_id?: number; pulse_seconds?: number }>;
  webhook_secret?: string;
};

class GateAccessServiceBackend {
  private supabase = createClient(environment.supabaseUrl, environment.supabaseKey);
  private rateLimitStore = new Map<string, { count: number; resetTime: number }>();
  private openedRequests = new Set<string>();

  // Map gate IDs to names and webhook URLs
  private gateMap = new Map<string, { name: string; webhookUrl?: string; deviceType: string; switchId: number; pulseSeconds: number }>();

  constructor() {
    this.initializeGates();
  }

  /**
   * Initialize gate configuration from environment
   */
  private initializeGates() {
    const gateConfig = gateEnv.gate_device_config || {};

    // gate_device_config is keyed by lowercase gate name (see scripts/set-env.mjs)
    for (const gate of GATES) {
      const config = gateConfig[gate.name.toLowerCase()];
      this.gateMap.set(gate.id, {
        name: gate.name,
        webhookUrl: config?.webhook_url,
        deviceType: String(config?.device_type ?? 'mock').toLowerCase(),
        switchId: Number(config?.switch_id ?? 0),
        pulseSeconds: Number(config?.pulse_seconds ?? 1),
      });
    }
  }

  /** Verifies a Supabase access token belongs to a signed-in admin. */
  async isAdminToken(token: string): Promise<boolean> {
    const { data, error } = await this.supabase.auth.getUser(token);
    return !error && !!data.user;
  }

  /** Admin-initiated open (already authorized by the caller). */
  async openGateAsAdmin(gateId: string, adminEmail: string | null): Promise<{ success: boolean; error?: string }> {
    const gateInfo = this.gateMap.get(gateId);
    if (!gateInfo) return { success: false, error: 'Unknown gate' };
    const result = await this.sendWebhookToDevice(gateId, gateInfo.name);
    await this.logGateAccess({
      gate_id: gateId,
      visitor_name: 'Admin',
      success: result.success,
      access_type: 'admin',
      granted_by: adminEmail,
      error_code: result.success ? null : 'DEVICE_ERROR',
      error_message: result.success ? null : result.error ?? null,
    });
    return result;
  }

  /** Email of the signed-in admin behind a Supabase access token, or null. */
  async getAdminEmail(token: string): Promise<string | null> {
    const { data, error } = await this.supabase.auth.getUser(token);
    return error || !data.user ? null : data.user.email ?? '';
  }

  /** Webhook configuration for the admin UI. URLs are masked: webhook paths and queries often carry device tokens. */
  getWebhookStatus(): { gate_id: string; name: string; configured: boolean; url: string | null; secret_configured: boolean }[] {
    const secret = !!gateEnv.webhook_secret;
    return [...this.gateMap.entries()].map(([gate_id, g]) => ({
      gate_id,
      name: g.name,
      configured: !!g.webhookUrl,
      url: g.webhookUrl ? this.maskUrl(g.webhookUrl) : null,
      secret_configured: secret,
    }));
  }

  private maskUrl(raw: string): string {
    try {
      const u = new URL(raw);
      const path = u.pathname.split('/').map(s => (s.length > 6 ? `${s.slice(0, 3)}…` : s)).join('/');
      return `${u.protocol}//${u.host}${path === '/' ? '' : path}${u.search ? '?…' : ''}`;
    } catch {
      return 'invalid URL';
    }
  }

  /**
   * Attempt to access a gate with a PIN code (SERVER-SIDE ONLY)
   * @param request Gate access request with PIN
   * @returns Access result with gate open command if successful
   */
  async attemptAccess(request: GateAccessRequest): Promise<GateAccessResponse> {
    const { gate_id, pin_code, ip_address } = request;
    const rateLimitKey = `pin:${gate_id}:${ip_address || 'unknown'}`;

    try {
      // 1. Check rate limiting (3 failed attempts = 15 min cooldown)
      if (this.isRateLimited(rateLimitKey)) {
        await this.logGateAccess({
          gate_id,
          success: false,
          error_code: 'RATE_LIMITED',
          error_message: 'Too many failed attempts',
          ip_address: ip_address || null
        });

        return {
          success: false,
          errorCode: 'RATE_LIMITED',
          error: 'Too many failed attempts. Please try again later.'
        };
      }

      // 1b. Shared lockout from the database (works across serverless instances and rotating IPs)
      if (await this.isBlockedInDatabase(gate_id, ip_address)) {
        return {
          success: false,
          errorCode: 'RATE_LIMITED',
          error: 'Too many failed attempts. Please try again later.'
        };
      }

      // 2. Validate PIN format
      if (!/^\d{6}$/.test(pin_code)) {
        this.recordFailedAttempt(rateLimitKey);
        await this.logGateAccess({
          gate_id,
          success: false,
          error_code: 'INVALID_PIN_FORMAT',
          error_message: 'PIN must be 6 digits',
          ip_address: ip_address || null
        });

        return {
          success: false,
          errorCode: 'INVALID_PIN_FORMAT',
          error: 'Invalid PIN format'
        };
      }

      // 3. Find invitation by PIN in Supabase
      const invitation = await this.getInvitationByPin(pin_code);
      if (!invitation) {
        this.recordFailedAttempt(rateLimitKey);
        await this.logGateAccess({
          gate_id,
          success: false,
          error_code: 'INVALID_PIN',
          error_message: 'PIN not found or not approved',
          ip_address: ip_address || null
        });

        return {
          success: false,
          errorCode: 'INVALID_PIN',
          error: 'Invalid PIN'
        };
      }

      // 4. Verify gate matches
      if (invitation.gate_id !== gate_id) {
        this.recordFailedAttempt(rateLimitKey);
        await this.logGateAccess({
          gate_id,
          success: false,
          error_code: 'WRONG_GATE',
          error_message: 'PIN is for a different gate',
          ip_address: ip_address || null
        });

        return {
          success: false,
          errorCode: 'WRONG_GATE',
          error: 'This PIN is for a different gate'
        };
      }

      // 5. Check date range
      const now = Date.now();
      if (now < new Date(invitation.date_from).getTime() || now > new Date(invitation.date_to).getTime()) {
        this.recordFailedAttempt(rateLimitKey);
        await this.logGateAccess({
          gate_id,
          success: false,
          error_code: 'EXPIRED',
          error_message: 'Invitation expired or not yet valid',
          ip_address: ip_address || null
        });

        return {
          success: false,
          errorCode: 'EXPIRED',
          error: 'This invitation has expired or is not yet valid'
        };
      }

      // 6. Check entry limit
      if (invitation.entries_used >= invitation.max_entries) {
        this.recordFailedAttempt(rateLimitKey);
        await this.logGateAccess({
          gate_id,
          success: false,
          error_code: 'EXHAUSTED',
          error_message: 'Maximum entries exceeded',
          ip_address: ip_address || null
        });

        return {
          success: false,
          errorCode: 'EXHAUSTED',
          error: 'Maximum entries already used'
        };
      }

      // 7. All checks passed - count the use (atomic; fails if another request used the last entry)
      if (!(await this.incrementInvitationUsage(invitation.id))) {
        return {
          success: false,
          errorCode: 'EXHAUSTED',
          error: 'Maximum entries already used'
        };
      }

      // 8. Send webhook to device (SERVER-SIDE ONLY - SECURE)
      const gateInfo = this.gateMap.get(gate_id);
      const webhookResult = await this.sendWebhookToDevice(gate_id, gateInfo?.name || 'Unknown Gate');

      if (!webhookResult.success) {
        // Log but don't fail - gate might be opening despite webhook response
        console.error(`Webhook error for gate ${gate_id}: ${webhookResult.error}`);
      }

      // 9. Reset rate limit on success
      this.resetRateLimit(rateLimitKey);

      // 10. Log successful access
      await this.logGateAccess({
        gate_id,
        source_id: invitation.id,
        visitor_name: invitation.visitor_name,
        apartment_number: invitation.apartment_number,
        pin_code: `••${pin_code.slice(-2)}`, // never log the full PIN
        success: true,
        access_type: 'pin',
        granted_by: await this.approverEmail('visitor_invitations', 'reviewed_by_email', invitation.id),
        error_message: null,
        ip_address: ip_address || null
      });

      return {
        success: true,
        gateId: gate_id,
        gateName: gateInfo?.name,
        message: 'Gate opening...'
      };
    } catch (error) {
      console.error('Gate access error:', error);
      await this.logGateAccess({
        gate_id,
        success: false,
        error_code: 'SERVER_ERROR',
        error_message: error instanceof Error ? error.message : 'Server error',
        ip_address: ip_address || null
      });

      return {
        success: false,
        errorCode: 'SERVER_ERROR',
        error: 'Internal server error'
      };
    }
  }

  /**
   * Open the gate for an admin-approved access request (SERVER-SIDE ONLY).
   * The request must be approved and still inside its 30 minute window; each request opens the gate once.
   */
  async openForApprovedRequest(requestId: string): Promise<GateAccessResponse> {
    if (this.openedRequests.has(requestId)) {
      return { success: false, errorCode: 'ALREADY_USED', error: 'This request was already used' };
    }
    const { data, error } = await this.supabase
      .from('gate_access_requests')
      .select('id, gate_id, status, expires_at')
      .eq('id', requestId)
      .maybeSingle();
    if (error || !data) {
      return { success: false, errorCode: 'NOT_FOUND', error: 'Request not found' };
    }
    if (data.status !== 'approved') {
      return { success: false, errorCode: 'NOT_APPROVED', error: 'Request is not approved' };
    }
    if (new Date(data.expires_at).getTime() <= Date.now()) {
      return { success: false, errorCode: 'EXPIRED', error: 'Request expired' };
    }
    this.openedRequests.add(requestId);
    const gateInfo = this.gateMap.get(data.gate_id);
    const result = await this.sendWebhookToDevice(data.gate_id, gateInfo?.name || 'Unknown Gate');
    if (!result.success) {
      console.error(`Webhook error for gate ${data.gate_id}: ${result.error}`);
    }
    await this.logGateAccess({
      gate_id: data.gate_id,
      source_id: null,
      visitor_name: 'Access request',
      pin_code: null,
      success: result.success,
      access_type: 'request',
      granted_by: await this.approverEmail('gate_access_requests', 'decided_by_email', data.id),
      error_message: result.success ? null : result.error ?? null,
      error_code: result.success ? null : 'DEVICE_ERROR',
      ip_address: null
    });
    return { success: true, gateId: data.gate_id, gateName: gateInfo?.name, message: 'Gate opening...' };
  }

  /**
   * Send webhook to device - CALLED ONLY FROM BACKEND
   * This keeps the device control secure and hidden from frontend
   */
  private async sendWebhookToDevice(gateId: string, gateName: string): Promise<{ success: boolean; error?: string }> {
    try {
      const gateInfo = this.gateMap.get(gateId);
      if (!gateInfo?.webhookUrl) {
        return {
          success: false,
          error: 'Webhook URL not configured for this gate'
        };
      }

      // Build secure payload
      // Shelly Gen2/Gen3 RPC: turn the relay on and let the device switch it back off after the pulse.
      const payload = gateInfo.deviceType === 'shelly'
        ? {
            id: 1,
            method: 'Switch.Set',
            params: { id: gateInfo.switchId, on: true, toggle_after: gateInfo.pulseSeconds },
          }
        : {
            gateId,
            gateName,
            action: 'open',
            timestamp: new Date().toISOString(),
            secret: gateEnv.webhook_secret || null // Add HMAC secret for verification
          };

      // Send webhook with retry logic
      return await this.sendWithRetry(gateInfo.webhookUrl, payload, 3);
    } catch (error) {
      console.error('Webhook error:', error);
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Send webhook with retry logic
   */
  private async sendWithRetry(
    url: string,
    payload: Record<string, unknown>,
    maxRetries: number = 3
  ): Promise<{ success: boolean; error?: string }> {
    let lastError: string = '';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'BuildingGateAccess/1.0'
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(5000) // 5 second timeout
        });

        if (response.ok) {
          return { success: true };
        }

        lastError = `HTTP ${response.status}`;

        // Don't retry on client errors (4xx) except 429 (rate limit)
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          break;
        }

        // If not last attempt, wait with exponential backoff
        if (attempt < maxRetries) {
          const delay = 1000 * Math.pow(2, attempt);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'Unknown error';

        // If not last attempt, wait
        if (attempt < maxRetries) {
          const delay = 1000 * Math.pow(2, attempt);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    return {
      success: false,
      error: `Webhook failed after ${maxRetries + 1} attempts: ${lastError}`
    };
  }

  /**
   * Fetch invitation by PIN from Supabase
   */
  private async getInvitationByPin(pinCode: string): Promise<PinInvitation | null> {
    try {
      // RLS hides expired invitations from anon, so a SECURITY DEFINER lookup lets us report "expired" instead of "invalid"
      const rpc = await this.supabase.rpc('find_approved_invitation_by_pin', { p_pin: pinCode });
      if (!rpc.error) {
        const row = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
        return row ?? null;
      }

      const { data, error } = await this.supabase
        .from('visitor_invitations')
        .select('id, apartment_number, visitor_name, gate_id, pin_code, date_from, date_to, max_entries, entries_used')
        .eq('pin_code', pinCode)
        .eq('status', 'approved')
        .single();

      if (error) {
        console.error('Error fetching invitation:', error);
        return null;
      }

      return data;
    } catch (error) {
      console.error('Error in getInvitationByPin:', error);
      return null;
    }
  }

  /**
   * Increment invitation usage counter
   */
  private async incrementInvitationUsage(invitationId: string): Promise<boolean> {
    try {
      const { data, error } = await this.supabase.rpc('consume_visitor_invitation', { p_id: invitationId });
      if (error) {
        console.error('Error incrementing usage:', error);
        return false;
      }
      return data !== null;
    } catch (error) {
      console.error('Error incrementing usage:', error);
      return false;
    }
  }

  /** Best-effort lookup of the approving admin's email; never blocks access (column comes from migration 006). */
  private async approverEmail(table: string, column: string, id: string): Promise<string | null> {
    try {
      const { data, error } = await this.supabase.from(table).select(column).eq('id', id).maybeSingle();
      return error ? null : ((data as Record<string, string | null> | null)?.[column] ?? null);
    } catch {
      return null;
    }
  }

  /**
   * Log gate access attempt to Supabase
   */
  private async logGateAccess(log: GateAccessLogEntry): Promise<void> {
    try {
      const { error } = await this.supabase.rpc('log_gate_access', {
        p_gate_id: log.gate_id,
        p_success: !!log.success,
        p_access_type: log.access_type ?? null,
        p_source_id: log.source_id ?? null,
        p_apartment_number: log.apartment_number ?? null,
        p_visitor_name: log.visitor_name ?? null,
        p_pin_code: log.pin_code ?? null,
        p_error_code: log.error_code ?? null,
        p_error_message: log.error_message ?? null,
        p_ip_address: log.ip_address ?? null,
        p_granted_by: log.granted_by ?? null,
      });
      if (error) console.error('Error logging access:', error);
    } catch (error) {
      console.error('Error logging access:', error);
    }
  }

  /** Fails open if the function is missing so a deployment without the SQL update keeps working. */
  private async isBlockedInDatabase(gateId: string, ip?: string): Promise<boolean> {
    try {
      const { data, error } = await this.supabase.rpc('pin_attempts_blocked', { p_gate_id: gateId, p_ip: ip ?? '' });
      return !error && data === true;
    } catch {
      return false;
    }
  }

  /**
   * Rate limiting: check if key is blocked
   */
  private isRateLimited(key: string): boolean {
    const record = this.rateLimitStore.get(key);
    if (!record) return false;

    // If reset time passed, remove and allow
    if (Date.now() > record.resetTime) {
      this.rateLimitStore.delete(key);
      return false;
    }

    // Still blocked
    return true;
  }

  /**
   * Record failed attempt and block if threshold reached
   */
  private recordFailedAttempt(key: string): void {
    const record = this.rateLimitStore.get(key) || { count: 0, resetTime: 0 };
    record.count++;

    // After 3 failed attempts, block for 15 minutes
    if (record.count >= 3) {
      record.resetTime = Date.now() + 15 * 60 * 1000; // 15 minutes
    }

    this.rateLimitStore.set(key, record);
  }

  /**
   * Reset rate limit for a key
   */
  private resetRateLimit(key: string): void {
    this.rateLimitStore.delete(key);
  }
}

// Export singleton instance
export const gateAccessService = new GateAccessServiceBackend();
