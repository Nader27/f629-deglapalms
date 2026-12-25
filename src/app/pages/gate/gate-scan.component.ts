import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';

import { AccessStatusComponent, AccessStatus } from '../../components/access-status.component';
import { QrScannerComponent } from '../../components/qr-scanner.component';

import { gateName as lookupGateName } from '../../models/gates';

const ERROR_MESSAGES: Record<string, [string, string]> = {
  RATE_LIMIT: ['Too Many Attempts', 'You have tried too many times. Please wait before trying again.'],
  INVALID_PIN: ['Invalid PIN', 'This invitation is not valid.'],
  INVALID_PIN_FORMAT: ['Invalid PIN', 'This invitation is not valid.'],
  WRONG_GATE: ['Wrong Gate', 'This invitation is for a different gate.'],
  EXPIRED: ['Invitation Expired', 'This invitation has expired. Please request a new one.'],
  EXHAUSTED: ['Maximum Entries Used', 'The maximum number of entries has been reached.'],
  DEVICE_ERROR: ['System Error', 'The gate control system is not responding. Please try again.'],
  UNKNOWN_ERROR: ['Error', 'An unexpected error occurred. Please try again.'],
};

/** Invitation link page: /scan?pin=123456. The PIN is embedded; the visitor only scans the gate QR code. */
@Component({
  selector: 'app-gate-scan',
  standalone: true,
  imports: [CommonModule, AccessStatusComponent, QrScannerComponent],
  template: `
    <div class="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
      <div *ngIf="!pin()" class="min-h-screen flex items-center justify-center p-6">
        <div class="bg-white rounded-lg shadow-xl p-8 max-w-md w-full text-center">
          <h1 class="text-xl font-bold text-red-600 mb-2">Invitation link is incomplete</h1>
          <p class="text-gray-600">Open the link exactly as it was sent to you.</p>
        </div>
      </div>

      <app-qr-scanner
        *ngIf="pin() && !status()"
        (onScan)="onScan($event)"
        (onClose)="goHome()"
      ></app-qr-scanner>

      <app-access-status
        *ngIf="status()"
        [status]="status()!"
        [gateName]="gateName()"
        [errorCode]="errorCode()"
        [errorTitle]="errorTitle()"
        [errorMessage]="errorMessage()"
        [timestamp]="timestamp()"
        (closed)="closeStatus()"
      ></app-access-status>
    </div>
  `,
})
export class GateScanComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  pin = signal('');
  status = signal<AccessStatus | null>(null);
  gateName = signal('');
  errorCode = signal<string | null>(null);
  errorTitle = signal('');
  errorMessage = signal('');
  timestamp = signal<Date | null>(null);
  private scannedGateId = '';

  ngOnInit() {
    this.pin.set(this.route.snapshot.queryParamMap.get('pin') ?? '');
  }

  async onScan(event: { gateId: string }) {
    this.gateName.set(lookupGateName(event.gateId.toLowerCase()));
    this.status.set('loading');
    try {
      const response = await fetch('/api/gate-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gate_id: event.gateId, pin_code: this.pin() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        this.showError(data.errorCode ?? data.code);
        return;
      }
      this.timestamp.set(new Date());
      this.scannedGateId = event.gateId;
      this.status.set('success');
    } catch {
      this.showError('DEVICE_ERROR');
    }
  }

  /** Close the result: errors return to the scanner; success closes the tab, or opens the gate page if the browser refuses. */
  closeStatus() {
    if (this.status() === 'success') {
      window.close();
      this.router.navigate(['/gate', this.scannedGateId]);
      return;
    }
    this.status.set(null);
  }

  goHome() {
    this.router.navigate(['/']);
  }

  private showError(rawCode?: string) {
    const code = rawCode === 'RATE_LIMITED' ? 'RATE_LIMIT' : rawCode;
    const [title, message] = ERROR_MESSAGES[code ?? ''] ?? ERROR_MESSAGES['UNKNOWN_ERROR'];
    this.errorCode.set(code ?? 'UNKNOWN_ERROR');
    this.errorTitle.set(title);
    this.errorMessage.set(message);
    this.status.set('error');
  }
}
