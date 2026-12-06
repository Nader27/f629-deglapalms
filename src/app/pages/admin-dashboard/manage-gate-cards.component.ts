import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { RfidFobPreviewComponent } from '../../components/rfid-fob-preview.component';
import {
  GateCard,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  StaffRole,
  gateCardHolderLabel,
  gateCardHolderValue,
  normalizeGateCardId,
  parseGateCardHolder,
} from '../../models/building';
import { SupabaseService } from '../../services/supabase.service';
import { environment } from '../../../environments/environment';

export type GateCardImportRow = Pick<GateCard, 'card_id' | 'apt_number'> & { staff_role: StaffRole | null; is_blocked: boolean };

export interface GateCardCsvImport {
  cards: GateCardImportRow[];
  warnings: string[];
  errors: string[];
}

function parseCsvRows(csv: string): { rows: string[][]; error?: string } {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < csv.length; index++) {
    const character = csv[index];
    if (inQuotes) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"';
        index++;
      } else if (character === '"') {
        inQuotes = false;
      } else {
        field += character;
      }
    } else if (character === '"') {
      inQuotes = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
    } else if (character === '\n') {
      row.push(field.replace(/\r$/, ''));
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
      field = '';
    } else {
      field += character;
    }
  }

  if (inQuotes) return { rows, error: 'The CSV contains an unclosed quoted field.' };
  row.push(field.replace(/\r$/, ''));
  if (row.some(value => value.trim())) rows.push(row);
  return { rows };
}

function isHeader(row: string[]): boolean {
  const cardHeader = row[0]?.trim().toLowerCase().replace(/[_ -]/g, '');
  const apartmentHeader = row[1]?.trim().toLowerCase().replace(/[_ -]/g, '');
  return ['card', 'cardid', 'cardnumber'].includes(cardHeader)
    && ['apt', 'apartment', 'aptnumber', 'apartmentnumber', 'holder', 'assignedto'].includes(apartmentHeader);
}

export function parseGateCardsCsv(csv: string, apartments: ReadonlySet<string>, blockedCardIds: ReadonlySet<string> = new Set()): GateCardCsvImport {
  const parsed = parseCsvRows(csv);
  if (parsed.error) return { cards: [], warnings: [], errors: [parsed.error] };

  const hasHeader = isHeader(parsed.rows[0] ?? []);
  const rows = hasHeader ? parsed.rows.slice(1) : parsed.rows;
  const cards = new Map<string, GateCardImportRow>();
  const warnings: string[] = [];
  const errors: string[] = [];

  rows.forEach((row, index) => {
    const rowNumber = index + (hasHeader ? 2 : 1);
    const rawCardId = row[0]?.trim() ?? '';
    const aptNumber = row[1]?.trim() ?? '';
    const cardId = normalizeGateCardId(rawCardId);

    if (!cardId) {
      errors.push(`Row ${rowNumber}: card number must contain 1 to 10 digits.`);
      return;
    }

    if (blockedCardIds.has(cardId)) {
      warnings.push(`Row ${rowNumber}: card ${cardId} is blocked and was skipped.`);
      return;
    }

    if (row[2]?.trim().toLowerCase() === 'blocked') {
      cards.delete(cardId);
      cards.set(cardId, { card_id: cardId, apt_number: null, staff_role: null, is_blocked: true });
      return;
    }

    const holder = parseGateCardHolder(aptNumber);
    if (holder?.staff_role) {
      cards.delete(cardId);
      cards.set(cardId, { card_id: cardId, apt_number: null, staff_role: holder.staff_role, is_blocked: false });
      return;
    }

    const normalizedApartment = holder?.apt_number && apartments.has(holder.apt_number) ? holder.apt_number : null;
    if (aptNumber && !normalizedApartment) {
      warnings.push(`Row ${rowNumber}: apartment ${aptNumber} was not found and card ${cardId} was left unassigned.`);
    }
    cards.delete(cardId);
    cards.set(cardId, { card_id: cardId, apt_number: normalizedApartment, staff_role: null, is_blocked: false });
  });

  return { cards: [...cards.values()], warnings, errors };
}

/** Same column layout the importer reads: card_id, holder (apartment / security / admin), status. */
export function gateCardsToCsv(cards: readonly GateCard[]): string {
  const lines = [...cards]
    .sort((a, b) => a.card_id.localeCompare(b.card_id))
    .map(card => {
      const status = card.is_blocked ? 'blocked' : (card.apt_number || card.staff_role) ? 'assigned' : 'unassigned';
      const holder = card.is_blocked ? '' : card.staff_role ?? card.apt_number ?? '';
      return [card.card_id, holder, status].join(',');
    });
  return ['card_id,holder,status', ...lines].join('\r\n') + '\r\n';
}

export function matchesApartmentFilter(card: GateCard, filter: string): boolean {
  if (!filter) return true;
  if (filter === '__blocked__') return !!card.is_blocked;
  if (filter === '__unassigned__') return !card.apt_number && !card.staff_role && !card.is_blocked;
  if (filter === '__staff__') return !!card.staff_role;
  return gateCardHolderValue(card) === filter;
}

@Component({
  selector: 'app-manage-gate-cards',
  standalone: true,
  imports: [FormsModule, RouterLink, RfidFobPreviewComponent],
  template: `
    <div class="min-h-screen bg-slate-100 p-6">
      <header class="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 class="text-2xl font-bold text-slate-800">Gate Cards</h1>
          <p class="text-slate-500 text-sm">Assign RFID cards to apartments or building staff (security / admin)</p>
        </div>
        <nav class="flex gap-2">
          <a routerLink="/admin/residents" class="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm hover:bg-slate-700">← Residents</a>
          <a routerLink="/admin/finance" class="px-4 py-2 rounded-lg bg-white border border-slate-300 text-sm hover:bg-slate-50">Finance →</a>
          <a routerLink="/" class="px-4 py-2 rounded-lg bg-white border border-slate-300 text-sm hover:bg-slate-50">Public Page</a>
        </nav>
      </header>

      <section class="bg-white rounded-xl shadow-sm border border-slate-200 p-5 mb-6">
        <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-5">
          <div>
            <label class="block text-xs text-slate-500 mb-1">Holder</label>
            <select [ngModel]="selectedApartmentFilter()" (ngModelChange)="setApartmentFilter($event)" class="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
              <option value="">All cards</option>
              <option value="__unassigned__">Unassigned</option>
              <option value="__blocked__">Blocked (lost / stolen)</option>
              <option value="__staff__">All staff keys</option>
              @for (role of staffRoles; track role) {
                <option [value]="'staff:' + role">{{ staffRoleLabels[role] }} (staff)</option>
              }
              @for (apt of apartments(); track apt.apt_number) {
                <option [value]="apt.apt_number">Apartment {{ apt.apt_number }}</option>
              }
            </select>
          </div>
          <div>
            <label class="block text-xs text-slate-500 mb-1">Card number</label>
            <select [ngModel]="selectedCardFilter()" (ngModelChange)="selectedCardFilter.set($event)" class="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
              <option value="">All card numbers</option>
              @for (card of cardFilterOptions(); track card.id) {
                <option [value]="card.card_id">{{ card.card_id }}</option>
              }
            </select>
          </div>
        </div>
        <div class="flex flex-wrap items-end justify-between gap-5">
          <div>
            <h2 class="font-semibold text-slate-800">Card preview</h2>
            <p class="text-xs text-slate-500 mt-1">Select a card above or enter a card number when adding one.</p>
          </div>
          <app-rfid-fob-preview [cardId]="previewCardId()" />
        </div>
        <div class="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <h3 class="font-semibold text-slate-800 mb-1">Gate keypad instructions</h3>
          <p class="text-xs text-slate-500 mb-3">Type these codes on the gate keypad. {{ previewCardId() ? 'Card ' + previewCardId() + ' is used below.' : 'Select a card above to fill in the card number.' }}</p>
          <dl class="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
            <div>
              <dt class="text-xs text-slate-500">Open gate</dt>
              <dd class="font-mono text-slate-800 break-all">{{ openGateCode }}</dd>
            </div>
            <div>
              <dt class="text-xs text-slate-500">Add card</dt>
              <dd class="font-mono text-slate-800 break-all">{{ addCardCode() }}</dd>
            </div>
            <div>
              <dt class="text-xs text-slate-500">Remove card</dt>
              <dd class="font-mono text-slate-800 break-all">{{ removeCardCode() }}</dd>
            </div>
          </dl>
        </div>
        <button (click)="openAddCardModal()" class="mt-5 rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm hover:bg-indigo-500">
          Add RFID Card
        </button>
        <div class="mt-5 border-t border-slate-200 pt-4">
          <h3 class="font-semibold text-slate-800 mb-2">Import cards from CSV</h3>
          <p class="text-xs text-slate-500 mb-3">Use card number and holder columns. Card numbers are stored as 10 digits; missing leading zeros are added automatically. The holder is an apartment number, or <span class="font-mono">security</span> / <span class="font-mono">admin</span> for staff keys, and can be empty to leave a card unassigned.</p>
          <div class="flex flex-wrap items-center gap-3">
            <label for="gate-card-csv" class="cursor-pointer rounded-lg bg-slate-800 px-4 py-2 text-sm text-white hover:bg-slate-700">
              Choose CSV
            </label>
            <span class="text-sm text-slate-500">{{ selectedCsvFile?.name || 'No CSV selected' }}</span>
            <input id="gate-card-csv" type="file" accept=".csv,text/csv" (change)="onCsvSelected($event)" class="sr-only" />
            <button (click)="importCsv()" [disabled]="importing() || !selectedCsvFile"
              class="rounded-lg bg-emerald-600 text-white px-4 py-2 text-sm hover:bg-emerald-500 disabled:opacity-50">
              {{ importing() ? 'Importing…' : 'Import CSV' }}
            </button>
            <button (click)="exportCsv()" [disabled]="!cards().length"
              class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              Export CSV
            </button>
          </div>
          <p class="text-xs text-slate-400 mt-2">Export downloads every card as <span class="font-mono">card_id,holder,status</span>; the same file can be imported again. Rows with status <span class="font-mono">blocked</span> are imported as blocked.</p>
        </div>
        @if (message()) {
          <p class="mt-3 text-sm" [class.text-emerald-600]="messageType() === 'success'" [class.text-red-600]="messageType() === 'error'">
            {{ message() }}
          </p>
        }
      </section>

      <details class="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <summary class="cursor-pointer px-4 py-3 font-semibold text-slate-800">View card table</summary>
        <div class="p-4 border-t border-slate-200">
          <input type="text" [ngModel]="searchTerm()" (ngModelChange)="searchTerm.set($event)" placeholder="Search by card ID, apartment or staff role…"
            class="w-full rounded-lg border border-slate-300 px-3 py-2" />
        </div>
        @if (loading()) {
          <p class="p-4 text-slate-500 text-sm">Loading cards…</p>
        } @else if (!filteredCards().length) {
          <p class="p-4 text-slate-500 text-sm">No gate cards found.</p>
        } @else {
          <div class="overflow-x-auto">
            <table class="w-full text-sm">
              <thead class="bg-slate-50 text-slate-500 uppercase text-xs">
                <tr>
                  <th class="text-left px-4 py-3">Card ID</th>
                  <th class="text-left px-4 py-3">Holder</th>
                  <th class="text-left px-4 py-3">Status</th>
                  <th class="text-left px-4 py-3">Assigned</th>
                  <th class="text-right px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody>
                @for (card of filteredCards(); track card.id) {
                  <tr class="border-t border-slate-100" [class.bg-red-50]="card.is_blocked">
                    <td class="px-4 py-3 font-mono font-semibold text-slate-800" [class.line-through]="card.is_blocked">{{ card.card_id }}</td>
                    <td class="px-4 py-3">
                      @if (card.staff_role) {
                        <span class="px-2 py-1 rounded text-xs font-medium bg-indigo-100 text-indigo-700">{{ holderLabel(card) }}</span>
                      } @else {
                        {{ holderLabel(card) || '—' }}
                      }
                    </td>
                    <td class="px-4 py-3">
                      @if (card.is_blocked) {
                        <span class="px-2 py-1 rounded text-xs font-medium bg-red-100 text-red-700">Blocked</span>
                      } @else if (isAssigned(card)) {
                        <span class="px-2 py-1 rounded text-xs font-medium bg-emerald-100 text-emerald-700">Assigned</span>
                      } @else {
                        <span class="px-2 py-1 rounded text-xs font-medium bg-slate-100 text-slate-600">Unassigned</span>
                      }
                    </td>
                    <td class="px-4 py-3 text-slate-500">{{ card.created_at ? formatDate(card.created_at) : '—' }}</td>
                    <td class="px-4 py-3 text-right whitespace-nowrap">
                      @if (card.is_blocked) {
                        <button (click)="setBlocked(card, false)" [disabled]="saving() || removingId() === card.id"
                          class="text-emerald-600 hover:underline text-xs disabled:opacity-50">
                          Unblock
                        </button>
                      } @else {
                        <button (click)="openAssignmentModal(card)" [disabled]="saving() || removingId() === card.id"
                          class="text-indigo-600 hover:underline text-xs disabled:opacity-50">
                          {{ isAssigned(card) ? 'Reassign' : 'Assign' }}
                        </button>
                        @if (isAssigned(card)) {
                          <button (click)="unassignCard(card)" [disabled]="saving() || removingId() === card.id"
                            class="ml-3 text-amber-600 hover:underline text-xs disabled:opacity-50">
                            Unassign
                          </button>
                        }
                        <button (click)="setBlocked(card, true)" [disabled]="saving() || removingId() === card.id"
                          class="ml-3 text-red-700 hover:underline text-xs font-semibold disabled:opacity-50">
                          Block
                        </button>
                      }
                      <button (click)="removeCard(card)" [disabled]="removingId() === card.id"
                        class="ml-3 text-red-600 hover:underline text-xs disabled:opacity-50">
                        {{ removingId() === card.id ? 'Removing…' : 'Remove' }}
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </details>

      @if (showAddCardModal()) {
        <div class="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="add-card-title">
          <section class="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
            <div class="flex items-center justify-between gap-4 mb-4">
              <h2 id="add-card-title" class="font-semibold text-slate-800">Add RFID Card</h2>
              <button (click)="closeAddCardModal()" class="text-slate-500 hover:text-slate-800" aria-label="Close">×</button>
            </div>
            <div class="grid grid-cols-2 gap-2 mb-4">
              <button (click)="setAddCardMode('new')" [class.bg-indigo-600]="addCardMode() === 'new'" [class.text-white]="addCardMode() === 'new'"
                class="rounded-lg border border-slate-300 px-3 py-2 text-sm">Add new card</button>
              <button (click)="setAddCardMode('existing')" [class.bg-indigo-600]="addCardMode() === 'existing'" [class.text-white]="addCardMode() === 'existing'"
                class="rounded-lg border border-slate-300 px-3 py-2 text-sm">Assign existing unassigned card</button>
            </div>
            <div class="grid gap-3">
              @if (addCardMode() === 'existing') {
                <div>
                  <label class="block text-xs text-slate-500 mb-1">Unassigned card</label>
                  <select [ngModel]="selectedExistingCardId()" (ngModelChange)="selectedExistingCardId.set($event)" class="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
                    <option value="">Select card</option>
                    @for (card of unassignedCards(); track card.id) {
                      <option [value]="card.card_id">{{ card.card_id }}</option>
                    }
                  </select>
                </div>
              }
              <div>
                <label class="block text-xs text-slate-500 mb-1">Assign to</label>
                <select [(ngModel)]="form.apt_number" [disabled]="addCardMode() === 'existing' && !selectedExistingCardId()" class="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white disabled:bg-slate-100">
                  <option value="">Select apartment or staff</option>
                  <optgroup label="Staff">
                    @for (role of staffRoles; track role) {
                      <option [value]="'staff:' + role">{{ staffRoleLabels[role] }}</option>
                    }
                  </optgroup>
                  <optgroup label="Apartments">
                    @for (apt of apartments(); track apt.apt_number) {
                      <option [value]="apt.apt_number">Apartment {{ apt.apt_number }}</option>
                    }
                  </optgroup>
                </select>
              </div>
              @if (addCardMode() === 'new') {
                <div>
                <label class="block text-xs text-slate-500 mb-1">Numeric RFID Card ID</label>
                <input type="text" inputmode="numeric" pattern="[0-9]*" [ngModel]="manualCardId()" (ngModelChange)="setManualCardId($event)" placeholder="0002379787"
                  class="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono" />
                </div>
              }
            </div>
            <div class="mt-5 flex justify-end gap-2">
              <button (click)="closeAddCardModal()" class="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">Cancel</button>
              <button (click)="assignCard()" [disabled]="saving()" class="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm hover:bg-indigo-500 disabled:opacity-50">
                {{ saving() ? 'Assigning…' : 'Assign Card' }}
              </button>
            </div>
          </section>
        </div>
      }

      @if (showAssignmentModal() && assignmentCard(); as card) {
        <div class="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="assignment-title">
          <section class="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
            <div class="flex items-center justify-between gap-4 mb-4">
              <h2 id="assignment-title" class="font-semibold text-slate-800">{{ isAssigned(card) ? 'Reassign' : 'Assign' }} Card {{ card.card_id }}</h2>
              <button (click)="closeAssignmentModal()" class="text-slate-500 hover:text-slate-800" aria-label="Close">×</button>
            </div>
            <label class="block text-xs text-slate-500 mb-1">Assign to</label>
            <select [ngModel]="assignmentApartment()" (ngModelChange)="assignmentApartment.set($event)" class="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white">
              <option value="">Select apartment or staff</option>
              <optgroup label="Staff">
                @for (role of staffRoles; track role) {
                  <option [value]="'staff:' + role">{{ staffRoleLabels[role] }}</option>
                }
              </optgroup>
              <optgroup label="Apartments">
                @for (apt of apartments(); track apt.apt_number) {
                  <option [value]="apt.apt_number">Apartment {{ apt.apt_number }}</option>
                }
              </optgroup>
            </select>
            <div class="mt-5 flex justify-end gap-2">
              <button (click)="closeAssignmentModal()" class="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50">Cancel</button>
              <button (click)="saveAssignment()" [disabled]="saving()" class="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm hover:bg-indigo-500 disabled:opacity-50">{{ saving() ? 'Saving…' : 'Save assignment' }}</button>
            </div>
          </section>
        </div>
      }

      @if (showBlockCardModal() && blockCardData(); as data) {
        <div class="fixed inset-0 z-10 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="block-card-title">
          <section class="w-full max-w-lg rounded-xl bg-white p-5 shadow-xl">
            <div class="flex items-center justify-between gap-4 mb-4">
              <h2 id="block-card-title" class="font-semibold text-slate-800">{{ data.blocked ? 'Block' : 'Unblock' }} Card {{ data.card.card_id }}</h2>
              <button (click)="closeBlockCardModal()" class="text-slate-500 hover:text-slate-800" aria-label="Close">×</button>
            </div>
            
            @if (data.blocked) {
              <div class="mb-4">
                <p class="text-sm text-slate-700 mb-3">This card will be blocked and unassigned from {{ holderLabel(data.card) || 'any holder' }}.</p>
                <p class="text-sm text-slate-700 mb-3">Use the following code on the gate keypad to <strong>remove</strong> this card:</p>
                <div class="rounded-lg bg-slate-100 p-3 border border-slate-300">
                  <div class="text-xs text-slate-500 mb-1">Remove card code</div>
                  <div class="font-mono text-lg text-slate-800 break-all font-semibold">{{ removeCardCode() }}</div>
                </div>
              </div>
            } @else {
              <div class="mb-4">
                <p class="text-sm text-slate-700 mb-3">This card will be unblocked and become available for assignment.</p>
                <p class="text-sm text-slate-700 mb-3">Use the following code on the gate keypad to <strong>add</strong> this card back:</p>
                <div class="rounded-lg bg-slate-100 p-3 border border-slate-300">
                  <div class="text-xs text-slate-500 mb-1">Add card code</div>
                  <div class="font-mono text-lg text-slate-800 break-all font-semibold">{{ addCardCode() }}</div>
                </div>
              </div>
            }

            <div class="mt-5 flex justify-end gap-2">
              <button (click)="closeBlockCardModal()" [disabled]="saving()" class="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button (click)="confirmBlockCard()" [disabled]="saving()" [class.bg-red-600]="data.blocked" [class.hover:bg-red-500]="data.blocked" [class.bg-emerald-600]="!data.blocked" [class.hover:bg-emerald-500]="!data.blocked"
                class="rounded-lg text-white px-4 py-2 text-sm disabled:opacity-50">
                {{ saving() ? (data.blocked ? 'Blocking…' : 'Unblocking…') : (data.blocked ? 'Block card' : 'Unblock card') }}
              </button>
            </div>
          </section>
        </div>
      }
    </div>
  `,
})
export class ManageGateCardsComponent implements OnInit {
  apartments = signal<{ apt_number: string }[]>([]);
  cards = signal<GateCard[]>([]);
  loading = signal(true);
  saving = signal(false);
  removingId = signal<string | null>(null);
  importing = signal(false);
  searchTerm = signal('');
  selectedApartmentFilter = signal('');
  selectedCardFilter = signal('');
  manualCardId = signal('');
  addCardMode = signal<'new' | 'existing'>('new');
  selectedExistingCardId = signal('');
  showAddCardModal = signal(false);
  showAssignmentModal = signal(false);
  assignmentCard = signal<GateCard | null>(null);
  assignmentApartment = signal('');
  showBlockCardModal = signal(false);
  blockCardData = signal<{ card: GateCard; blocked: boolean } | null>(null);
  message = signal('');
  messageType = signal<'success' | 'error'>('success');
  selectedCsvFile: File | null = null;
  form = { apt_number: '', card_id: '' };

  cardFilterOptions = computed(() => {
    const apartment = this.selectedApartmentFilter();
    return this.cards()
      .filter(card => matchesApartmentFilter(card, apartment))
      .sort((a, b) => a.card_id.localeCompare(b.card_id));
  });

  unassignedCards = computed(() => this.cards().filter(card => !this.isAssigned(card) && !card.is_blocked).sort((a, b) => a.card_id.localeCompare(b.card_id)));

  readonly staffRoles = STAFF_ROLES;
  readonly staffRoleLabels = STAFF_ROLE_LABELS;

  previewCardId = computed(() => this.selectedCardFilter()
    || this.selectedExistingCardId()
    || this.manualCardId());

  readonly openGateCode = `${environment.pin}#`;
  addCardCode = computed(() => `*${environment.admin_pin}#*04#*${this.previewCardId() || '0000000000'}#`);
  removeCardCode = computed(() => `*${environment.admin_pin}#*07#*${this.previewCardId() || '0000000000'}#`);

  filteredCards = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    const apartment = this.selectedApartmentFilter();
    const cardId = this.selectedCardFilter();
    return [...this.cards()]
      .filter(card => matchesApartmentFilter(card, apartment))
      .filter(card => !cardId || card.card_id === cardId)
      .filter(card => !term || card.card_id.includes(term) || this.holderLabel(card).toLowerCase().includes(term))
      .sort((a, b) => gateCardHolderValue(a).localeCompare(gateCardHolderValue(b)) || a.card_id.localeCompare(b.card_id));
  });

  constructor(private supabase: SupabaseService) {}

  isAssigned(card: GateCard): boolean {
    return !!(card.apt_number || card.staff_role);
  }

  holderLabel(card: GateCard): string {
    return gateCardHolderLabel(card);
  }

  async ngOnInit() {
    await Promise.all([this.loadApartments(), this.loadCards()]);
  }

  async loadApartments() {
    const apartments = await this.supabase.getApartments();
    this.apartments.set([...apartments].sort((a, b) => a.apt_number.localeCompare(b.apt_number)));
  }

  async loadCards() {
    this.loading.set(true);
    try {
      this.cards.set(await this.supabase.getGateCards());
    } finally {
      this.loading.set(false);
    }
  }

  setApartmentFilter(apartment: string) {
    this.selectedApartmentFilter.set(apartment);
    this.selectedCardFilter.set('');
  }

  setManualCardId(cardId: string) {
    this.manualCardId.set(cardId);
    this.form.card_id = cardId;
  }

  openAddCardModal() {
    this.addCardMode.set('new');
    this.selectedExistingCardId.set('');
    this.form.apt_number = '';
    this.showAddCardModal.set(true);
  }

  closeAddCardModal() {
    this.showAddCardModal.set(false);
  }

  setAddCardMode(mode: 'new' | 'existing') {
    this.addCardMode.set(mode);
    this.selectedExistingCardId.set('');
    this.form.apt_number = '';
    this.manualCardId.set('');
  }

  async assignCard() {
    const cardId = this.addCardMode() === 'existing' ? this.selectedExistingCardId() : this.manualCardId().trim();
    this.message.set('');

    const holder = parseGateCardHolder(this.form.apt_number);
    const normalizedCardId = normalizeGateCardId(cardId);
    if (!holder || !normalizedCardId) {
      this.messageType.set('error');
      this.message.set('Select an apartment or staff holder and enter an RFID card number containing up to 10 digits. Missing leading zeros will be added automatically.');
      return;
    }

    this.saving.set(true);
    try {
      const card = this.addCardMode() === 'existing'
        ? await this.supabase.updateGateCardAssignment(normalizedCardId, holder.apt_number, holder.staff_role)
        : await this.supabase.addGateCard(holder.apt_number, normalizedCardId, holder.staff_role);
      this.replaceCard(card);
      this.form.card_id = '';
      this.manualCardId.set('');
      this.selectedExistingCardId.set('');
      this.closeAddCardModal();
      this.messageType.set('success');
      this.message.set(`Card ${normalizedCardId} assigned to ${gateCardHolderLabel(holder)}.`);
    } catch (error) {
      this.messageType.set('error');
      const databaseError = error as { code?: string; message?: string };
      this.message.set(databaseError.code === '23505'
        ? (this.cards().some(card => card.card_id === normalizedCardId && card.is_blocked)
          ? `Card ID ${normalizedCardId} is blocked. Unblock it first.`
          : `Card ID ${normalizedCardId} is already assigned.`)
        : (databaseError.message || 'Could not assign the card.'));
    } finally {
      this.saving.set(false);
    }
  }

  openAssignmentModal(card: GateCard) {
    this.assignmentCard.set(card);
    this.assignmentApartment.set(gateCardHolderValue(card));
    this.showAssignmentModal.set(true);
  }

  closeAssignmentModal() {
    this.showAssignmentModal.set(false);
    this.assignmentCard.set(null);
  }

  openBlockCardModal(card: GateCard, blocked: boolean) {
    this.blockCardData.set({ card, blocked });
    this.showBlockCardModal.set(true);
  }

  closeBlockCardModal() {
    this.showBlockCardModal.set(false);
    this.blockCardData.set(null);
  }

  async saveAssignment() {
    const card = this.assignmentCard();
    const holder = parseGateCardHolder(this.assignmentApartment());
    if (!card || !holder) {
      this.messageType.set('error');
      this.message.set('Select an apartment or staff holder before saving the assignment.');
      return;
    }

    this.saving.set(true);
    this.message.set('');
    try {
      const updatedCard = await this.supabase.updateGateCardAssignment(card.card_id, holder.apt_number, holder.staff_role);
      this.replaceCard(updatedCard);
      this.closeAssignmentModal();
      this.messageType.set('success');
      this.message.set(`Card ${updatedCard.card_id} assigned to ${gateCardHolderLabel(updatedCard)}.`);
    } catch (error) {
      this.messageType.set('error');
      this.message.set((error as { message?: string }).message || 'Could not assign the card.');
    } finally {
      this.saving.set(false);
    }
  }

  async unassignCard(card: GateCard) {
    this.saving.set(true);
    this.message.set('');
    try {
      const updatedCard = await this.supabase.updateGateCardAssignment(card.card_id, null);
      this.replaceCard(updatedCard);
      this.messageType.set('success');
      this.message.set(`Card ${updatedCard.card_id} is now unassigned.`);
    } catch (error) {
      this.messageType.set('error');
      this.message.set((error as { message?: string }).message || 'Could not unassign the card.');
    } finally {
      this.saving.set(false);
    }
  }

  async setBlocked(card: GateCard, blocked: boolean) {
    this.openBlockCardModal(card, blocked);
  }

  async confirmBlockCard() {
    const data = this.blockCardData();
    if (!data) return;

    const { card, blocked } = data;
    const holder = gateCardHolderLabel(card);

    this.saving.set(true);
    this.message.set('');
    try {
      const updatedCard = await this.supabase.setGateCardBlocked(card.card_id, blocked);
      this.replaceCard(updatedCard);
      this.closeBlockCardModal();
      this.messageType.set('success');
      this.message.set(blocked
        ? `Card ${updatedCard.card_id} is blocked${holder ? ` and was unassigned from ${holder}` : ''}.`
        : `Card ${updatedCard.card_id} is unblocked and now unassigned.`);
    } catch (error) {
      this.messageType.set('error');
      this.message.set((error as { message?: string }).message || `Could not ${blocked ? 'block' : 'unblock'} the card.`);
    } finally {
      this.saving.set(false);
    }
  }

  private replaceCard(updatedCard: GateCard) {
    this.cards.update(cards => {
      const existingIndex = cards.findIndex(card => card.card_id === updatedCard.card_id);
      if (existingIndex < 0) return [...cards, updatedCard];
      return cards.map((card, index) => index === existingIndex ? updatedCard : card);
    });
  }

  onCsvSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    this.selectedCsvFile = input.files?.[0] ?? null;
    this.message.set('');
  }

  async importCsv() {
    if (!this.selectedCsvFile) return;
    this.importing.set(true);
    this.message.set('');

    try {
      const csv = await this.selectedCsvFile.text();
      const apartmentNumbers = new Set(this.apartments().map(apt => apt.apt_number));
      const blockedCardIds = new Set(this.cards().filter(card => card.is_blocked).map(card => card.card_id));
      const parsed = parseGateCardsCsv(csv, apartmentNumbers, blockedCardIds);
      if (parsed.errors.length) {
        this.messageType.set('error');
        this.message.set(parsed.errors.join(' '));
        return;
      }
      if (!parsed.cards.length) {
        this.messageType.set('error');
        this.message.set(parsed.warnings.length
          ? `No cards were imported. ${parsed.warnings.join(' ')}`
          : 'The CSV does not contain any card rows.');
        return;
      }

      const importedCards = await this.supabase.upsertGateCards(parsed.cards);
      const importedByCardId = new Map(importedCards.map(card => [card.card_id, card]));
      this.cards.update(existing => {
        const remaining = existing.filter(card => !importedByCardId.has(card.card_id));
        return [...remaining, ...importedCards];
      });
      this.selectedCsvFile = null;
      this.messageType.set('success');
      this.message.set(`Imported ${importedCards.length} card${importedCards.length === 1 ? '' : 's'}.${parsed.warnings.length ? ` ${parsed.warnings.join(' ')}` : ''}`);
    } catch (error) {
      this.messageType.set('error');
      this.message.set((error as { message?: string }).message || 'Could not import the CSV file.');
    } finally {
      this.importing.set(false);
    }
  }

  exportCsv() {
    const blob = new Blob([gateCardsToCsv(this.cards())], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gate-cards-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    this.messageType.set('success');
    this.message.set(`Exported ${this.cards().length} card${this.cards().length === 1 ? '' : 's'}.`);
  }

  async removeCard(card: GateCard) {
    if (!card.id || !confirm(`Remove Card ID ${card.card_id} from ${this.isAssigned(card) ? gateCardHolderLabel(card) : 'unassigned cards'}?`)) return;
    this.removingId.set(card.id);
    try {
      await this.supabase.deleteGateCard(card.id);
      await this.loadCards();
    } catch (error) {
      this.messageType.set('error');
      this.message.set((error as { message?: string }).message || 'Could not remove the card.');
    } finally {
      this.removingId.set(null);
    }
  }

  formatDate(value: string): string {
    return new Date(value).toLocaleString();
  }
}
