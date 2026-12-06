import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

export type AccessStatus = 'loading' | 'success' | 'error' | 'pending_approval';

@Component({
  selector: 'app-access-status',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div class="bg-white rounded-lg p-8 max-w-sm w-full mx-4 text-center">
        <!-- Loading State -->
        <div *ngIf="status === 'loading'" class="space-y-4">
          <svg class="animate-spin h-16 w-16 mx-auto text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          <h3 class="text-xl font-bold text-gray-900">Verifying Access...</h3>
          <p class="text-gray-600">Please wait while we verify your PIN</p>
        </div>

        <!-- Success State -->
        <div *ngIf="status === 'success'" class="space-y-4">
          <svg class="h-16 w-16 mx-auto text-emerald-600 animate-bounce" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 24 24">
            <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/>
          </svg>
          <h3 class="text-2xl font-bold text-emerald-600">Gate Opened!</h3>
          <p class="text-gray-600">{{ gateName }}</p>
          <p class="text-sm text-gray-500">{{ timestamp | date: 'short' }}</p>
          <div class="pt-4">
            <p class="text-sm text-gray-600">Redirecting in {{ countdownSeconds }}s...</p>
            <div class="mt-4 w-full bg-gray-200 rounded-full h-2">
              <div class="bg-emerald-600 h-2 rounded-full transition-all" [style.width.%]="(countdownSeconds / 5) * 100"></div>
            </div>
          </div>
        </div>

        <!-- Error State -->
        <div *ngIf="status === 'error'" class="space-y-4">
          <svg class="h-16 w-16 mx-auto text-red-600" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/>
          </svg>
          <h3 class="text-2xl font-bold text-red-600">Access Denied</h3>
          <p class="text-gray-900 font-semibold">{{ errorTitle }}</p>
          <p class="text-gray-600 text-sm">{{ errorMessage }}</p>
          
          <!-- Rate Limit Countdown -->
          <div *ngIf="errorCode === 'RATE_LIMIT'" class="mt-4 p-4 bg-orange-50 border border-orange-200 rounded-lg">
            <p class="text-sm text-orange-700 font-semibold">Try again in {{ countdownSeconds }}s</p>
          </div>

          <button
            (click)="onDismiss()"
            class="w-full px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium"
          >
            Try Again
          </button>
        </div>

        <!-- Pending Approval State -->
        <div *ngIf="status === 'pending_approval'" class="space-y-4">
          <svg class="h-16 w-16 mx-auto text-yellow-600 animate-pulse" xmlns="http://www.w3.org/2000/svg" fill="currentColor" viewBox="0 0 24 24">
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z"/>
          </svg>
          <h3 class="text-xl font-bold text-gray-900">Awaiting Approval</h3>
          <p class="text-gray-600 text-sm">An admin is reviewing your access request</p>
          <div class="mt-4">
            <div class="flex justify-center gap-1">
              <div class="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style="animation-delay: 0s;"></div>
              <div class="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style="animation-delay: 0.2s;"></div>
              <div class="w-2 h-2 bg-blue-600 rounded-full animate-bounce" style="animation-delay: 0.4s;"></div>
            </div>
          </div>
          <p class="text-xs text-gray-500">This page will update automatically</p>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class AccessStatusComponent {
  @Input() status: AccessStatus = 'loading';
  @Input() gateName = '';
  @Input() errorCode: string | null = null;
  @Input() errorMessage = '';
  @Input() errorTitle = '';
  @Input() timestamp: Date | null = null;
  @Input() countdownSeconds = 5;

  onDismiss() {
    // Parent component will handle dismissal
  }
}
