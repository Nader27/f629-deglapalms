import { Injectable } from '@angular/core';

/**
 * Rate Limiting Service
 * Prevents brute-force attacks on PIN codes by tracking failed attempts
 * Per IP address or per PIN code
 */

export interface RateLimitConfig {
  maxAttempts: number; // Maximum failed attempts allowed
  windowMs: number; // Time window in milliseconds
  blockDurationMs: number; // How long to block after exceeding max attempts
}

export interface RateLimitEntry {
  key: string;
  attempts: number;
  firstAttemptTime: number;
  blockedUntil: number | null;
}

@Injectable({ providedIn: 'root' })
export class RateLimitService {
  private attempts = new Map<string, RateLimitEntry>();

  // Default rate limit config: 5 failed attempts per 15 minutes, then block for 15 minutes
  private defaultConfig: RateLimitConfig = {
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000, // 15 minutes
    blockDurationMs: 15 * 60 * 1000, // 15 minutes
  };

  /**
   * Check if an IP/PIN combination is rate-limited
   * @param key Unique identifier (e.g., IP address or pin_code)
   * @param config Optional rate limit configuration
   * @returns true if rate-limited (blocked), false if allowed
   */
  isRateLimited(key: string, config: Partial<RateLimitConfig> = {}): boolean {
    const finalConfig = { ...this.defaultConfig, ...config };
    const entry = this.attempts.get(key);

    if (!entry) {
      return false; // Not in rate limit map, so not blocked
    }

    const now = Date.now();

    // Check if currently in block period
    if (entry.blockedUntil && now < entry.blockedUntil) {
      return true; // Still blocked
    }

    // Check if we're still in the time window
    if (now - entry.firstAttemptTime < finalConfig.windowMs) {
      return entry.attempts >= finalConfig.maxAttempts;
    }

    // Window has expired, reset
    this.attempts.delete(key);
    return false;
  }

  /**
   * Record a failed attempt for a key
   * @param key Unique identifier
   * @param config Optional rate limit configuration
   */
  recordFailedAttempt(key: string, config: Partial<RateLimitConfig> = {}): void {
    const finalConfig = { ...this.defaultConfig, ...config };
    const entry = this.attempts.get(key);
    const now = Date.now();

    if (!entry) {
      // First attempt for this key
      this.attempts.set(key, {
        key,
        attempts: 1,
        firstAttemptTime: now,
        blockedUntil: null,
      });
    } else if (now - entry.firstAttemptTime < finalConfig.windowMs) {
      // Still in time window
      entry.attempts++;
      if (entry.attempts >= finalConfig.maxAttempts) {
        entry.blockedUntil = now + finalConfig.blockDurationMs;
      }
    } else {
      // Window has expired, reset
      this.attempts.set(key, {
        key,
        attempts: 1,
        firstAttemptTime: now,
        blockedUntil: null,
      });
    }
  }

  /**
   * Reset rate limit for a key (e.g., after successful attempt)
   * @param key Unique identifier
   */
  reset(key: string): void {
    this.attempts.delete(key);
  }

  /**
   * Get time remaining until unblocked (in milliseconds)
   * @param key Unique identifier
   * @returns Milliseconds remaining, or 0 if not blocked
   */
  getTimeUntilUnblocked(key: string): number {
    const entry = this.attempts.get(key);
    if (!entry || !entry.blockedUntil) return 0;

    const remaining = entry.blockedUntil - Date.now();
    return Math.max(0, remaining);
  }

  /**
   * Get attempt count for a key
   * @param key Unique identifier
   * @returns Number of failed attempts
   */
  getAttemptCount(key: string): number {
    const entry = this.attempts.get(key);
    return entry ? entry.attempts : 0;
  }

  /**
   * Clear all rate limit entries (useful for testing)
   */
  clearAll(): void {
    this.attempts.clear();
  }
}
