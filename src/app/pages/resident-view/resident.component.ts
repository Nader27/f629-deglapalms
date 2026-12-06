import { Component, OnInit, computed, signal, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';
import { FinanceService } from '../../services/finance.service';
import { TranslationService } from '../../services/translation.service';
import { NotificationService } from '../../services/notification.service';
import { BuildingPlanComponent } from '../../components/building-plan.component';
import { FloorTabsComponent } from '../../components/floor-tabs.component';
import {
  Apartment,
  FLOORS,
  FloorName,
  GateCard,
  ResidentInfoApproval,
  generateBuildingLayout,
} from '../../models/building';
import { AppSettings, DEFAULT_SETTINGS } from '../../models/settings';
import { PaymentCollection, collectionColor, collectionName, collectionStatuses } from '../../models/payments';

@Component({
  selector: 'app-resident-view',
  standalone: true,
  imports: [RouterLink, DatePipe, FormsModule, BuildingPlanComponent, FloorTabsComponent],
  template: `
    <div class="min-h-screen bg-slate-900 text-white p-6" [attr.dir]="t.dir()">
      <header class="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 class="text-2xl font-bold">{{ t.t('appTitle') }}</h1>
          <p class="text-slate-400 text-sm">{{ t.t('feesPerApartment', { fees: feesSummary() }) }}</p>
        </div>
        <div class="flex gap-2">
          <button (click)="t.toggle()" class="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-sm">
            {{ t.t('languageButton') }}
          </button>
          @if (settings().whatsapp_url) {
            <a [href]="settings().whatsapp_url" target="_blank" rel="noopener"
              class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm">{{ t.t('whatsappGroup') }}</a>
          }
          <a routerLink="/admin/login" class="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-sm">{{ t.t('managerLogin') }}</a>
        </div>
      </header>

      <section class="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <button type="button" (click)="showTransactions.set(true)"
          class="text-left bg-slate-800 rounded-xl p-4 border border-slate-700 hover:border-indigo-500 transition">
          <p class="text-slate-400 text-xs uppercase">{{ t.t('buildingBoxBalance') }}</p>
          <p class="text-2xl font-bold">{{ finance.buildingBoxBalance() }} LE</p>
          <p class="text-indigo-400 text-xs mt-1">{{ t.t('viewTransactions') }} →</p>
        </button>
        <div class="bg-slate-800 rounded-xl p-4 border border-slate-700">
          <p class="text-slate-400 text-xs uppercase">{{ t.t('paymentProgress') }}</p>
          @for (item of progress(); track item.collection.id) {
            <div class="mt-2">
              <div class="flex justify-between gap-2 text-sm">
                <span class="font-semibold" [class]="color(item.collection).text">{{ name(item.collection) }}</span>
                <span>{{ t.t('paidOf', { paid: item.paid, total: item.total }) }}</span>
              </div>
              <div class="h-2 mt-1 rounded-full bg-slate-700 overflow-hidden">
                <div class="h-full" [class]="color(item.collection).bar" [style.width.%]="item.percent"></div>
              </div>
            </div>
          }
        </div>
        <button type="button" (click)="showVisitorRequest.set(true)"
          class="text-left bg-slate-800 rounded-xl p-4 border border-slate-700 hover:border-purple-500 transition">
          <p class="text-slate-400 text-xs uppercase">{{ t.t('visitor.create_invitation') }}</p>
          <p class="text-2xl font-bold">👤</p>
          <p class="text-purple-400 text-xs mt-1">{{ t.t('requestVisitorAccess') }} →</p>
        </button>
      </section>

      <!-- Visitor Request Section -->
      <section class="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div class="bg-slate-800 rounded-xl p-4 border border-slate-700 flex flex-wrap items-center gap-3 text-xs sm:col-span-3">
          <span class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-sky-700 inline-block"></span> {{ t.t('ownerOccupied') }}</span>
          <span class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-violet-700 inline-block"></span> {{ t.t('rented') }}</span>
          <span class="flex items-center gap-1"><span class="w-3 h-3 rounded bg-slate-700 inline-block"></span> {{ t.t('noInfo') }}</span>
          @for (collection of finance.activeCollections(); track collection.id) {
            <span class="flex items-center gap-1">
              <span class="w-4 h-4 rounded-full text-white text-[9px] flex items-center justify-center" [class]="color(collection).badge">✓</span>
              {{ t.t('paid') }} {{ name(collection) }}
            </span>
          }
        </div>
      </section>

      @if (loading()) {
        <p class="text-slate-400">{{ t.t('loadingLayout') }}</p>
      } @else {
        <div class="flex gap-3 items-start">
          <app-floor-tabs [floors]="floors" [selected]="selectedFloor()" (floorChange)="selectedFloor.set($event)" />
          <div class="flex-1 min-w-0">
            <app-building-plan [apartments]="apartments()" [floor]="selectedFloor()" [transactions]="finance.transactions()" [gateCards]="gateCards()" [collections]="finance.collections()" [paymentUrl]="settings().payment_url" [showPersonalInfo]="true" [editable]="true" (edit)="openInfoRequest($event)" />
          </div>
        </div>
      }

      @if (showTransactions()) {
        <div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" (click)="showTransactions.set(false)">
          <div class="bg-slate-800 border border-slate-700 rounded-xl p-5 w-full max-w-2xl max-h-[85vh] overflow-y-auto relative" (click)="$event.stopPropagation()">
            <button type="button" (click)="showTransactions.set(false)" aria-label="Close"
              class="absolute top-3 right-3 w-8 h-8 rounded-full bg-slate-700 hover:bg-slate-600 text-white flex items-center justify-center">✕</button>
            <h2 class="text-lg font-bold pr-8">{{ t.t('transactionsTitle') }}</h2>
            <p class="text-slate-400 text-sm mb-4">{{ t.t('transactionsSubtitle') }}</p>

            @if (!finance.transactions().length) {
              <p class="text-slate-500 text-sm">{{ t.t('noTransactionsYet') }}</p>
            } @else {
              <div class="overflow-x-auto">
                <table class="w-full text-sm">
                  <thead class="text-slate-400 uppercase text-xs">
                    <tr>
                      <th class="text-start px-3 py-2">{{ t.t('date') }}</th>
                      <!-- <th class="text-start px-3 py-2">{{ t.t('title') }}</th> -->
                      <th class="text-start px-3 py-2">{{ t.t('apartment') }}</th>
                      <th class="text-start px-3 py-2">{{ t.t('type') }}</th>
                      <th class="text-start px-3 py-2">{{ t.t('amount') }}</th>
                      <th class="text-start px-3 py-2">{{ t.t('image') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (tr of finance.transactions(); track tr.id) {
                      <tr class="border-t border-slate-700">
                        <td class="px-3 py-2 text-slate-400">{{ tr.created_at | date: 'short' }}</td>
                        <!-- <td class="px-3 py-2">{{ tr.title }}</td> -->
                        <td class="px-3 py-2">{{ tr.apt_number || '—' }}</td>
                        <td class="px-3 py-2">
                          <span [class.text-emerald-400]="tr.type === 'income'" [class.text-red-400]="tr.type === 'expense'">
                            {{ tr.type === 'income' ? t.t('income') : t.t('expense') }}
                          </span>
                        </td>
                        <td class="px-3 py-2 font-medium">{{ tr.amount }} LE</td>
                        <td class="px-3 py-2">
                          @if (tr.receipt_url) {
                            <a [href]="tr.receipt_url" target="_blank" rel="noopener">
                              <img [src]="tr.receipt_url" alt="" class="w-12 h-12 object-cover rounded-lg border border-slate-600" />
                            </a>
                          } @else {
                            —
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </div>
        </div>
      }
    </div>

    @if (editing(); as apt) {
      <div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" [attr.dir]="t.dir()" (click)="closeEdit()">
        <div class="bg-slate-800 border border-slate-700 rounded-xl p-5 w-full max-w-md" (click)="$event.stopPropagation()">
          <h2 class="text-lg font-bold text-slate-400 mb-4">{{ t.t('editApartment') }} {{ apt.apt_number }}</h2>
          <div class="space-y-3">
            <label class="flex items-center text-slate-400 gap-2 text-sm">
              <input type="checkbox" [(ngModel)]="infoForm.is_rented" />
              {{ t.t('rented') }}
            </label>
            @if (infoForm.is_rented) {
              <div>
                <label class="block text-xs text-slate-400 mb-1">{{ t.t('resident') }}</label>
                <input [(ngModel)]="infoForm.resident_name" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2" />
              </div>
              <div>
                <label class="block text-xs text-slate-400 mb-1">{{ t.t('resident_phone') }}</label>
                <input [(ngModel)]="infoForm.resident_phone" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2" />
              </div>
            }
            <div>
              <label class="block text-xs text-slate-400 mb-1">{{ t.t('owner') }}</label>
              <input [(ngModel)]="infoForm.owner_name" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2" />
            </div>
            <div>
              <label class="block text-xs text-slate-400 mb-1">{{ t.t('owner_phone') }}</label>
              <input [(ngModel)]="infoForm.owner_phone" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2" />
            </div>
          </div>
          @if (requestMessage()) {
            <p class="text-emerald-400 text-sm mt-3">{{ requestMessage() }}</p>
          }
          @if (requestError()) {
            <p class="text-red-400 text-sm mt-3">{{ requestError() }}</p>
          }
          <div class="flex justify-end gap-3 mt-6">
            <button type="button" (click)="closeEdit()" class="px-4 py-2 rounded-lg border border-slate-600 text-slate-300 text-sm">{{ t.t('close') }}</button>
            <button type="button" (click)="submitInfoRequest()" [disabled]="requestSaving()"
              class="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm disabled:opacity-50">
              {{ requestSaving() ? t.t('saving') : t.t('submitForReview') }}
            </button>
          </div>
        </div>
      </div>
    }

    @if (showVisitorRequest()) {
      <div class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" [attr.dir]="t.dir()" (click)="closeVisitorRequest()">
        <div class="bg-slate-800 border border-slate-700 rounded-xl p-5 w-full max-w-md" (click)="$event.stopPropagation()">
          <h2 class="text-lg font-bold text-white mb-4">{{ t.t('visitor.create_invitation') }}</h2>
          <div class="space-y-4">
            <!-- Apartment Selection -->
            <div>
              <label class="block text-xs text-slate-400 mb-1">{{ t.t('visitor.apartment') }} <span class="text-red-400">*</span></label>
              <select [(ngModel)]="visitorForm.apartment_number" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2">
                <option [value]="null">{{ t.t('selectOption') }}</option>
                @for (apt of apartments(); track apt.apt_number) {
                  <option [value]="apt.apt_number">{{ apt.apt_number }}</option>
                }
              </select>
            </div>
            <!-- Visitor Name -->
            <div>
              <label class="block text-xs text-slate-400 mb-1">{{ t.t('visitor.visitor_name') }} <span class="text-red-400">*</span></label>
              <input [(ngModel)]="visitorForm.visitor_name" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2" [placeholder]="t.t('visitor.visitor_name')" />
            </div>
            <!-- Valid From -->
            <div>
              <label class="block text-xs text-slate-400 mb-1">{{ t.t('visitor.date_from') }} <span class="text-red-400">*</span></label>
              <input type="date" [(ngModel)]="visitorForm.date_from" [min]="getTodayDate()" [max]="getMaxDateFrom()" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2" />
              <p class="text-xs text-slate-500 mt-1">{{ t.t('visitor.date_from_help') }}</p>
            </div>
            <!-- Valid Until -->
            <div>
              <label class="block text-xs text-slate-400 mb-1">{{ t.t('visitor.date_to') }} <span class="text-red-400">*</span></label>
              <input type="date" [(ngModel)]="visitorForm.date_to" [min]="visitorForm.date_from || getTodayDate()" [max]="getMaxDateTo()" [disabled]="!visitorForm.date_from" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2 disabled:opacity-50 disabled:cursor-not-allowed" />
              <p class="text-xs text-slate-500 mt-1">{{ t.t('visitor.date_to_help') }}</p>
            </div>
            <!-- Max Entries -->
            <div>
              <label class="block text-xs text-slate-400 mb-1">{{ t.t('visitor.max_entries') }}</label>
              <input type="number" [(ngModel)]="visitorForm.max_entries" min="1" class="w-full rounded-lg bg-slate-900 border border-slate-600 text-white px-3 py-2" />
            </div>
          </div>
          @if (visitorRequestMessage()) {
            <p class="text-emerald-400 text-sm mt-3">{{ visitorRequestMessage() }}</p>
          }
          @if (visitorRequestError()) {
            <p class="text-red-400 text-sm mt-3">{{ visitorRequestError() }}</p>
          }
          <div class="flex justify-end gap-3 mt-6">
            <button type="button" (click)="closeVisitorRequest()" class="px-4 py-2 rounded-lg border border-slate-600 text-slate-300 text-sm">{{ t.t('close') }}</button>
            <button type="button" (click)="submitVisitorRequest()" [disabled]="visitorRequestSaving() || !isDateRangeValid() || !visitorForm.visitor_name || !visitorForm.apartment_number"
              class="px-4 py-2 rounded-lg bg-purple-600 text-white text-sm disabled:opacity-50 disabled:cursor-not-allowed hover:bg-purple-500">
              {{ visitorRequestSaving() ? t.t('saving') : t.t('submitForReview') }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ResidentComponent implements OnInit {
  readonly floors = FLOORS;
  private supabase = inject(SupabaseService);
  public finance = inject(FinanceService);
  private notifications = inject(NotificationService);
  public t = inject(TranslationService);

  loading = signal(true);
  selectedFloor = signal<FloorName>('Ground');
  apartments = signal<Apartment[]>([]);
  gateCards = signal<GateCard[]>([]);
  settings = signal<AppSettings>(DEFAULT_SETTINGS);
  showTransactions = signal(false);
  showVisitorRequest = signal(false);
  residentSessionActive = signal(false);
  editing = signal<Apartment | null>(null);
  infoForm: ResidentInfoApproval = { apt_number: '', is_rented: false };
  visitorForm = {
    apartment_number: null as string | null,
    visitor_name: '',
    date_from: '',
    date_to: '',
    max_entries: 1,
  };

  /**
   * Determine gate based on apartment number.
   * Apartments 007, 008, 009, 010, 107, 108, 109, 110, 207, 208, 209, 210, 307, 308, 309, 310 → Front Gate
   * All others → Back Gate
   */
  private getGateForApartment(aptNumber: string): string {
    const num = parseInt(aptNumber, 10);
    const lastDigits = num % 100;
    if ([7, 8, 9, 10].includes(lastDigits)) {
      return '613bc93a-4c52-43fe-84d1-86f90bccf2a9'; // Front Gate
    }
    return '018d7e29-4402-4ded-86f5-b5ca2a5052cf'; // Back Gate
  }
  isDateRangeValid(): boolean {
    if (!this.visitorForm.date_from || !this.visitorForm.date_to) {
      return false;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const dateFrom = new Date(this.visitorForm.date_from);
    dateFrom.setHours(0, 0, 0, 0);
    
    const dateTo = new Date(this.visitorForm.date_to);
    dateTo.setHours(0, 0, 0, 0);

    // date_from can't be before today
    if (dateFrom < today) {
      return false;
    }

    // date_from can't be more than 1 week from today
    const maxFromDate = new Date(today);
    maxFromDate.setDate(maxFromDate.getDate() + 7);
    if (dateFrom > maxFromDate) {
      return false;
    }

    // date_to must be after date_from
    if (dateTo <= dateFrom) {
      return false;
    }

    // date_to can't be more than 1 week after date_from
    const maxToDate = new Date(dateFrom);
    maxToDate.setDate(maxToDate.getDate() + 7);
    if (dateTo > maxToDate) {
      return false;
    }

    return true;
  }

  /**
   * Get max allowed date for dateTo
   */
  getMaxDateTo(): string {
    if (!this.visitorForm.date_from) {
      return '';
    }
    const dateFrom = new Date(this.visitorForm.date_from);
    dateFrom.setDate(dateFrom.getDate() + 7);
    return dateFrom.toISOString().split('T')[0];
  }

  /**
   * Get today's date
   */
  getTodayDate(): string {
    return new Date().toISOString().split('T')[0];
  }

  /**
   * Get max allowed date for dateFrom (today + 7 days)
   */
  getMaxDateFrom(): string {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    return date.toISOString().split('T')[0];
  }
  requestSaving = signal(false);
  requestMessage = signal('');
  requestError = signal('');
  visitorRequestSaving = signal(false);
  visitorRequestMessage = signal('');
  visitorRequestError = signal('');

  progress = computed(() => {
    const list = this.apartments();
    const income = this.finance.incomeByApartment();
    const collections = this.finance.collections();
    const total = list.length;
    return this.finance.activeCollections().map((collection, index) => {
      const paid = list.filter(a => collectionStatuses(income.get(a.apt_number) ?? 0, collections)[index]?.paid).length;
      return { collection, paid, total, percent: total ? Math.round((paid / total) * 100) : 0 };
    });
  });

  feesSummary = computed(() => {
    const active = this.finance.activeCollections();
    const parts = active.map(c => `${this.name(c)} ${c.amount} LE`);
    if (active.length > 1) parts.push(this.t.t('totalDue', { amount: this.finance.totalDue() }));
    return parts.join(' · ');
  });

  constructor() { }

  async ngOnInit() {
    await Promise.all([this.load(), this.loadGateCards(), this.finance.loadTransactions(), this.finance.loadCollections(), this.loadSettings()]);
    
    // Set up resident session for receiving notifications
    this.setupResidentSession();
  }

  /**
   * Set up resident session for real-time notifications.
   * Checks if there's an existing session and subscribes to visitor invitation updates.
   */
  private setupResidentSession() {
    const existingSession = this.notifications.getResidentSession();
    
    if (existingSession) {
      console.log('[ResidentComponent] ✅ Existing resident session found:', existingSession.apartment_number);
      this.residentSessionActive.set(true);
      
      // Subscribe to updates on this apartment's visitor invitations
      this.notifications.subscribeToResidentUpdates(
        existingSession.apartment_number,
        (invitation) => {
          console.log('[ResidentComponent] Invitation update received:', invitation);
        }
      );
    } else {
      console.log('[ResidentComponent] ℹ️ No existing resident session - ready to create one when visitor request submitted');
    }
  }

  color(collection: PaymentCollection) {
    return collectionColor(collection);
  }

  name(collection: PaymentCollection): string {
    return collectionName(collection, this.t.lang());
  }

  async loadSettings() {
    try {
      this.settings.set(await this.supabase.getSettings());
    } catch {
      this.settings.set(DEFAULT_SETTINGS);
    }
  }

  async loadGateCards() {
    try {
      this.gateCards.set(await this.supabase.getAssignedGateCards());
    } catch {
      this.gateCards.set([]);
    }
  }

  openInfoRequest(apt: Apartment) {
    this.editing.set(apt);
    this.infoForm = {
      apt_number: apt.apt_number,
      is_rented: apt.is_rented,
      resident_name: apt.resident_name ?? '',
      resident_phone: apt.resident_phone ?? '',
      owner_name: apt.owner_name ?? '',
      owner_phone: apt.owner_phone ?? '',
    };
    this.requestMessage.set('');
    this.requestError.set('');
  }

  closeEdit() {
    this.editing.set(null);
  }

  async submitInfoRequest() {
    if (!this.editing()) return;
    this.requestSaving.set(true);
    this.requestMessage.set('');
    this.requestError.set('');
    try {
      await this.supabase.submitInfoApproval(this.infoForm);
      this.requestMessage.set(this.t.t('requestSubmitted'));
    } catch {
      this.requestError.set(this.t.t('requestFailed'));
    } finally {
      this.requestSaving.set(false);
    }
  }

  async load() {
    this.loading.set(true);
    const layout = generateBuildingLayout();
    let saved: Apartment[] = [];
    try {
      saved = await this.supabase.getApartments();
    } catch {
      saved = [];
    }
    const savedByNumber = new Map(saved.map(a => [a.apt_number, a]));
    const merged = layout.map(slot => savedByNumber.get(slot.apt_number) ?? slot);
    this.apartments.set(merged);
    this.loading.set(false);
  }

  openVisitorRequest() {
    this.showVisitorRequest.set(true);
    // Try to restore apartment from session
    const savedApt = sessionStorage.getItem('resident_apartment');
    this.visitorForm = {
      apartment_number: savedApt || null,
      visitor_name: '',
      date_from: '',
      date_to: '',
      max_entries: 1,
    };
    this.visitorRequestMessage.set('');
    this.visitorRequestError.set('');
  }

  closeVisitorRequest() {
    this.showVisitorRequest.set(false);
  }

  /**
   * Determine gate ID based on apartment number.
   * Apartments X07, X08, X09, X10 → Front Gate
   * All others → Back Gate
   * This is called from backend, but frontend can use same logic.
   */
  private getGateIdForApartment(aptNumber: number): string {
    const lastDigits = aptNumber % 100;
    if ([7, 8, 9, 10].includes(lastDigits)) {
      return '613bc93a-4c52-43fe-84d1-86f90bccf2a9'; // Front Gate
    }
    return '018d7e29-4402-4ded-86f5-b5ca2a5052cf'; // Back Gate
  }

  async submitVisitorRequest() {
    this.visitorRequestSaving.set(true);
    this.visitorRequestMessage.set('');
    this.visitorRequestError.set('');
    
    if (!this.visitorForm.apartment_number || !this.visitorForm.visitor_name || !this.visitorForm.date_from || !this.visitorForm.date_to) {
      this.visitorRequestError.set(this.t.t('validationRequired'));
      this.visitorRequestSaving.set(false);
      return;
    }

    if (!this.isDateRangeValid()) {
      this.visitorRequestError.set(this.t.t('visitor.invalid_date_range'));
      this.visitorRequestSaving.set(false);
      return;
    }

    try {
      const aptNumber = parseInt(this.visitorForm.apartment_number, 10);
      
      // Store resident session for receiving approval/rejection notifications
      // This creates a persistent session that allows residents to receive real-time updates
      const sessionId = this.notifications.storeResidentSession(this.visitorForm.apartment_number);
      console.log('[ResidentComponent] ✅ Resident session created for apartment', this.visitorForm.apartment_number);
      console.log('[ResidentComponent] 📱 Session will persist until browser tab closes');
      console.log('[ResidentComponent] 🔔 You will receive a browser notification when request is approved/rejected');
      
      // Subscribe to updates on this apartment's visitor invitations
      this.notifications.subscribeToResidentUpdates(
        this.visitorForm.apartment_number,
        (invitation) => {
          console.log('[ResidentComponent] 📲 Invitation update received:', invitation);
          this.residentSessionActive.set(true);
        }
      );
      
      this.residentSessionActive.set(true);

      // Determine gate based on apartment number (backend should validate this too)
      const gateId = this.getGateIdForApartment(aptNumber);

      await this.supabase.createVisitorInvitation({
        apartment_number: aptNumber,
        visitor_name: this.visitorForm.visitor_name,
        gate_id: gateId,
        date_from: this.visitorForm.date_from,
        date_to: this.visitorForm.date_to,
        max_entries: this.visitorForm.max_entries,
      });
      
      this.visitorRequestMessage.set(this.t.t('visitor.request_sent'));
      setTimeout(() => {
        this.closeVisitorRequest();
      }, 2000);
    } catch (error) {
      console.error('Failed to submit visitor request:', error);
      this.visitorRequestError.set(this.t.t('requestFailed'));
    } finally {
      this.visitorRequestSaving.set(false);
    }
  }
}

