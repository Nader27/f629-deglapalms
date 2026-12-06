import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';
import { TranslationService } from '../../services/translation.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

interface Gate {
  id: string;
  gate_name: string;
}

interface VisitorRequest {
  id: string;
  apartment_number: number;
  visitor_name: string;
  gate_id: string;
  gate_name: string;
  date_from: string;
  date_to: string;
  max_entries: number;
  status: 'pending' | 'approved' | 'declined' | 'revoked';
  pin_code?: string;
  created_at: string;
  declined_reason?: string;
  used_entries: number;
}

@Component({
  selector: 'app-resident-visitors',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, TranslatePipe],
  template: `
    <div class="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-6">
      <div class="max-w-4xl mx-auto">
        <!-- Header -->
        <div class="mb-8">
          <h1 class="text-4xl font-bold text-gray-900">{{ 'resident.visitors.title' | translate }}</h1>
          <p class="text-gray-600 mt-2">{{ 'resident.visitors.subtitle' | translate }}</p>
        </div>

        <!-- Two Column Layout -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <!-- Left: Request Form -->
          <div class="bg-white rounded-lg shadow-lg p-6">
            <h2 class="text-2xl font-bold text-gray-800 mb-6">{{ 'resident.visitors.new_request' | translate }}</h2>
            
            <form [formGroup]="requestForm" (ngSubmit)="submitRequest()">
              <!-- Apartment Number -->
              <div class="mb-5">
                <label class="block text-sm font-medium text-gray-700 mb-2">
                  {{ 'resident.visitors.apartment' | translate }}
                </label>
                <input 
                  type="text" 
                  formControlName="apartmentNumber"
                  class="w-full px-4 py-2 border border-gray-300 rounded-lg bg-gray-50 cursor-not-allowed"
                  readonly
                />
              </div>

              <!-- Visitor Name -->
              <div class="mb-5">
                <label class="block text-sm font-medium text-gray-700 mb-2">
                  {{ 'resident.visitors.visitor_name' | translate }}
                </label>
                <input 
                  type="text" 
                  formControlName="visitorName"
                  class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                  placeholder="John Doe"
                />
                <span class="text-xs text-red-600" *ngIf="isFieldInvalid('visitorName')">
                  {{ 'validation.required' | translate }}
                </span>
              </div>

              <!-- Gate Selection -->
              <div class="mb-5">
                <label class="block text-sm font-medium text-gray-700 mb-2">
                  {{ 'resident.visitors.gate' | translate }}
                </label>
                <select 
                  formControlName="gateId"
                  class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                >
                  <option value="">{{ 'common.select' | translate }}</option>
                  <option *ngFor="let gate of gates()" [value]="gate.id">
                    {{ gate.gate_name }}
                  </option>
                </select>
                <span class="text-xs text-red-600" *ngIf="isFieldInvalid('gateId')">
                  {{ 'validation.required' | translate }}
                </span>
              </div>

              <!-- Date Range -->
              <div class="grid grid-cols-2 gap-4 mb-5">
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">
                    {{ 'resident.visitors.date_from' | translate }}
                  </label>
                  <input 
                    type="date" 
                    formControlName="dateFrom"
                    class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label class="block text-sm font-medium text-gray-700 mb-2">
                    {{ 'resident.visitors.date_to' | translate }}
                  </label>
                  <input 
                    type="date" 
                    formControlName="dateTo"
                    class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <!-- Max Entries -->
              <div class="mb-6">
                <label class="block text-sm font-medium text-gray-700 mb-2">
                  {{ 'resident.visitors.max_entries' | translate }}
                </label>
                <select 
                  formControlName="maxEntries"
                  class="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:border-blue-500"
                >
                  <option *ngFor="let n of [1,2,3,4,5,6,7,8,9,10]" [value]="n">{{ n }}</option>
                </select>
              </div>

              <!-- Submit Button -->
              <button 
                type="submit"
                [disabled]="requestForm.invalid || isSubmitting()"
                class="w-full bg-blue-600 text-white py-3 rounded-lg font-semibold hover:bg-blue-700 disabled:bg-gray-400 transition"
              >
                <span *ngIf="!isSubmitting()">{{ 'resident.visitors.submit' | translate }}</span>
                <span *ngIf="isSubmitting()">{{ 'common.loading' | translate }}...</span>
              </button>
            </form>

            <!-- Success Message -->
            <div *ngIf="successMessage()" class="mt-4 p-4 bg-green-50 border border-green-200 rounded-lg">
              <p class="text-green-800">{{ successMessage() }}</p>
            </div>

            <!-- Error Message -->
            <div *ngIf="errorMessage()" class="mt-4 p-4 bg-red-50 border border-red-200 rounded-lg">
              <p class="text-red-800">{{ errorMessage() }}</p>
            </div>
          </div>

          <!-- Right: Request History -->
          <div class="bg-white rounded-lg shadow-lg p-6">
            <h2 class="text-2xl font-bold text-gray-800 mb-6">{{ 'resident.visitors.history' | translate }}</h2>
            
            <div class="space-y-4 max-h-96 overflow-y-auto">
              <div *ngIf="requests().length === 0" class="text-center py-8 text-gray-500">
                {{ 'resident.visitors.no_requests' | translate }}
              </div>

              <!-- Request Card -->
              <div 
                *ngFor="let req of requests()" 
                class="p-4 border rounded-lg"
                [class.border-yellow-300]="req.status === 'pending'"
                [class.border-green-300]="req.status === 'approved'"
                [class.border-red-300]="req.status === 'declined'"
                [class.border-gray-300]="req.status === 'revoked'"
              >
                <!-- Status Badge -->
                <div class="flex justify-between items-start mb-3">
                  <div>
                    <p class="font-semibold text-gray-800">{{ req.visitor_name }}</p>
                    <p class="text-sm text-gray-600">{{ req.gate_name }}</p>
                  </div>
                  <span 
                    class="px-3 py-1 rounded-full text-xs font-semibold"
                    [class.bg-yellow-100]="req.status === 'pending'"
                    [class.text-yellow-800]="req.status === 'pending'"
                    [class.bg-green-100]="req.status === 'approved'"
                    [class.text-green-800]="req.status === 'approved'"
                    [class.bg-red-100]="req.status === 'declined'"
                    [class.text-red-800]="req.status === 'declined'"
                    [class.bg-gray-100]="req.status === 'revoked'"
                    [class.text-gray-800]="req.status === 'revoked'"
                  >
                    {{ ('status.' + req.status) | translate }}
                  </span>
                </div>

                <!-- Details -->
                <div class="text-sm text-gray-600 mb-3 space-y-1">
                  <p>{{ 'resident.visitors.valid_from' | translate }}: <span class="font-mono">{{ req.date_from }}</span></p>
                  <p>{{ 'resident.visitors.valid_to' | translate }}: <span class="font-mono">{{ req.date_to }}</span></p>
                  <p>{{ 'resident.visitors.entries' | translate }}: <span class="font-semibold">{{ req.used_entries }}/{{ req.max_entries }}</span></p>
                </div>

                <!-- PIN Display (if approved) -->
                <div *ngIf="req.status === 'approved' && req.pin_code" class="mb-3 p-3 bg-blue-50 rounded">
                  <p class="text-xs text-gray-600 mb-1">{{ 'resident.visitors.pin' | translate }}</p>
                  <div class="flex justify-between items-center">
                    <code class="text-2xl font-bold text-blue-600 tracking-widest">{{ maskPin(req.pin_code) }}</code>
                    <button 
                      (click)="copyPin(req.pin_code)"
                      class="text-sm bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-700"
                    >
                      {{ 'common.copy' | translate }}
                    </button>
                  </div>
                </div>

                <!-- Decline Reason (if declined) -->
                <div *ngIf="req.status === 'declined' && req.declined_reason" class="text-sm text-red-600 mb-3">
                  <p class="font-semibold">{{ 'resident.visitors.reason' | translate }}:</p>
                  <p>{{ req.declined_reason }}</p>
                </div>

                <!-- Actions -->
                <div class="flex gap-2 pt-3 border-t">
                  <button 
                    *ngIf="req.status === 'approved'"
                    (click)="shareViWhatsApp(req)"
                    class="flex-1 text-sm bg-green-600 text-white px-3 py-2 rounded hover:bg-green-700"
                  >
                    {{ 'common.whatsapp' | translate }}
                  </button>
                  <button 
                    *ngIf="req.status === 'approved' && req.used_entries < req.max_entries"
                    (click)="revokeRequest(req.id)"
                    class="flex-1 text-sm bg-red-600 text-white px-3 py-2 rounded hover:bg-red-700"
                  >
                    {{ 'resident.visitors.revoke' | translate }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
})
export class ResidentVisitorsComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private supabase = inject(SupabaseService);
  private translation = inject(TranslationService);
  private destroy$ = new Subject<void>();

  requestForm!: FormGroup;
  gates = signal<Gate[]>([]);
  requests = signal<VisitorRequest[]>([]);
  
  isSubmitting = signal(false);
  successMessage = signal<string>('');
  errorMessage = signal<string>('');
  
  apartmentNumber: number | null = null;

  ngOnInit() {
    this.initForm();
    this.loadGates();
    this.loadRequests();
    this.setApartmentNumber();
  }

  private initForm() {
    this.requestForm = this.fb.group({
      apartmentNumber: [{ value: '', disabled: true }],
      visitorName: ['', Validators.required],
      gateId: ['', Validators.required],
      dateFrom: ['', Validators.required],
      dateTo: ['', Validators.required],
      maxEntries: [3, Validators.required]
    });
  }

  private async setApartmentNumber() {
    try {
      // In a real app, get from auth
      this.apartmentNumber = 101; // Mock
      this.requestForm.patchValue({ apartmentNumber: this.apartmentNumber });
    } catch (error) {
      console.error('Error setting apartment number:', error);
    }
  }

  private async loadGates() {
    try {
      // In a real app, fetch from API
      const mockGates: Gate[] = [
        { id: '613bc93a-4c52-43fe-84d1-86f90bccf2a9', gate_name: 'Front Gate' },
        { id: '7a8c9b1d-2e3f-4a5b-6c7d-8e9f0a1b2c3d', gate_name: 'Back Gate' }
      ];
      this.gates.set(mockGates);
    } catch (error) {
      console.error('Error loading gates:', error);
      this.errorMessage.set(this.translation.t('errors.load_gates'));
    }
  }

  private async loadRequests() {
    try {
      // In a real app, fetch from /api/visitor-invitations?apartment=101
      const mockRequests: VisitorRequest[] = [
        {
          id: '1',
          apartment_number: 101,
          visitor_name: 'Jane Smith',
          gate_id: '613bc93a-4c52-43fe-84d1-86f90bccf2a9',
          gate_name: 'Front Gate',
          date_from: '2026-12-10',
          date_to: '2026-12-15',
          max_entries: 5,
          status: 'approved',
          pin_code: '123456',
          created_at: '2026-12-06',
          used_entries: 2
        }
      ];
      this.requests.set(mockRequests);
    } catch (error) {
      console.error('Error loading requests:', error);
    }
  }

  async submitRequest() {
    if (!this.requestForm.valid || !this.apartmentNumber) return;

    this.isSubmitting.set(true);
    this.successMessage.set('');
    this.errorMessage.set('');

    try {
      const formValue = this.requestForm.getRawValue();
      
      const payload = {
        apartment_number: this.apartmentNumber,
        visitor_name: formValue.visitorName,
        gate_id: formValue.gateId,
        date_from: formValue.dateFrom,
        date_to: formValue.dateTo,
        max_entries: formValue.maxEntries
      };

      // In a real app, call /api/visitor-invitations
      console.log('Submitting visitor request:', payload);

      // Mock success
      this.successMessage.set(this.translation.t('resident.visitors.request_sent'));
      this.requestForm.reset();
      this.requestForm.patchValue({ apartmentNumber: this.apartmentNumber });
      
      // Reload requests after delay
      setTimeout(() => this.loadRequests(), 1500);
    } catch (error) {
      console.error('Error submitting request:', error);
      this.errorMessage.set(this.translation.t('errors.submit_failed'));
    } finally {
      this.isSubmitting.set(false);
    }
  }

  async revokeRequest(requestId: string) {
    if (!confirm(this.translation.t('resident.visitors.confirm_revoke'))) return;

    try {
      // In a real app, call /api/visitor-invitations/{id}/revoke
      console.log('Revoking request:', requestId);
      this.loadRequests();
    } catch (error) {
      console.error('Error revoking request:', error);
      this.errorMessage.set(this.translation.t('errors.revoke_failed'));
    }
  }

  shareViWhatsApp(req: VisitorRequest) {
    if (!req.pin_code) return;
    
    const message = this.translation.t('resident.visitors.whatsapp_template', {
      visitor: req.visitor_name,
      gate: req.gate_name,
      pin: req.pin_code,
      validTo: req.date_to
    });
    
    const encoded = encodeURIComponent(message);
    window.open(`https://wa.me/?text=${encoded}`, '_blank');
  }

  copyPin(pin?: string) {
    if (!pin) return;
    navigator.clipboard.writeText(pin).then(() => {
      this.successMessage.set(this.translation.t('common.copied'));
      setTimeout(() => this.successMessage.set(''), 3000);
    });
  }

  maskPin(pin?: string): string {
    if (!pin) return '••••••';
    if (pin.length < 2) return pin;
    return pin.substring(0, 2) + '••••';
  }

  isFieldInvalid(fieldName: string): boolean {
    const field = this.requestForm.get(fieldName);
    return !!(field && field.invalid && (field.dirty || field.touched));
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
