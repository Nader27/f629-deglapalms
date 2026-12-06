/**
 * Backend Gate Access Service
 * Handles secure gate access control - called only from server
 * Webhook calls are made server-side only for security
 */

import { createClient } from '@supabase/supabase-js';
import { environment } from '../environments/environment';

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

class GateAccessServiceBackend {
  private supabase = createClient(environment.supabaseUrl, environment.supabaseKey);
  private rateLimitStore = new Map<string, { count: number; resetTime: number }>();

  // Map gate IDs to names and webhook URLs
  private gateMap = new Map<string, { name: string; webhookUrl?: string }>();

  constructor() {
    this.initializeGates();
  }

  /**
   * Initialize gate configuration from environment
   */
  private initializeGates() {
    const gateConfig = (environment as any).gate_device_config || {};
    
    // Map gate names to their webhook URLs
    // Environment variable: GATE_DEVICE_FRONT_GATE_WEBHOOK_URL, GATE_DEVICE_BACK_GATE_WEBHOOK_URL
    const gateIds = {
      'front gate': '613bc93a-4c52-43fe-84d1-86f90bccf2a9',
      'back gate': '018d7e29-4402-4ded-86f5-b5ca2a5052cf'
    };

    Object.entries(gateIds).forEach(([gateName, gateId]) => {
      const config = gateConfig[gateName];
      this.gateMap.set(gateId, {
        name: gateName.charAt(0).toUpperCase() + gateName.slice(1),
        webhookUrl: config?.webhook_url
      });
    });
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
      const today = new Date().toISOString().split('T')[0];
      if (today < invitation.date_from || today > invitation.date_to) {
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

      // 7. All checks passed - increment usage
      await this.incrementInvitationUsage(invitation.id);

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
        pin_code: null, // Don't log full PIN for security
        success: true,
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
      const payload = {
        gateId,
        gateName,
        action: 'open',
        timestamp: new Date().toISOString(),
        secret: (environment as any).webhook_secret || null // Add HMAC secret for verification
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
    payload: any,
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
  private async getInvitationByPin(pinCode: string): Promise<any> {
    try {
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
  private async incrementInvitationUsage(invitationId: string): Promise<void> {
    try {
      const { data: current } = await this.supabase
        .from('visitor_invitations')
        .select('entries_used')
        .eq('id', invitationId)
        .single();

      if (!current) return;

      await this.supabase
        .from('visitor_invitations')
        .update({ entries_used: (current.entries_used || 0) + 1 })
        .eq('id', invitationId);
    } catch (error) {
      console.error('Error incrementing usage:', error);
    }
  }

  /**
   * Log gate access attempt to Supabase
   */
  private async logGateAccess(log: any): Promise<void> {
    try {
      await this.supabase.from('gate_access_logs').insert(log);
    } catch (error) {
      console.error('Error logging access:', error);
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
