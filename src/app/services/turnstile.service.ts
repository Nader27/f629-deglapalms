import { Injectable } from '@angular/core';

/** Public Turnstile site key (safe to ship); the secret lives in the TURNSTILE_SECRET server env var. */
export const TURNSTILE_SITE_KEY = '0x4AAAAAAHBfJLkURhpGi_Qv';

interface TurnstileApi {
  render(container: HTMLElement, options: Record<string, unknown>): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

@Injectable({ providedIn: 'root' })
export class TurnstileService {
  private script: Promise<void> | null = null;

  private loadScript(): Promise<void> {
    if (window.turnstile) return Promise.resolve();
    if (!this.script) {
      this.script = new Promise<void>((resolve, reject) => {
        const el = document.createElement('script');
        el.src = SCRIPT_URL;
        el.async = true;
        el.onload = () => resolve();
        el.onerror = () => {
          this.script = null;
          reject(new Error('Turnstile failed to load'));
        };
        document.head.appendChild(el);
      });
    }
    return this.script;
  }

  /** Resolves a one-time token. The widget stays hidden unless Cloudflare needs the visitor to interact. */
  async getToken(): Promise<string> {
    await this.loadScript();
    return new Promise<string>((resolve, reject) => {
      const container = document.createElement('div');
      container.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;box-shadow:0 10px 40px rgba(0,0,0,.35);border-radius:8px';
      document.body.appendChild(container);
      let widgetId = '';
      const finish = (action: () => void) => {
        if (widgetId) window.turnstile?.remove(widgetId);
        container.remove();
        action();
      };
      widgetId = window.turnstile!.render(container, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: 'interaction-only',
        callback: (token: string) => finish(() => resolve(token)),
        'error-callback': () => finish(() => reject(new Error('Verification failed'))),
        'timeout-callback': () => finish(() => reject(new Error('Verification timed out'))),
      });
    });
  }
}
