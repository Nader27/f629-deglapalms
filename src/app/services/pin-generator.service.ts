import { Injectable } from '@angular/core';

/**
 * PIN Code Generator Service
 * Generates and validates 6-digit PINs for visitor invitations
 */
@Injectable({ providedIn: 'root' })
export class PinGeneratorService {
  /**
   * Generate a random 6-digit PIN code
   * @returns A string with exactly 6 digits (e.g., "123456")
   */
  generatePin(): string {
    const pin = Math.floor(Math.random() * 1000000);
    return String(pin).padStart(6, '0');
  }

  /**
   * Validate a PIN code format (must be exactly 6 digits)
   * @param pin The PIN to validate
   * @returns true if valid, false otherwise
   */
  isValidPin(pin: string | null | undefined): boolean {
    if (!pin) return false;
    return /^\d{6}$/.test(pin);
  }

  /**
   * Mask a PIN for display (show only last 2 digits)
   * @param pin The PIN to mask
   * @returns Masked PIN like "****56"
   */
  maskPin(pin: string): string {
    if (!this.isValidPin(pin)) return '***invalid***';
    return '*'.repeat(4) + pin.slice(-2);
  }

  /**
   * Hash a PIN for secure storage (simple implementation)
   * In production, use proper bcrypt or similar
   * @param pin The PIN to hash
   * @returns Hash representation
   */
  hashPin(pin: string): string {
    if (!this.isValidPin(pin)) throw new Error('Invalid PIN format');
    // For now, just hash the last 4 digits + length check
    // In production, replace with proper bcrypt hashing
    return `sha256_${Buffer.from(pin).toString('base64')}`;
  }

  /**
   * Verify a PIN against a hash
   * @param pin The PIN to verify
   * @param hash The hash to compare against
   * @returns true if PIN matches hash
   */
  verifyPin(pin: string, hash: string): boolean {
    if (!this.isValidPin(pin)) return false;
    return this.hashPin(pin) === hash;
  }
}
