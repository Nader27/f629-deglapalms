import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { PinGeneratorService } from './pin-generator.service';
import { RateLimitService } from './rate-limit.service';
import { WebhookService } from './webhook.service';
import { VisitorInvitation, GateAccessLog } from '../models/visitor-access';

/**
 * Gate Access Service
 * Orchestrates visitor access control:
 * - Validates PINs
 * - Checks expiration and usage limits
 * - Triggers gate webhooks
 * - Logs all access attempts
 */

export interface GateAccessValidation {
  valid: boolean;
  invitationId?: string;
  visitorName?: string;
  apartmentNumber?: number;
  gateName?: string;
  error?: string;
  errorCode?: string;
}

@Injectable({ providedIn: 'root' })
export class GateAccessService {
  private supabase = inject(SupabaseService);
  private pinGenerator = inject(PinGeneratorService);
  private rateLimit = inject(RateLimitService);
  private webhook = inject(WebhookService);

  /**
   * Attempt to access a gate with a PIN code
   * @param gateId The gate UUID
   * @param pinCode The 6-digit PIN code
   * @param ipAddress Optional IP address for rate limiting
   * @returns Access validation result
   */
  async attemptAccess(gateId: string, pinCode: string, ipAddress?: string): Promise<GateAccessValidation> {
    const rateKey = `pin:${pinCode}:${ipAddress || 'unknown'}`;
    const timestamp = new Date().toISOString();

    // Check rate limiting
    if (this.rateLimit.isRateLimited(rateKey)) {
      const timeRemaining = this.rateLimit.getTimeUntilUnblocked(rateKey);
      await this.supabase.logGateAccess({
        gate_id: gateId,
        source_id: null,
        visitor_name: null,
        apartment_number: null,
        pin_code: null,
        success: false,
        error_code: 'RATE_LIMIT',
        error_message: `Too many failed attempts. Try again in ${Math.ceil(timeRemaining / 1000)} seconds.`,
        ip_address: ipAddress || null,
      });

      return {
        valid: false,
        error: `Rate limited. Try again in ${Math.ceil(timeRemaining / 1000)} seconds.`,
        errorCode: 'RATE_LIMIT',
      };
    }

    // Validate PIN format
    if (!this.pinGenerator.isValidPin(pinCode)) {
      this.rateLimit.recordFailedAttempt(rateKey);
      await this.supabase.logGateAccess({
        gate_id: gateId,
        source_id: null,
        visitor_name: null,
        apartment_number: null,
        pin_code: null,
        success: false,
        error_code: 'INVALID_PIN',
        error_message: 'Invalid PIN format',
        ip_address: ipAddress || null,
      });

      return {
        valid: false,
        error: 'Invalid PIN format',
        errorCode: 'INVALID_PIN',
      };
    }

    // Look up invitation by PIN
    const invitation = await this.supabase.getVisitorInvitationByPin(pinCode);
    if (!invitation) {
      this.rateLimit.recordFailedAttempt(rateKey);
      await this.supabase.logGateAccess({
        gate_id: gateId,
        source_id: null,
        visitor_name: null,
        apartment_number: null,
        pin_code: null,
        success: false,
        error_code: 'INVALID_PIN',
        error_message: 'PIN code not found or not approved',
        ip_address: ipAddress || null,
      });

      return {
        valid: false,
        error: 'PIN code not found or not approved',
        errorCode: 'INVALID_PIN',
      };
    }

    // Check if PIN is for the correct gate
    if (invitation.gate_id !== gateId) {
      this.rateLimit.recordFailedAttempt(rateKey);
      await this.supabase.logGateAccess({
        gate_id: gateId,
        source_id: invitation.id,
        visitor_name: invitation.visitor_name,
        apartment_number: invitation.apartment_number,
        pin_code: null,
        success: false,
        error_code: 'WRONG_GATE',
        error_message: `This PIN is for a different gate`,
        ip_address: ipAddress || null,
      });

      return {
        valid: false,
        error: 'This PIN is not valid for this gate',
        errorCode: 'WRONG_GATE',
      };
    }

    // Check expiration date
    const now = Date.now();
    if (now < new Date(invitation.date_from).getTime() || now > new Date(invitation.date_to).getTime()) {
      this.rateLimit.recordFailedAttempt(rateKey);
      await this.supabase.logGateAccess({
        gate_id: gateId,
        source_id: invitation.id,
        visitor_name: invitation.visitor_name,
        apartment_number: invitation.apartment_number,
        pin_code: null,
        success: false,
        error_code: 'EXPIRED',
        error_message: `Invitation expired or not yet valid (valid from ${invitation.date_from} to ${invitation.date_to})`,
        ip_address: ipAddress || null,
      });

      return {
        valid: false,
        error: 'Invitation expired or not yet valid',
        errorCode: 'EXPIRED',
      };
    }

    // Check entry limit not exceeded
    if (invitation.entries_used >= invitation.max_entries) {
      this.rateLimit.recordFailedAttempt(rateKey);
      await this.supabase.logGateAccess({
        gate_id: gateId,
        source_id: invitation.id,
        visitor_name: invitation.visitor_name,
        apartment_number: invitation.apartment_number,
        pin_code: null,
        success: false,
        error_code: 'EXHAUSTED',
        error_message: `Maximum entries (${invitation.max_entries}) already used`,
        ip_address: ipAddress || null,
      });

      return {
        valid: false,
        error: `Maximum entries already used (${invitation.max_entries}/${invitation.max_entries})`,
        errorCode: 'EXHAUSTED',
      };
    }

    // All checks passed - access granted!
    // Reset rate limit for this PIN
    this.rateLimit.reset(rateKey);

    // Increment usage counter
    await this.supabase.incrementVisitorInvitationUsage(invitation.id);

    // Send webhook to open gate
    const gates = await this.supabase.getGates();
    const gate = gates.find(g => g.id === gateId);
    const gateName = gate?.name || gateId;

    const webhookResponse = await this.webhook.openGate(gateId, gateName);

    // Log successful access
    await this.supabase.logGateAccess({
      gate_id: gateId,
      source_id: invitation.id,
      visitor_name: invitation.visitor_name,
      apartment_number: invitation.apartment_number,
      pin_code: null, // Don't store full PIN for security
      success: true,
      error_message: webhookResponse.success ? null : `Webhook warning: ${webhookResponse.error}`,
      error_code: null,
      ip_address: ipAddress || null,
    });

    return {
      valid: true,
      invitationId: invitation.id,
      visitorName: invitation.visitor_name,
      apartmentNumber: invitation.apartment_number,
      gateName,
    };
  }

  /**
   * Generate a new PIN for an invitation (called by admin during approval)
   * @returns A new 6-digit PIN code
   */
  generateNewPin(): string {
    return this.pinGenerator.generatePin();
  }

  /**
   * Get rate limit status for a PIN
   * @param pinCode The PIN to check
   * @param ipAddress Optional IP address
   * @returns Number of remaining attempts (or negative if blocked)
   */
  getRateLimitStatus(pinCode: string, ipAddress?: string): { remaining: number; blockedUntilMs: number } {
    const rateKey = `pin:${pinCode}:${ipAddress || 'unknown'}`;
    const isBlocked = this.rateLimit.isRateLimited(rateKey);
    const attempts = this.rateLimit.getAttemptCount(rateKey);
    const remaining = Math.max(0, 5 - attempts); // Max 5 attempts default
    const blockedUntilMs = isBlocked ? this.rateLimit.getTimeUntilUnblocked(rateKey) : 0;

    return { remaining, blockedUntilMs };
  }

  /**
   * Reset rate limit for a PIN (admin override)
   * @param pinCode The PIN to reset
   * @param ipAddress Optional IP address
   */
  resetRateLimit(pinCode: string, ipAddress?: string): void {
    const rateKey = `pin:${pinCode}:${ipAddress || 'unknown'}`;
    this.rateLimit.reset(rateKey);
  }
}
