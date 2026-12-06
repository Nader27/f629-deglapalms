import { Component, OnInit, OnDestroy, computed, signal, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';
import { NotificationService } from '../../services/notification.service';
import { TranslationService } from '../../services/translation.service';
import { FinanceService } from '../../services/finance.service';
import { BuildingPlanComponent } from '../../components/building-plan.component';
import { FloorTabsComponent } from '../../components/floor-tabs.component';
import { Apartment, FLOORS, FloorName, GateCard, ResidentInfoApproval, generateBuildingLayout } from '../../models/building';
import { AppSettings, DEFAULT_SETTINGS } from '../../models/settings';
import {
  CollectionStatus,
  MAX_PAYMENT_COLLECTIONS,
  PaymentCollection,
  collectionColor,
  collectionStatuses,
  isFullyPaid,
  nextCollectionSlot,
  nextUnpaidCollection,
} from '../../models/payments';

type CollectionForm = PaymentCollection & { saved: boolean };

@Component({
  selector: 'app-manage-residents',
  standalone: true,
  imports: [FormsModule, RouterLink, DatePipe, BuildingPlanComponent, FloorTabsComponent],
  template: `
    <div class="min-h-screen bg-slate-100">
      <!-- Full-width header with home button -->
      <header class="bg-white border-b border-slate-200 mb-6">
        <div class="p-6">
          <a routerLink="/" class="w-full block px-4 py-3 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-center font-bold flex items-center justify-center gap-2 transition">
            🏠 View Public Page (Home)
          </a>
        </div>

        <!-- Admin section buttons -->
        <div class="border-t border-slate-200 px-6 py-4">
          <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
            <a routerLink="/admin/residents" class="group block">
              <div class="p-4 rounded-lg bg-slate-50 hover:bg-blue-50 border border-slate-200 hover:border-blue-300 transition text-center">
                <div class="text-3xl mb-2">👥</div>
                <div class="font-semibold text-slate-800 group-hover:text-blue-600">Residents</div>
                <div class="text-xs text-slate-500">Manage apartments</div>
              </div>
            </a>
            <a routerLink="/admin/finance" class="group block">
              <div class="p-4 rounded-lg bg-slate-50 hover:bg-green-50 border border-slate-200 hover:border-green-300 transition text-center">
                <div class="text-3xl mb-2">💰</div>
                <div class="font-semibold text-slate-800 group-hover:text-green-600">Finance</div>
                <div class="text-xs text-slate-500">Income & expenses</div>
              </div>
            </a>
            <a routerLink="/admin/gate-qr" class="group block">
              <div class="p-4 rounded-lg bg-slate-50 hover:bg-orange-50 border border-slate-200 hover:border-orange-300 transition text-center">
                <div class="text-3xl mb-2">🔐</div>
                <div class="font-semibold text-slate-800 group-hover:text-orange-600">Gate Control</div>
                <div class="text-xs text-slate-500">QR & PIN management</div>
              </div>
            </a>
          </div>
        </div>

        <!-- Additional navigation -->
        <div class="border-t border-slate-200 px-6 py-3 bg-slate-50 flex gap-3 flex-wrap justify-end">
          <a routerLink="/admin/pending-approvals" class="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm hover:bg-amber-700 transition">
            ⏳ Pending Approvals
          </a>
          <a routerLink="/admin/gate-cards" class="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm hover:bg-indigo-700 transition">
            🎫 Gate Cards
          </a>
          <a routerLink="/admin/visitors" class="px-4 py-2 rounded-lg bg-purple-600 text-white text-sm hover:bg-purple-700 transition">
            📋 Visitors
          </a>
          <a routerLink="/admin/notifications" class="px-4 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-700 transition">
            🔔 Notifications
          </a>
        </div>
      </header>

      <!-- Main content -->
      <div class="p-6">
        <div class="mb-6">
          <h1 class="text-2xl font-bold text-slate-800">Manage Residents</h1>
          <p class="text-slate-500 text-sm">Per apartment: {{ feesSummary() }}</p>
        </div>

      @if (needsSeed()) {
        <div class="mb-6 p-4 rounded-lg bg-amber-50 border border-amber-300 flex items-center justify-between">
          <p class="text-amber-800 text-sm">No apartments found in the database yet. Seed the building layout to get started.</p>
          <button (click)="seedBuilding()" [disabled]="seeding()"
            class="px-4 py-2 rounded-lg bg-amber-600 text-white text-sm hover:bg-amber-500 disabled:opacity-50">
            {{ seeding() ? 'Seeding…' : 'Seed Building Layout' }}
          </button>
        </div>
      }

      <div class="mb-6 p-4 rounded-lg bg-white border border-slate-200">
        <p class="text-sm font-semibold text-slate-800 mb-3">Links shown to residents</p>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs text-slate-500 mb-1">Payment URL (shown as "Pay Maintenance" on unpaid apartments)</label>
            <input [(ngModel)]="settingsForm.payment_url" placeholder="https://..."
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
          <div>
            <label class="block text-xs text-slate-500 mb-1">WhatsApp Group URL</label>
            <input [(ngModel)]="settingsForm.whatsapp_url" placeholder="https://chat.whatsapp.com/..."
              class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          </div>
        </div>
        <button (click)="saveSettings()" [disabled]="savingSettings()"
          class="mt-3 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm hover:bg-indigo-500 disabled:opacity-50">
          {{ savingSettings() ? 'Saving…' : 'Save Settings' }}
        </button>
      </div>

      <div class="mb-6 p-4 rounded-lg bg-white border border-slate-200">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-1">
          <p class="text-sm font-semibold text-slate-800">Payment collections ({{ collectionForms().length }} / {{ maxCollections }})</p>
          <button type="button" (click)="startCollection()" [disabled]="collectionForms().length >= maxCollections"
            class="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-500 disabled:opacity-50">
            + Start new collection
          </button>
        </div>
        <p class="text-xs text-slate-500 mb-3">
          Each apartment's income is applied to active collections in order. Check 1 turns on once the first amount is covered,
          check 2 once the first + second amounts are covered, and so on. Changing or disabling an earlier collection shifts later checks.
        </p>
        <div class="space-y-2">
          @for (form of collectionForms(); track form.id; let last = $last) {
            <div class="grid grid-cols-2 md:grid-cols-[auto_1fr_1fr_8rem_auto_auto] gap-2 items-end rounded-lg border border-slate-200 p-2">
              <span class="self-center w-7 h-7 rounded-full text-white text-xs font-bold flex items-center justify-center" [class]="color(form).badge">{{ form.id }}</span>
              <div>
                <label class="block text-xs text-slate-500 mb-1">Name (English)</label>
                <input [(ngModel)]="form.name_en" placeholder="e.g. Building Cameras" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="block text-xs text-slate-500 mb-1">Name (Arabic)</label>
                <input [(ngModel)]="form.name_ar" dir="rtl" placeholder="مثال: كاميرات المبنى" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label class="block text-xs text-slate-500 mb-1">Amount (LE)</label>
                <input type="number" min="0" step="0.01" [(ngModel)]="form.amount" class="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <label class="flex items-center gap-2 text-sm text-slate-700 py-2">
                <input type="checkbox" [(ngModel)]="form.is_active" /> Active
              </label>
              <div class="flex gap-2 py-1">
                <button type="button" (click)="saveCollection(form)" [disabled]="collectionAction() === form.id"
                  class="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs hover:bg-indigo-500 disabled:opacity-50">
                  {{ collectionAction() === form.id ? 'Saving…' : (form.saved ? 'Save' : 'Create') }}
                </button>
                @if (last) {
                  <button type="button" (click)="deleteCollection(form)" [disabled]="collectionAction() === form.id"
                    class="px-3 py-1.5 rounded-lg border border-red-300 text-red-600 text-xs hover:bg-red-50 disabled:opacity-50">
                    {{ form.saved ? 'Delete' : 'Discard' }}
                  </button>
                }
              </div>
            </div>
          } @empty {
            <p class="text-sm text-slate-500">No collections yet. Start one to begin tracking payments.</p>
          }
        </div>
        @if (collectionError()) {
          <p class="text-red-600 text-sm mt-2">{{ collectionError() }}</p>
        }
      </div>

      <section class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div class="bg-white rounded-xl p-4 shadow-sm border border-slate-200">
          <p class="text-slate-500 text-xs uppercase">Total Apartments</p>
          <p class="text-2xl font-bold text-slate-800">{{ stats().total }}</p>
        </div>
        @for (item of stats().collections; track item.collection.id) {
          <div class="bg-white rounded-xl p-4 shadow-sm border border-slate-200">
            <p class="text-slate-500 text-xs uppercase">{{ item.collection.name_en }} ({{ item.collection.amount }} LE)</p>
            <p class="text-2xl font-bold">
              <span class="text-emerald-600">{{ item.paid }}</span>
              <span class="text-slate-400 text-base"> paid · </span>
              <span class="text-red-500">{{ item.unpaid }}</span>
              <span class="text-slate-400 text-base"> unpaid</span>
            </p>
          </div>
        }
        <div class="bg-white rounded-xl p-4 shadow-sm border border-slate-200">
          <p class="text-slate-500 text-xs uppercase">Rented</p>
          <p class="text-2xl font-bold text-indigo-600">{{ stats().rented }}</p>
        </div>
      </section>

      <section class="bg-white rounded-xl shadow-sm border border-amber-200 p-5 mb-6">
        <div class="flex items-center justify-between mb-4 rounded-lg bg-slate-800 px-3 py-2">
          <h2 class="font-semibold text-white">Pending Resident Information Requests</h2>
          <span class="rounded-full bg-amber-100 text-amber-800 px-2 py-1 text-xs font-semibold">{{ approvals().length }}</span>
        </div>
        @if (!approvals().length) {
          <p class="text-slate-500 text-sm">No pending requests.</p>
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="text-slate-500 uppercase text-xs">
                <tr>
                  <th class="text-left px-3 py-2">Apt #</th>
                  <th class="text-left px-3 py-2">Rented</th>
                  <th class="text-left px-3 py-2">Resident</th>
                  <th class="text-left px-3 py-2">Owner</th>
                  <th class="text-left px-3 py-2">Submitted</th>
                  <th class="text-left px-3 py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                @for (request of approvals(); track request.id) {
                  <tr class="border-t border-slate-100">
                    <td class="px-3 py-2 font-semibold">{{ request.apt_number }}</td>
                    <td class="px-3 py-2">{{ request.is_rented ? 'Yes' : 'No' }}</td>
                    <td class="px-3 py-2">{{ request.resident_name || '—' }}<br />@if (request.resident_phone) { <a [href]="'tel:' + request.resident_phone" class="text-slate-400 hover:underline">{{ request.resident_phone }}</a> } @else { <span class="text-slate-400">—</span> }</td>
                    <td class="px-3 py-2">{{ request.owner_name || '—' }}<br />@if (request.owner_phone) { <a [href]="'tel:' + request.owner_phone" class="text-slate-400 hover:underline">{{ request.owner_phone }}</a> } @else { <span class="text-slate-400">—</span> }</td>
                    <td class="px-3 py-2 text-slate-500">{{ request.created_at | date: 'short' }}</td>
                    <td class="px-3 py-2 whitespace-nowrap">
                      <button type="button" (click)="approveRequest(request)" [disabled]="approvalAction() === request.id"
                        class="text-emerald-600 hover:underline text-xs mr-3">Approve</button>
                      <button type="button" (click)="rejectRequest(request)" [disabled]="approvalAction() === request.id"
                        class="text-red-600 hover:underline text-xs">Reject</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <div class="bg-slate-900 rounded-xl p-4 mb-6">
        <div class="flex gap-3 items-start">
          <app-floor-tabs [floors]="floors" [selected]="selectedFloor()" (floorChange)="selectedFloor.set($event)" />
          <div class="flex-1 min-w-0">
            <app-building-plan [apartments]="apartments()" [floor]="selectedFloor()" [transactions]="finance.transactions()" [gateCards]="gateCards()" [collections]="finance.collections()" [showGateCardNumbers]="true" [showAddTransaction]="true" [showPersonalInfo]="true" [editable]="true" (edit)="openEdit($event)" (addTransaction)="openTransaction($event)" />
          </div>
        </div>
      </div>

      <input type="text" [ngModel]="searchTerm()" (ngModelChange)="searchTerm.set($event)" placeholder="Search by apartment number, resident or owner…"
        class="w-full mb-4 rounded-lg border border-slate-300 px-4 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500" />

      <details [open]="searchTerm().trim().length > 0" class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <summary class="cursor-pointer px-4 py-3 font-semibold text-slate-700">Apartment directory</summary>
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 text-slate-500 uppercase text-xs">
              <tr>
                <th class="text-left px-4 py-3">Apt #</th>
                <th class="text-left px-4 py-3">Floor / Block</th>
                <th class="text-left px-4 py-3">Contact</th>
                <th class="text-left px-4 py-3">Rented</th>
                @for (collection of finance.activeCollections(); track collection.id) {
                  <th class="text-left px-4 py-3">{{ collection.name_en }} ({{ collection.amount }} LE)</th>
                }
                <th class="text-left px-4 py-3">Remaining</th>
                <th class="text-left px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (apt of filteredApartments(); track apt.apt_number) {
                <tr class="border-t border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-2 font-semibold text-slate-800">{{ apt.apt_number }}</td>
                  <td class="px-4 py-2 text-slate-500">{{ apt.floor }} · {{ apt.block }}</td>
                  <td class="px-4 py-2">
                    @if (apt.is_rented) {
                      {{ apt.resident_name || '—' }} @if (apt.resident_phone) { <a [href]="'tel:' + apt.resident_phone" class="text-slate-400 hover:underline">{{ apt.resident_phone }}</a> }
                    } @else {
                      {{ apt.owner_name || '—' }} @if (apt.owner_phone) { <a [href]="'tel:' + apt.owner_phone" class="text-slate-400 hover:underline">{{ apt.owner_phone }}</a> }
                    }
                  </td>
                  <td class="px-4 py-2">
                    <button (click)="toggleRented(apt)"
                      class="px-2 py-1 rounded text-xs font-medium"
                      [class.bg-indigo-100]="apt.is_rented" [class.text-indigo-700]="apt.is_rented"
                      [class.bg-slate-100]="!apt.is_rented" [class.text-slate-500]="!apt.is_rented">
                      {{ apt.is_rented ? 'Rented' : 'Owner-occupied' }}
                    </button>
                  </td>
                  @for (status of statusesFor(apt); track status.collection.id) {
                    <td class="px-4 py-2">
                      <span
                        class="px-2 py-1 rounded text-xs font-medium"
                        [class.bg-emerald-100]="status.paid" [class.text-emerald-700]="status.paid"
                        [class.bg-amber-100]="!status.paid && status.covered > 0" [class.text-amber-700]="!status.paid && status.covered > 0"
                        [class.bg-red-100]="!status.paid && !status.covered" [class.text-red-600]="!status.paid && !status.covered">
                        {{ status.paid ? 'Paid' : (status.covered > 0 ? 'Partial ' + status.covered + ' LE' : 'Unpaid') }}
                      </span>
                    </td>
                  }
                  <td class="px-4 py-2 text-slate-600">{{ finance.remainingFor(apt.apt_number) }} LE</td>
                  <td class="px-4 py-2">
                    <button (click)="openEdit(apt)" class="text-indigo-600 hover:underline text-xs">Edit</button>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    </div>

    @if (editing(); as apt) {
      <div class="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50">
        <div class="bg-white rounded-2xl shadow-xl w-full max-w-md p-6">
          <h2 class="text-lg font-bold text-slate-800 mb-4">Apartment {{ apt.apt_number }}</h2>
          <div class="space-y-3">
            <label class="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" [(ngModel)]="editForm.is_rented" />
              Apartment is rented
            </label>
            @if (editForm.is_rented) {
            <div>
              <label class="block text-xs text-slate-500 mb-1">Resident Name</label>
              <input [(ngModel)]="editForm.resident_name" class="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Resident Phone</label>
              <input [(ngModel)]="editForm.resident_phone" class="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            }
            <div>
              <label class="block text-xs text-slate-500 mb-1">Owner Name</label>
              <input [(ngModel)]="editForm.owner_name" class="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Owner Phone</label>
              <input [(ngModel)]="editForm.owner_phone" class="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
          </div>
          <div class="flex justify-end gap-3 mt-6">
            <button (click)="closeEdit()" class="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm">Cancel</button>
            <button (click)="saveEdit()" [disabled]="saving()"
              class="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm hover:bg-indigo-500 disabled:opacity-50">
              {{ saving() ? 'Saving…' : 'Save' }}
            </button>
          </div>
        </div>
      </div>
    }

    @if (transactionTarget(); as apt) {
      <div class="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" (click)="closeTransaction()">
        <div class="bg-white rounded-2xl shadow-xl w-full max-w-md p-6" (click)="$event.stopPropagation()">
          <h2 class="text-lg font-bold text-slate-800 mb-4">Add transaction · Apartment {{ apt.apt_number }}</h2>
          <div class="space-y-3">
            <div>
              <label class="block text-xs text-slate-500 mb-1">Title</label>
              <input [(ngModel)]="transactionForm.title" class="w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs text-slate-500 mb-1">Amount (LE)</label>
                <input type="number" min="0" step="0.01" [(ngModel)]="transactionForm.amount" class="w-full rounded-lg border border-slate-300 px-3 py-2" />
                <p class="text-xs text-slate-500 mt-1">Remaining: {{ finance.remainingFor(apt.apt_number) }} LE</p>
              </div>
              <div>
                <label class="block text-xs text-slate-500 mb-1">Type</label>
                <select [(ngModel)]="transactionForm.type" class="w-full rounded-lg border border-slate-300 px-3 py-2">
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
              </div>
            </div>
            <div>
              <label class="block text-xs text-slate-500 mb-1">Receipt image (optional)</label>
              <label for="resident-transaction-image" class="inline-flex cursor-pointer rounded-lg bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700">Choose image</label>
              <span class="ml-3 text-sm text-slate-500">{{ transactionFile?.name || 'No image selected' }}</span>
              <input id="resident-transaction-image" type="file" accept="image/*" (change)="onTransactionFileSelected($event)" class="sr-only" />
            </div>
          </div>
          @if (transactionError()) {
            <p class="text-red-600 text-sm mt-3">{{ transactionError() }}</p>
          }
          <div class="flex justify-end gap-3 mt-6">
            <button type="button" (click)="closeTransaction()" class="px-4 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm">Cancel</button>
            <button type="button" (click)="saveTransaction(apt)" [disabled]="transactionSaving()"
              class="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm disabled:opacity-50">
              {{ transactionSaving() ? 'Saving…' : 'Add Transaction' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class ManageResidentsComponent implements OnInit, OnDestroy {
  readonly floors = FLOORS;
  readonly maxCollections = MAX_PAYMENT_COLLECTIONS;

  collectionForms = signal<CollectionForm[]>([]);
  collectionAction = signal<number | null>(null);
  collectionError = signal('');

  apartments = signal<Apartment[]>([]);
  gateCards = signal<GateCard[]>([]);
  searchTerm = signal('');
  selectedFloor = signal<FloorName>('Ground');
  editing = signal<Apartment | null>(null);
  editForm: Partial<Apartment> = {};
  loading = signal(true);
  seeding = signal(false);
  saving = signal(false);
  settingsForm: AppSettings = { ...DEFAULT_SETTINGS };
  savingSettings = signal(false);
  approvals = signal<ResidentInfoApproval[]>([]);
  approvalAction = signal<string | null>(null);
  transactionTarget = signal<Apartment | null>(null);
  transactionSaving = signal(false);
  transactionError = signal('');
  transactionFile: File | null = null;
  transactionForm: { title: string; amount: number | null; type: 'income' | 'expense' } = {
    title: '',
    amount: null,
    type: 'income',
  };

  private supabase = inject(SupabaseService);
  private notifications = inject(NotificationService);
  public t = inject(TranslationService);

  needsSeed = computed(() => !this.loading() && this.apartments().length === 0);

  filteredApartments = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const list = [...this.apartments()].sort((a, b) => a.apt_number.localeCompare(b.apt_number));
    if (!term) return list;
    return list.filter(a =>
      a.apt_number.toLowerCase().includes(term) ||
      (a.resident_name ?? '').toLowerCase().includes(term) ||
      (a.owner_name ?? '').toLowerCase().includes(term)
    );
  });

  stats = computed(() => {
    const list = this.apartments();
    const income = this.finance.incomeByApartment();
    const collections = this.finance.collections();
    const statuses = list.map(a => collectionStatuses(income.get(a.apt_number) ?? 0, collections));
    return {
      total: list.length,
      rented: list.filter(a => a.is_rented).length,
      collections: this.finance.activeCollections().map((collection, index) => {
        const paid = statuses.filter(s => s[index]?.paid).length;
        return { collection, paid, unpaid: list.length - paid };
      }),
    };
  });

  feesSummary = computed(() => {
    const active = this.finance.activeCollections();
    if (!active.length) return 'no active collections';
    const parts = active.map(c => `${c.name_en} ${c.amount} LE`).join(' · ');
    return active.length > 1 ? `${parts} (total ${this.finance.totalDue()} LE)` : parts;
  });

  constructor(public finance: FinanceService) { }

  async ngOnInit() {
    await Promise.all([this.load(), this.loadGateCards(), this.loadApprovals(), this.finance.loadTransactions(), this.loadCollections(), this.loadSettings()]);
    await this.syncPaymentStatuses();

    // Request notification permission for approval alerts
    await this.notifications.requestNotificationPermission();

    // Subscribe to new approval requests
    this.notifications.subscribeToApprovalRequests((count) => {
      // Update approvals count in real-time
      this.loadApprovals();
    });
  }

  ngOnDestroy() {
    this.notifications.unsubscribeFromApprovalRequests();
  }

  color(collection: Pick<PaymentCollection, 'id'>) {
    return collectionColor(collection);
  }

  statusesFor(apt: Apartment): CollectionStatus[] {
    return collectionStatuses(this.finance.incomeFor(apt.apt_number), this.finance.collections());
  }

  async loadCollections() {
    await this.finance.loadCollections();
    this.collectionForms.set(this.finance.collections().map(c => ({ ...c, saved: true })));
  }

  startCollection() {
    const slot = nextCollectionSlot(this.collectionForms());
    if (slot === null) return;
    this.collectionError.set('');
    this.collectionForms.update(list => [...list, { id: slot, name_en: '', name_ar: '', amount: 0, is_active: true, saved: false }]);
  }

  async saveCollection(form: CollectionForm) {
    const amount = Number(form.amount);
    if (!form.name_en.trim() || !form.name_ar.trim() || !Number.isFinite(amount) || amount < 0) {
      this.collectionError.set('Enter an English name, an Arabic name and a non-negative amount.');
      return;
    }

    this.collectionAction.set(form.id);
    this.collectionError.set('');
    try {
      const saved = await this.supabase.upsertPaymentCollection({ ...form, amount });
      this.collectionForms.update(list => list.map(item => (item.id === saved.id ? { ...saved, saved: true } : item)));
      this.finance.setCollections([...this.finance.collections().filter(c => c.id !== saved.id), saved]);
      await this.syncPaymentStatuses();
    } catch (error) {
      this.collectionError.set((error as { message?: string }).message || 'Could not save the collection.');
    } finally {
      this.collectionAction.set(null);
    }
  }

  async deleteCollection(form: CollectionForm) {
    if (form.saved && !confirm(`Delete the "${form.name_en}" collection? Payments stay recorded, but this check will disappear.`)) return;

    this.collectionAction.set(form.id);
    this.collectionError.set('');
    try {
      if (form.saved) await this.supabase.deletePaymentCollection(form.id);
      this.collectionForms.update(list => list.filter(item => item.id !== form.id));
      if (form.saved) {
        this.finance.setCollections(this.finance.collections().filter(c => c.id !== form.id));
        await this.syncPaymentStatuses();
      }
    } catch (error) {
      this.collectionError.set((error as { message?: string }).message || 'Could not delete the collection.');
    } finally {
      this.collectionAction.set(null);
    }
  }

  async loadSettings() {
    try {
      this.settingsForm = await this.supabase.getSettings();
    } catch {
      this.settingsForm = { ...DEFAULT_SETTINGS };
    }
  }

  async saveSettings() {
    this.savingSettings.set(true);
    try {
      this.settingsForm = await this.supabase.updateSettings(this.settingsForm);
    } finally {
      this.savingSettings.set(false);
    }
  }

  async load() {
    this.loading.set(true);
    const data = await this.supabase.getApartments();
    this.apartments.set(data);
    this.loading.set(false);
  }

  async loadApprovals() {
    this.approvals.set(await this.supabase.getInfoApprovals());
  }

  async loadGateCards() {
    try {
      this.gateCards.set(await this.supabase.getAssignedGateCards());
    } catch {
      this.gateCards.set([]);
    }
  }

  async seedBuilding() {
    this.seeding.set(true);
    const layout = generateBuildingLayout();
    await this.supabase.upsertApartments(layout);
    await this.load();
    this.seeding.set(false);
  }

  openTransaction(apt: Apartment) {
    const income = this.finance.incomeFor(apt.apt_number);
    const next = nextUnpaidCollection(income, this.finance.collections());
    const remaining = this.finance.remainingFor(apt.apt_number);
    this.transactionTarget.set(apt);
    this.transactionForm = {
      title: `${next?.name_en || 'Maintenance'} - Apt ${apt.apt_number}`,
      amount: remaining > 0 ? remaining : null,
      type: 'income',
    };
    this.transactionFile = null;
    this.transactionError.set('');
  }

  closeTransaction() {
    if (!this.transactionSaving()) {
      this.transactionTarget.set(null);
      this.transactionFile = null;
      this.transactionError.set('');
    }
  }

  onTransactionFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    this.transactionFile = input.files?.[0] ?? null;
  }

  async saveTransaction(apt: Apartment) {
    const amount = Number(this.transactionForm.amount);
    if (!this.transactionForm.title.trim() || !Number.isFinite(amount) || amount <= 0) {
      this.transactionError.set('Enter a title and a positive amount.');
      return;
    }

    this.transactionSaving.set(true);
    this.transactionError.set('');
    try {
      const receiptUrl = this.transactionFile ? await this.supabase.uploadReceipt(this.transactionFile) : null;
      await this.finance.addTransaction({
        title: this.transactionForm.title.trim(),
        amount,
        type: this.transactionForm.type,
        apt_number: apt.apt_number,
        receipt_url: receiptUrl,
      });
      await this.syncPaymentStatuses();
      this.transactionTarget.set(null);
      this.transactionFile = null;
    } catch (error) {
      this.transactionError.set((error as { message?: string }).message || 'Could not save the transaction.');
    } finally {
      this.transactionSaving.set(false);
    }
  }

  private async syncPaymentStatuses() {
    const incomeByApartment = this.finance.incomeByApartment();
    const collections = this.finance.collections();
    const paidFor = (apt: Apartment) => isFullyPaid(incomeByApartment.get(apt.apt_number) ?? 0, collections);

    const updates = this.apartments()
      .filter(apt => apt.has_paid !== paidFor(apt))
      .map(async apt => {
        const updated = await this.supabase.updateApartment(apt.apt_number, { has_paid: paidFor(apt) });
        this.patchLocal(updated);
      });
    await Promise.all(updates);
  }

  async toggleRented(apt: Apartment) {
    const updated = await this.supabase.updateApartment(apt.apt_number, { is_rented: !apt.is_rented });
    this.patchLocal(updated);
  }

  openEdit(apt: Apartment) {
    this.editing.set(apt);
    this.editForm = { ...apt };
  }

  closeEdit() {
    this.editing.set(null);
  }

  async saveEdit() {
    const apt = this.editing();
    if (!apt) return;
    this.saving.set(true);
    const updated = await this.supabase.updateApartment(apt.apt_number, {
      is_rented: !!this.editForm.is_rented,
      resident_name: this.editForm.resident_name ?? '',
      resident_phone: this.editForm.resident_phone ?? '',
      owner_name: this.editForm.owner_name ?? '',
      owner_phone: this.editForm.owner_phone ?? '',
    });
    this.patchLocal(updated);
    this.saving.set(false);
    this.closeEdit();
  }

  async approveRequest(request: ResidentInfoApproval) {
    if (!request.id) return;
    this.approvalAction.set(request.id);
    try {
      const updated = await this.supabase.approveInfoRequest(request);
      this.patchLocal(updated);
      this.approvals.update(list => list.filter(item => item.id !== request.id));
    } finally {
      this.approvalAction.set(null);
    }
  }

  async rejectRequest(request: ResidentInfoApproval) {
    if (!request.id) return;
    this.approvalAction.set(request.id);
    try {
      await this.supabase.deleteInfoApproval(request.id);
      this.approvals.update(list => list.filter(item => item.id !== request.id));
    } finally {
      this.approvalAction.set(null);
    }
  }

  private patchLocal(updated: Apartment) {
    this.apartments.update(list => list.map(a => (a.apt_number === updated.apt_number ? updated : a)));
  }
}
