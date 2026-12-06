import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { environment } from '../../environments/environment';

/**
 * Device Webhook Service
 * Sends commands to gate relay devices via HTTP webhooks
 * Supports: Shelly, eWeLink, Tailscale, Mock
 */

export interface WebhookConfig {
  deviceType: 'shelly' | 'ewelink' | 'tailscale' | 'mock';
  webhookUrl: string | null;
  authToken?: string | null;
  retryCount?: number;
  retryDelayMs?: number;
}

export interface GateControlCommand {
  gateId: string;
  gateName: string;
  action: 'open' | 'close' | 'status';
  userId?: string;
  timestamp?: string;
}

export interface GateControlResponse {
  success: boolean;
  gateId: string;
  action: string;
  status?: 'opened' | 'closed' | 'unknown';
  deviceStatus?: string;
  error?: string;
  timestamp: string;
}

@Injectable({ providedIn: 'root' })
export class WebhookService {
  private http = inject(HttpClient);

  private config: WebhookConfig = {
    deviceType: (environment as any).DEVICE_TYPE || 'mock',
    webhookUrl: (environment as any).MOCK_WEBHOOK_URL || null,
    authToken: (environment as any).DEVICE_AUTH_TOKEN || null,
    retryCount: 3,
    retryDelayMs: 1000,
  };

  /**
   * Update webhook configuration
   * @param config New configuration
   */
  setConfig(config: Partial<WebhookConfig>): void {
    this.config = { ...this.config, ...config };
  }

  /**
   * Get current webhook configuration
   */
  getConfig(): WebhookConfig {
    return { ...this.config };
  }

  /**
   * Send a command to open the gate
   * @param gateId The gate UUID
   * @param gateName The gate name (e.g., "Front Gate")
   * @param userId Optional user ID for audit trail
   * @returns Response from device
   */
  async openGate(gateId: string, gateName: string, userId?: string): Promise<GateControlResponse> {
    return this.sendCommand({
      gateId,
      gateName,
      action: 'open',
      userId,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Send a command to close the gate
   * @param gateId The gate UUID
   * @param gateName The gate name
   * @param userId Optional user ID for audit trail
   * @returns Response from device
   */
  async closeGate(gateId: string, gateName: string, userId?: string): Promise<GateControlResponse> {
    return this.sendCommand({
      gateId,
      gateName,
      action: 'close',
      userId,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Check gate status
   * @param gateId The gate UUID
   * @param gateName The gate name
   * @returns Gate status
   */
  async getGateStatus(gateId: string, gateName: string): Promise<GateControlResponse> {
    return this.sendCommand({
      gateId,
      gateName,
      action: 'status',
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Send a command to the device via webhook
   * @param command The command to send
   * @returns Response from device
   */
  private async sendCommand(command: GateControlCommand): Promise<GateControlResponse> {
    const timestamp = new Date().toISOString();

    // For mock device, simulate success
    if (this.config.deviceType === 'mock') {
      return {
        success: true,
        gateId: command.gateId,
        action: command.action,
        status: command.action === 'open' ? 'opened' : command.action === 'close' ? 'closed' : 'unknown',
        deviceStatus: 'mock-device',
        timestamp,
      };
    }

    // Check if webhook URL is configured
    if (!this.config.webhookUrl) {
      return {
        success: false,
        gateId: command.gateId,
        action: command.action,
        error: 'Webhook URL not configured',
        timestamp,
      };
    }

    // Send to webhook with retries
    return this.sendWithRetry(command);
  }

  /**
   * Send webhook request with retry logic
   * @param command The command to send
   */
  private async sendWithRetry(command: GateControlCommand): Promise<GateControlResponse> {
    const timestamp = new Date().toISOString();
    let lastError: HttpErrorResponse | null = null;

    for (let attempt = 0; attempt <= (this.config.retryCount || 3); attempt++) {
      try {
        const response = await this.http
          .post<GateControlResponse>(this.config.webhookUrl!, this.buildPayload(command), {
            headers: this.buildHeaders(),
          })
          .toPromise();

        return response || {
          success: true,
          gateId: command.gateId,
          action: command.action,
          timestamp,
        };
      } catch (error) {
        lastError = error as HttpErrorResponse;

        // Don't retry on client errors (4xx) except 429 (rate limit)
        if (lastError.status >= 400 && lastError.status < 500 && lastError.status !== 429) {
          break;
        }

        // If this is not the last attempt, wait before retrying
        if (attempt < (this.config.retryCount || 3)) {
          await new Promise(resolve =>
            setTimeout(resolve, (this.config.retryDelayMs || 1000) * Math.pow(2, attempt))
          );
        }
      }
    }

    return {
      success: false,
      gateId: command.gateId,
      action: command.action,
      error: `Webhook delivery failed: ${lastError?.status} ${lastError?.statusText || 'Unknown error'}`,
      timestamp,
    };
  }

  /**
   * Build HTTP headers for webhook request
   */
  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    // Add auth token if configured
    if (this.config.authToken) {
      headers['Authorization'] = `Bearer ${this.config.authToken}`;
    }

    return headers;
  }

  /**
   * Build payload based on device type
   * @param command The command to send
   * @returns Payload object
   */
  private buildPayload(command: GateControlCommand): Record<string, unknown> {
    switch (this.config.deviceType) {
      case 'shelly':
        return {
          id: command.gateId,
          name: command.gateName,
          action: command.action,
          rpc: {
            method: `Switch.Set`,
            params: { id: 0, on: command.action === 'open' },
          },
          timestamp: command.timestamp,
          userId: command.userId,
        };

      case 'ewelink':
        return {
          apikey: command.gateId,
          deviceid: command.gateId,
          action: command.action,
          params: {
            switch: command.action === 'open' ? 'on' : 'off',
          },
          timestamp: command.timestamp,
        };

      case 'tailscale':
        return {
          gate_id: command.gateId,
          gate_name: command.gateName,
          action: command.action,
          source: 'visitor-access-system',
          timestamp: command.timestamp,
          user_id: command.userId,
        };

      default:
        return {
          gateId: command.gateId,
          gateName: command.gateName,
          action: command.action,
          timestamp: command.timestamp,
        };
    }
  }
}
