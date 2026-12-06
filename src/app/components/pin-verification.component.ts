import { Component, EventEmitter, Input, Output, ViewChildren, QueryList, ElementRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslatePipe } from '../pipes/translate.pipe';

export interface PinVerificationError {
  code: 'RATE_LIMIT' | 'INVALID_PIN' | 'WRONG_GATE' | 'EXPIRED' | 'EXHAUSTED' | 'DEVICE_ERROR';
  message: string;
  timeRemaining?: number; // For rate limit: seconds until unblocked
}

@Component({
  selector: 'app-pin-verification',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslatePipe],
  template: `
    <div class="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div class="bg-white rounded-lg p-8 max-w-sm w-full mx-4">
        <!-- Header -->
        <h2 class="text-2xl font-bold text-gray-900 mb-2">{{ 'gate.enter_pin' | translate }}</h2>
        <p class="text-gray-600 text-sm mb-6">{{ gateName }}</p>

        <!-- Error Message -->
        <div *ngIf="error" class="mb-6 p-4 bg-red-50 border border-red-200 rounded-lg">
          <p class="text-sm text-red-700">{{ error.message }}</p>
          <p *ngIf="error.timeRemaining" class="text-xs text-red-600 mt-1">
            {{ 'gate.rate_limit_countdown' | translate: { seconds: error.timeRemaining } }}
          </p>
        </div>

        <!-- PIN Input Fields -->
        <div class="flex gap-3 mb-6 justify-center">
          <input
            *ngFor="let digit of [0, 1, 2, 3, 4, 5]"
            #pinInput
            type="text"
            inputmode="numeric"
            maxlength="1"
            [value]="pinCode[digit] || ''"
            (input)="onPinDigitInput($event, digit)"
            (keydown)="onKeyDown($event, digit)"
            (paste)="onPaste($event)"
            [disabled]="isLoading || error !== null"
            class="w-12 h-12 text-center text-2xl font-bold border-2 border-gray-300 rounded-lg focus:border-blue-500 focus:outline-none disabled:bg-gray-100 disabled:cursor-not-allowed transition"
          />
        </div>

        <!-- Buttons -->
        <div class="flex gap-3">
          <button
            (click)="clearPin()"
            [disabled]="isLoading || error !== null || pinCode.every(d => !d)"
            class="flex-1 px-4 py-2 text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
          >
            {{ 'common.clear' | translate }}
          </button>
          <button
            (click)="submitPin()"
            [disabled]="isLoading || error !== null || pinCode.filter(d => d).length !== 6"
            class="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition font-medium"
          >
            <span *ngIf="!isLoading">{{ 'common.verify' | translate }}</span>
            <span *ngIf="isLoading" class="inline-flex items-center gap-2">
              <svg class="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              {{ 'common.verifying' | translate }}
            </span>
          </button>
        </div>

        <!-- Close Button -->
        <button
          (click)="closeModal()"
          [disabled]="isLoading"
          class="w-full mt-4 px-4 py-2 text-gray-700 hover:text-gray-900 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {{ 'common.cancel' | translate }}
        </button>
      </div>
    </div>
  `,
  styles: [`
    :host {
      display: block;
    }
  `]
})
export class PinVerificationComponent {
  @Input() gateName: string = '';
  @Input() gateId: string = '';
  @Input() isLoading = false;
  @Input() error: PinVerificationError | null = null;

  @Output() onVerify = new EventEmitter<string>();
  @Output() onClose = new EventEmitter<void>();

  @ViewChildren('pinInput') pinInputs!: QueryList<ElementRef>;

  pinCode: (string | undefined)[] = [undefined, undefined, undefined, undefined, undefined, undefined];

  onPinDigitInput(event: Event, index: number) {
    const input = event.target as HTMLInputElement;
    const value = input.value.replace(/[^0-9]/g, '');

    if (value.length > 1) {
      // Paste detected - handle multi-digit paste
      input.value = value[0];
    }

    this.pinCode[index] = value || undefined;

    // Auto-advance to next field
    if (value && index < 5) {
      setTimeout(() => {
        const nextInput = this.pinInputs.toArray()[index + 1];
        if (nextInput) {
          nextInput.nativeElement.focus();
        }
      }, 0);
    }
  }

  onKeyDown(event: KeyboardEvent, index: number) {
    if (event.key === 'Backspace' && !this.pinCode[index] && index > 0) {
      // Move to previous field on backspace if current is empty
      const prevInput = this.pinInputs.toArray()[index - 1];
      if (prevInput) {
        this.pinCode[index - 1] = undefined;
        prevInput.nativeElement.focus();
      }
    }

    if (event.key === 'Enter') {
      this.submitPin();
    }
  }

  onPaste(event: ClipboardEvent) {
    event.preventDefault();
    const pastedText = event.clipboardData?.getData('text') || '';
    const digits = pastedText.replace(/[^0-9]/g, '').slice(0, 6).split('');

    digits.forEach((digit, index) => {
      if (index < 6) {
        this.pinCode[index] = digit;
      }
    });

    // Focus last filled field
    const lastIndex = Math.min(digits.length - 1, 5);
    setTimeout(() => {
      const targetInput = this.pinInputs.toArray()[lastIndex];
      if (targetInput) {
        targetInput.nativeElement.focus();
      }
    }, 0);
  }

  submitPin() {
    const pin = this.pinCode.join('');
    if (pin.length === 6) {
      this.onVerify.emit(pin);
    }
  }

  clearPin() {
    this.pinCode = [undefined, undefined, undefined, undefined, undefined, undefined];
    setTimeout(() => {
      const firstInput = this.pinInputs.toArray()[0];
      if (firstInput) {
        firstInput.nativeElement.focus();
      }
    }, 0);
  }

  closeModal() {
    this.onClose.emit();
  }
}
