import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { Session } from '@supabase/supabase-js';

@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly SESSION_KEY = 'supabase_session';
  private readonly SESSION_EXPIRY_KEY = 'supabase_session_expiry';
  private platformId = inject(PLATFORM_ID);
  private isBrowser = isPlatformBrowser(this.platformId);

  /**
   * Save a session to localStorage.
   */
  saveSession(session: Session | null): void {
    if (!this.isBrowser) return;

    if (session) {
      localStorage.setItem(this.SESSION_KEY, JSON.stringify(session));
      // Store expiry time (session expires in 1 hour typically, set to 24h for persistence)
      const expiryTime = new Date().getTime() + 24 * 60 * 60 * 1000;
      localStorage.setItem(this.SESSION_EXPIRY_KEY, expiryTime.toString());
    } else {
      this.clearSession();
    }
  }

  /**
   * Retrieve a saved session from localStorage.
   */
  loadSession(): Session | null {
    if (!this.isBrowser) return null;

    const sessionJson = localStorage.getItem(this.SESSION_KEY);
    const expiryTime = localStorage.getItem(this.SESSION_EXPIRY_KEY);

    if (!sessionJson || !expiryTime) return null;

    // Check if session has expired
    if (new Date().getTime() > parseInt(expiryTime, 10)) {
      this.clearSession();
      return null;
    }

    try {
      return JSON.parse(sessionJson) as Session;
    } catch {
      this.clearSession();
      return null;
    }
  }

  /**
   * Clear the saved session from localStorage.
   */
  clearSession(): void {
    if (!this.isBrowser) return;
    localStorage.removeItem(this.SESSION_KEY);
    localStorage.removeItem(this.SESSION_EXPIRY_KEY);
  }

  /**
   * Check if a session exists and is valid.
   */
  hasValidSession(): boolean {
    return this.loadSession() !== null;
  }
}

