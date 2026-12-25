import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { signal, computed } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { gateName } from '../../models/gates';
import { SupabaseService } from '../../services/supabase.service';
import { TranslationService } from '../../services/translation.service';
import { TranslatePipe } from '../../pipes/translate.pipe';

import { PinVerificationComponent, PinVerificationError } from '../../components/pin-verification.component';
import { AccessStatusComponent, AccessStatus } from '../../components/access-status.component';
import { QrScannerComponent } from '../../components/qr-scanner.component';

type ScenarioType = 'direct' | 'invitation' | 'approval';

interface GateInfo {
  id: string;
  name: string;
  qr_url: string;
}

@Component({
  selector: 'app-gate-access',
  standalone: true,
  imports: [
    CommonModule,
    TranslatePipe,
    PinVerificationComponent,
    AccessStatusComponent,
    QrScannerComponent
  ],
  template: `
    <div class="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100">
      <!-- Loading State -->
      <div *ngIf="isLoading()" class="fixed inset-0 flex items-center justify-center bg-black/50 z-50">
        <div class="bg-white rounded-lg p-8 max-w-sm text-center">
          <svg class="animate-spin h-12 w-12 mx-auto text-blue-600 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          <p class="text-gray-700 font-semibold">{{ 'common.loading' | translate }}</p>
        </div>
      </div>

      <!-- Error State -->
      <div *ngIf="error() && !isLoading()" class="fixed inset-0 flex items-center justify-center bg-black/50 z-50">
        <div class="bg-white rounded-lg p-8 max-w-sm w-full mx-4 text-center">
          <svg class="h-16 w-16 mx-auto text-red-600 mb-4" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
          </svg>
          <h2 class="text-2xl font-bold text-red-600 mb-2">{{ 'gate.access_denied' | translate }}</h2>
          <p class="text-gray-600 mb-6">{{ error() }}</p>
          <button
            (click)="goHome()"
            class="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium"
          >
            {{ 'common.back' | translate }}
          </button>
        </div>
      </div>

      <!-- PIN Verification Modal (Direct Scan) -->
      <app-pin-verification
        *ngIf="scenario() === 'direct' && showPinModal() && !accessStatus()"
        [gateName]="gateInfo()?.name || ''"
        [gateId]="gateId()"
        [isLoading]="verifyingPin()"
        [error]="pinError()"
        (onVerify)="submitPin($event)"
        (onClose)="closePinModal()"
      ></app-pin-verification>

      <!-- QR Scanner (Invitation Link) -->
      <app-qr-scanner
        *ngIf="scenario() === 'invitation' && showQrScanner() && !accessStatus()"
        [expectedGateId]="gateId()"
        (onScan)="handleQrScan($event)"
        (onClose)="closeQrScanner()"
      ></app-qr-scanner>

      <!-- Access Status Modal -->
      <app-access-status
        *ngIf="accessStatus()"
        [status]="accessStatus()!"
        [gateName]="gateInfo()?.name || ''"
        [errorCode]="errorCode()"
        [errorTitle]="errorTitle()"
        [errorMessage]="errorMessage()"
        [timestamp]="accessTimestamp()"
        [countdownSeconds]="countdownSeconds()"
        (closed)="closeStatus()"
      ></app-access-status>

      <!-- Main Page Content (not shown when modals are open) -->
      <div *ngIf="!showPinModal() && !showQrScanner() && !accessStatus()" class="min-h-screen flex flex-col items-center justify-center p-6">
        <!-- Gate Card -->
        <div class="bg-white rounded-lg shadow-xl p-8 max-w-md w-full">
          <!-- Gate Name & ID -->
          <div class="text-center mb-8">
            <h1 class="text-3xl font-bold text-gray-900 mb-2">{{ gateInfo()?.name || 'Loading...' }}</h1>
            <p class="text-sm text-gray-500">Gate ID: {{ gateId() }}</p>
          </div>

          <!-- Scenario: Direct QR Scan -->
          <div *ngIf="scenario() === 'direct'" class="space-y-4">
            <p class="text-gray-600 text-center mb-6">{{ 'gate.qr_scan' | translate }}</p>

            <!-- Button Group -->
            <div class="space-y-3">
              <!-- PIN Entry Button -->
              <button
                (click)="showPinModal.set(true)"
                class="w-full px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium flex items-center justify-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-5 h-5">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                </svg>
                {{ 'gate.enter_pin' | translate }}
              </button>

              <!-- Request Approval Button -->
              <button
                (click)="startApprovalFlow()"
                class="w-full px-6 py-3 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition font-medium flex items-center justify-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-5 h-5">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {{ 'gate.request_access' | translate }}
              </button>

              <!-- WhatsApp Support Button -->
              <a
                [href]="whatsappLink()"
                target="_blank"
                rel="noopener noreferrer"
                class="w-full px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 transition font-medium flex items-center justify-center gap-2"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="w-5 h-5">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.272-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.67-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.076 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421-7.403h-.004a9.87 9.87 0 00-5.031 1.378c-3.055 2.291-3.566 6.638-1.136 9.933 1.76 2.165 4.57 3.46 7.738 3.46 2.096 0 4.061-.822 5.51-2.293l2.258 1.133c1.202.606 2.555.413 3.527-.568.996-.987 1.188-2.37.572-3.57l-1.047-2.059c.6-1.659.953-3.37.953-5.148 0-9.339-7.6-16.939-16.939-16.939z"/>
                </svg>
                {{ 'gate.whatsapp_support' | translate }}
              </a>
            </div>
          </div>

          <!-- Scenario: Invitation Link -->
          <div *ngIf="scenario() === 'invitation'" class="space-y-4">
            <p class="text-gray-600 text-center mb-6">{{ 'gate.scan_qr' | translate }}</p>

            <!-- QR Scanner Button -->
            <button
              (click)="showQrScanner.set(true)"
              class="w-full px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium flex items-center justify-center gap-2"
            >
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-5 h-5">
                <path stroke-linecap="round" stroke-linejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.141.175C2.013 7.52 1 8.602 1 9.933V19.933c0 1.657 1.343 3 3 3h15c1.657 0 3-1.343 3-3V9.933c0-1.331-1.013-2.412-2.045-2.755-.384-.063-.761-.121-1.141-.175a2.31 2.31 0 01-1.641-1.055m0 0a2.3 2.3 0 10-2.344-3.9m3.344 3.9L19.5 7M9 11.25c1.657 0 3-1.343 3-3s-1.343-3-3-3-3 1.343-3 3 1.343 3 3 3z" />
              </svg>
              Open Camera
            </button>

            <!-- Info Box -->
            <div class="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
              <p class="text-sm text-blue-700">
                {{ 'gate.qr_instructions' | translate }}
              </p>
            </div>
          </div>

          <!-- Scenario: Approval Flow -->
          <div *ngIf="scenario() === 'approval'" class="space-y-4 text-center">
            <ng-container *ngIf="requestState() === 'pending'">
              <svg class="h-16 w-16 mx-auto text-blue-600 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              <h2 class="text-xl font-bold text-gray-900">{{ 'gate.awaiting_approval' | translate }}</h2>
              <p class="text-gray-600">{{ 'gate.admin_reviewing' | translate }}</p>
              <div class="mx-auto w-48" *ngIf="requestExpiresAt() !== null">
                <div class="text-3xl font-mono font-bold text-blue-700" dir="ltr">⏱ {{ countdownLabel() }}</div>
                <div class="mt-2 h-2 rounded-full bg-blue-100 overflow-hidden">
                  <div class="h-full bg-blue-600 transition-all duration-1000" [style.width.%]="countdownPercent()"></div>
                </div>
              </div>
              <p class="text-xs text-gray-500">{{ 'gate.page_will_update' | translate }}</p>
            </ng-container>
            <ng-container *ngIf="requestState() === 'approved'">
              <div class="text-5xl">✅</div>
              <h2 class="text-xl font-bold text-green-700">{{ 'gate.request_approved' | translate }}</h2>
            </ng-container>
            <ng-container *ngIf="requestState() === 'declined'">
              <div class="text-5xl">❌</div>
              <h2 class="text-xl font-bold text-red-700">{{ 'gate.request_declined' | translate }}</h2>
            </ng-container>
            <ng-container *ngIf="requestState() === 'expired'">
              <div class="text-5xl">⏰</div>
              <h2 class="text-xl font-bold text-amber-700">{{ 'gate.request_expired' | translate }}</h2>
            </ng-container>
            <ng-container *ngIf="requestState() === 'error'">
              <div class="text-5xl">⚠️</div>
              <h2 class="text-xl font-bold text-red-700">{{ 'gate.request_failed' | translate }}</h2>
            </ng-container>
            <button
              *ngIf="requestState() !== 'pending' && requestState() !== 'approved'"
              (click)="startApprovalFlow()"
              class="mt-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium"
            >
              {{ 'gate.try_again' | translate }}
            </button>
            <button
              (click)="closeApproval()"
              class="mt-6 px-4 py-2 bg-slate-800 text-white rounded-lg hover:bg-slate-700 transition font-medium"
            >
              {{ 'common.close' | translate }}
            </button>
          </div>
        </div>

        <!-- Footer -->
        <p class="mt-8 text-center text-gray-600 text-sm max-w-md">
          Built with security in mind. Your privacy is protected.
        </p>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class GateAccessComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private supabaseService = inject(SupabaseService);
  public translationService = inject(TranslationService);

  private destroy$ = new Subject<void>();

  // Signals
  gateId = signal<string>('');
  gateInfo = signal<GateInfo | null>(null);
  scenario = signal<ScenarioType>('direct');
  isLoading = signal(true);
  error = signal<string | null>(null);

  // PIN Entry State
  showPinModal = signal(false);
  verifyingPin = signal(false);
  pinError = signal<PinVerificationError | null>(null);

  // QR Scanner State
  showQrScanner = signal(false);
  invitationPin = signal<string | null>(null);

  // Access Status State
  accessStatus = signal<AccessStatus | null>(null);
  errorCode = signal<string | null>(null);
  errorTitle = signal('');
  errorMessage = signal('');
  accessTimestamp = signal<Date | null>(null);
  countdownSeconds = signal(5);

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  requestState = signal<'pending' | 'approved' | 'declined' | 'expired' | 'error'>('pending');
  requestExpiresAt = signal<number | null>(null);
  private requestStartedAt = 0;
  private now = signal(Date.now());
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private secondsLeft = computed(() => {
    const end = this.requestExpiresAt();
    return end === null ? 0 : Math.max(0, Math.ceil((end - this.now()) / 1000));
  });
  countdownLabel = computed(() => {
    const s = this.secondsLeft();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });
  countdownPercent = computed(() => {
    const end = this.requestExpiresAt();
    const total = end === null ? 0 : end - this.requestStartedAt;
    return total > 0 ? Math.min(100, (this.secondsLeft() * 1000 / total) * 100) : 0;
  });

  supportWhatsapp = signal('');

  whatsappLink = computed(() => {
    const text = 'I need gate access. Please help!';
    const value = this.supportWhatsapp().trim();
    if (/^https?:\/\//i.test(value)) return value;
    const digits = value.replace(/\D/g, '');
    return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  });

  ngOnInit() {
    this.supabaseService.getGateSupportWhatsapp().then(v => this.supportWhatsapp.set(v)).catch(() => {});
    this.route.params
      .pipe(takeUntil(this.destroy$))
      .subscribe(params => {
        const id = params['id'];
        if (!id) {
          this.error.set('Gate ID not provided');
          this.isLoading.set(false);
          return;
        }

        this.gateId.set(id);
        this.determineScenario();
        this.loadGateInfo();
      });

    this.route.queryParams
      .pipe(takeUntil(this.destroy$))
      .subscribe(params => {
        if (params['pin']) {
          // Invitation link scenario
          this.invitationPin.set(params['pin']);
          this.scenario.set('invitation');
        }
      });
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
    this.stopPolling();
  }

  private determineScenario() {
    if (this.invitationPin()) {
      this.scenario.set('invitation');
    } else {
      this.scenario.set('direct');
    }
  }

  private async loadGateInfo() {
    this.gateInfo.set({
      id: this.gateId(),
      name: gateName(this.gateId()),
      qr_url: `${typeof window !== 'undefined' ? window.location.origin : ''}/gate/${this.gateId()}`
    });
    this.isLoading.set(false);
  }

  async submitPin(pin: string) {
    this.verifyingPin.set(true);
    this.pinError.set(null);

    try {
      this.accessStatus.set('loading');

      // Call the API endpoint
      const response = await fetch('/api/gate-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gate_id: this.gateId(),
          pin_code: pin
        })
      });

      const data = await response.json();

      if (!response.ok) {
        // Handle error
        this.handleAccessError(data);
        return;
      }

      // Success
      this.accessTimestamp.set(new Date());
      this.accessStatus.set('success');
      this.verifyingPin.set(false);
    } catch (err) {
      this.handleAccessError({
        code: 'DEVICE_ERROR',
        message: err instanceof Error ? err.message : 'An error occurred'
      });
    }
  }

  handleQrScan(event: { gateId: string; url: string }) {
    // Verify the scanned gate matches the expected gate
    if (event.gateId.toLowerCase() !== this.gateId().toLowerCase()) {
      this.pinError.set({
        code: 'WRONG_GATE',
        message: 'This is the wrong gate for your invitation'
      });
      return;
    }

    // Now validate the PIN from the invitation URL
    if (this.invitationPin()) {
      this.submitPin(this.invitationPin()!);
    }
  }

  async startApprovalFlow() {
    this.stopPolling();
    this.scenario.set('approval');
    this.requestState.set('pending');
    try {
      const request = await this.supabaseService.createGateAccessRequest(this.gateId());
      this.requestStartedAt = new Date(request.created_at).getTime();
      this.now.set(Date.now());
      this.requestExpiresAt.set(new Date(request.expires_at).getTime());
      this.countdownTimer = setInterval(() => this.now.set(Date.now()), 1000);
      this.pollTimer = setInterval(() => this.checkRequest(request.id), 3000);
    } catch (err) {
      console.error('Failed to create gate access request:', err);
      this.requestState.set('error');
    }
  }

  private async checkRequest(id: string) {
    try {
      const request = await this.supabaseService.getGateAccessRequest(id);
      if (!request) return;
      if (request.status === 'pending') {
        if (new Date(request.expires_at).getTime() <= Date.now()) {
          this.stopPolling();
          this.requestState.set('expired');
        }
      } else if (request.status === 'declined') {
        this.stopPolling();
        this.requestState.set('declined');
      } else if (request.status === 'approved') {
        this.stopPolling();
        const response = await fetch(`/api/gate-access-requests/${id}/open`, { method: 'POST' });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) console.error('Gate open failed for approved request:', response.status, data);
        this.requestState.set(response.ok ? 'approved' : data.errorCode === 'EXPIRED' ? 'expired' : 'error');
      }
    } catch (err) {
      console.error('Failed to check gate access request:', err);
      if (this.requestState() === 'pending' && !this.pollTimer) this.requestState.set('error');
    }
  }

  private stopPolling() {
    if (this.countdownTimer) {
      clearInterval(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  closePinModal() {
    this.showPinModal.set(false);
    this.pinError.set(null);
  }

  closeQrScanner() {
    this.showQrScanner.set(false);
  }

  /** Dismisses any result and returns to the gate's main page (no redirect). */
  closeStatus() {
    this.accessStatus.set(null);
    this.showPinModal.set(false);
    this.showQrScanner.set(false);
    this.pinError.set(null);
    this.errorCode.set(null);
  }

  closeApproval() {
    this.stopPolling();
    this.scenario.set(this.invitationPin() ? 'invitation' : 'direct');
  }

  goHome() {
    this.router.navigate(['/']);
  }

  /** The API reports RATE_LIMITED; the UI components use RATE_LIMIT. */
  private normalizeErrorCode(code?: string): string | undefined {
    return code === 'RATE_LIMITED' ? 'RATE_LIMIT' : code;
  }

  private handleAccessError(data: any) {
    this.verifyingPin.set(false);
    this.accessStatus.set('error');
    const code = this.normalizeErrorCode(data.errorCode || data.code);
    this.errorCode.set(code || 'UNKNOWN_ERROR');

    // Map error codes to user-friendly messages
    const errorMessages: Record<string, [string, string]> = {
      'RATE_LIMIT': ['Too Many Attempts', 'You have tried too many times. Please wait 15 minutes before trying again.'],
      'INVALID_PIN': ['Invalid PIN', 'The PIN you entered is not valid. Please check and try again.'],
      'INVALID_PIN_FORMAT': ['Invalid PIN', 'The PIN must be 6 digits.'],
      'WRONG_GATE': ['Wrong Gate', 'This PIN is for a different gate.'],
      'EXPIRED': ['Invitation Expired', 'This invitation has expired. Please request a new one.'],
      'EXHAUSTED': ['Maximum Entries Used', 'The maximum number of entries has been reached.'],
      'DEVICE_ERROR': ['System Error', 'The gate control system is not responding. Please try again.'],
      'UNKNOWN_ERROR': ['Error', 'An unexpected error occurred. Please try again.']
    };

    const [title, message] = errorMessages[code ?? ''] || errorMessages['UNKNOWN_ERROR'];
    this.errorTitle.set(title);
    this.errorMessage.set(message);
  }
}
