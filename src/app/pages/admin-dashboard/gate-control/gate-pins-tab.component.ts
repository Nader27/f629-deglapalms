import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { SupabaseService } from '../../../services/supabase.service';
import { VisitorInvitation } from '../../../models/visitor-access';
import { generateBuildingLayout } from '../../../models/building';
import { GATES, gateName } from '../../../models/gates';
import { PinFilter, gateBaseUrl, matchesPinFilter, pinState } from './gate-utils';
import { invitationMessage, whatsappUrl } from './invitation-message';

type DurationUnit = 'minutes' | 'hours' | 'days';
const DURATION_MS: Record<DurationUnit, number> = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 };

@Component({
  selector: 'app-gate-pins-tab',
  standalone: true,
  imports: [DatePipe],
  template: `
    <div class="max-w-full">
      <div class="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 class="text-lg font-semibold text-slate-800 mb-2">PIN Codes for All Gates</h3>
          <p class="text-sm text-slate-600">View and manage all visitor PIN codes that grant temporary access to any gate.</p>
        </div>
      </div>

      @if (pinNotice()) {
        <p class="mb-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm px-3 py-2">{{ pinNotice() }}</p>
      }

      @if (shareInvitation(); as inv) {
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" (click)="shareInvitation.set(null)">
          <div class="bg-white rounded-xl shadow-xl w-full max-w-md p-5" (click)="$event.stopPropagation()">
            <h3 class="text-lg font-semibold text-slate-800">Share invitation</h3>
            <p class="text-sm text-slate-600 mt-1">{{ inv.visitor_name }} · Apt {{ inv.apartment_number }}</p>
            <p class="my-4 text-center font-mono text-3xl font-bold tracking-widest text-slate-800">{{ inv.pin_code }}</p>
            <pre class="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 max-h-48 overflow-auto whitespace-pre-wrap">{{ message(inv) }}</pre>
            <div class="flex flex-wrap justify-end gap-2 mt-4">
              <button type="button" (click)="copyInvitation(inv)" class="px-3 py-2 text-sm rounded-lg bg-slate-100 hover:bg-slate-200">{{ copied() ? 'Copied ✓' : 'Copy invitation' }}</button>
              <a [href]="whatsappShareUrl(inv)" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-green-600 text-white hover:bg-green-500">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="whatsappIcon"/></svg>
                Share on WhatsApp
              </a>
              <button type="button" (click)="shareInvitation.set(null)" class="px-3 py-2 text-sm rounded-lg border border-slate-300 hover:bg-slate-50">Close</button>
            </div>
          </div>
        </div>
      }

      @if (showPinForm()) {
        <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" (click)="closePinForm()">
        <div class="bg-white rounded-xl shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5" (click)="$event.stopPropagation()">
        <h3 class="text-lg font-semibold text-slate-800 mb-4">{{ editingPinId() ? 'Edit PIN' : 'Create PIN' }}</h3>
        <form (submit)="$event.preventDefault(); savePin()" class="grid gap-4 sm:grid-cols-2">
          <label class="block">
            <span class="text-xs font-semibold text-slate-700">Apartment *</span>
            <select [value]="pinForm().apartment" (change)="patchPinForm({ apartment: $any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2">
              <option value="">-- Select --</option>
              @for (a of apartmentNumbers; track a) { <option [value]="a">{{ a }}</option> }
            </select>
          </label>
          <label class="block">
            <span class="text-xs font-semibold text-slate-700">Gate *</span>
            <select [value]="pinForm().gateId" (change)="patchPinForm({ gateId: $any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2">
              @for (g of gates; track g.id) { <option [value]="g.id" [selected]="g.id === pinForm().gateId">{{ g.name }}</option> }
            </select>
          </label>
          <label class="block sm:col-span-2">
            <span class="text-xs font-semibold text-slate-700">Visitor name *</span>
            <input [value]="pinForm().visitor" (input)="patchPinForm({ visitor: $any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
          </label>
          <div>
            <span class="text-xs font-semibold text-slate-700">Valid from *</span>
            <div class="mt-1 flex gap-2">
              <input type="datetime-local" [value]="pinForm().from" [attr.min]="editingPinId() ? null : nowLocal()" (change)="setPinFrom($any($event.target).value)" class="flex-1 min-w-0 border border-slate-300 rounded-lg px-3 py-2" />
              <button type="button" (click)="setPinFrom('')" class="shrink-0 rounded-lg border border-indigo-300 text-indigo-600 text-xs px-3 hover:bg-indigo-50">Use current time</button>
            </div>
          </div>
          <div>
            <span class="text-xs font-semibold text-slate-700">Valid for *</span>
            <div class="mt-1 flex gap-2">
              <input type="number" min="1" [value]="pinForm().duration" (input)="patchPinForm({ duration: +$any($event.target).value })" class="w-1/2 border border-slate-300 rounded-lg px-3 py-2" />
              <select [value]="pinForm().unit" (change)="patchPinForm({ unit: $any($event.target).value })" class="w-1/2 border border-slate-300 rounded-lg px-3 py-2">
                <option value="minutes">Minutes</option>
                <option value="hours">Hours</option>
                <option value="days" [selected]="pinForm().unit === 'days'">Days</option>
              </select>
            </div>
          </div>
          <div>
            <span class="text-xs font-semibold text-slate-700">Valid until</span>
            <div class="mt-1 border border-slate-200 bg-slate-50 rounded-lg px-3 py-2 text-sm text-slate-700 min-h-[2.5rem]">{{ pinValidUntil() ? (pinValidUntil() | date: 'medium') : '—' }}</div>
          </div>
          <label class="block">
            <span class="text-xs font-semibold text-slate-700">Maximum entries</span>
            <input type="number" min="1" [value]="pinForm().maxEntries" (input)="patchPinForm({ maxEntries: +$any($event.target).value })" class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
          </label>
          <div class="sm:col-span-2 flex items-center justify-end gap-3">
            @if (pinFormMessage()) { <span class="mr-auto text-sm text-red-600">{{ pinFormMessage() }}</span> }
            <button type="button" (click)="closePinForm()" class="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50">Cancel</button>
            <button type="submit" [disabled]="!pinFormValid() || pinSaving()" class="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50">
              {{ pinSaving() ? 'Saving…' : (editingPinId() ? 'Save changes' : 'Create PIN') }}
            </button>
          </div>
        </form>
        </div>
        </div>
      }

      <div class="mb-4 flex flex-wrap items-center gap-2">
        @for (f of pinFilters; track f.id) {
          <button type="button" (click)="pinFilter.set(f.id)"
            [class]="pinFilter() === f.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'"
            class="px-3 py-1.5 rounded-full text-xs font-semibold transition">
            {{ f.label }} ({{ pinCount(f.id) }})
          </button>
        }
        <button type="button" (click)="openPinForm()"
          class="px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition">
          + Create PIN
        </button>
        <input type="search" [value]="pinSearch()" (input)="pinSearch.set($any($event.target).value)"
          placeholder="Search PIN, visitor or apartment"
          class="ml-auto w-full sm:w-64 border border-slate-300 rounded-lg px-3 py-1.5 text-sm" />
      </div>

      <!-- PIN List - Mobile Card View, Desktop Table -->
      @if (filteredPins().length === 0) {
        <div class="px-4 py-8 text-center text-slate-500 text-sm bg-slate-50 rounded-lg border border-slate-200">
          No PIN codes match
        </div>
      } @else {
        <!-- Desktop: Table View -->
        <div class="hidden md:block border border-slate-200 rounded-lg overflow-auto max-h-96">
          <table class="w-full text-sm">
            <thead class="bg-slate-50 border-b border-slate-200 sticky top-0">
              <tr>
                <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">PIN Code</th>
                <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Visitor Name</th>
                <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Apartment</th>
                <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Gate</th>
                <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Valid From</th>
                <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Valid Until</th>
                <th class="text-left px-4 py-3 text-xs text-slate-600 font-semibold">Uses</th>
                <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Status</th>
                <th class="text-right px-4 py-3 text-xs text-slate-600 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (invitation of filteredPins(); track invitation.id) {
                <tr class="border-b border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-3 font-mono font-semibold text-slate-800">{{ invitation.pin_code || '—' }}</td>
                  <td class="px-4 py-3 text-slate-700">{{ invitation.visitor_name }}</td>
                  <td class="px-4 py-3 text-slate-700">{{ invitation.apartment_number }}</td>
                  <td class="px-4 py-3 text-slate-700">{{ gateName(invitation.gate_id) }}</td>
                  <td class="px-4 py-3 text-slate-700">{{ invitation.date_from | date: 'short' }}</td>
                  <td class="px-4 py-3 text-slate-700">{{ invitation.date_to | date: 'short' }}</td>
                  <td class="px-4 py-3 text-slate-700">{{ invitation.entries_used }} / {{ invitation.max_entries }}</td>
                  <td class="px-4 py-3 text-right">
                    <span [class]="pinState(invitation).css" class="px-2 py-1 rounded text-xs font-medium">{{ pinState(invitation).label }}</span>
                  </td>
                  <td class="px-4 py-3 text-right whitespace-nowrap">
                    @if (invitation.status === 'pending') {
                      <button type="button" (click)="approvePin(invitation)" class="px-2 py-1 text-xs rounded bg-emerald-100 text-emerald-700 hover:bg-emerald-200">Approve</button>
                      <button type="button" (click)="declinePin(invitation)" class="ml-1 px-2 py-1 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Decline</button>
                    }
                    @if (invitation.status === 'approved') {
                      <button type="button" (click)="openPinForm(invitation)" class="ml-1 px-2 py-1 text-xs rounded bg-indigo-100 text-indigo-700 hover:bg-indigo-200">Edit</button>
                      @if (pinState(invitation).key === 'active') {
                        <button type="button" (click)="revokePin(invitation)" class="ml-1 px-2 py-1 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Revoke</button>
                        <button type="button" (click)="shareInvitation.set(invitation)" class="ml-1 inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-green-600 text-white hover:bg-green-500">
                          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="whatsappIcon"/></svg>
                          Share invitation
                        </button>
                      }
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <!-- Mobile: Card View -->
        <div class="md:hidden space-y-3">
          @for (invitation of filteredPins(); track invitation.id) {
            <div class="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
              <div class="flex justify-between items-start">
                <div>
                  <p class="text-xs text-slate-500 uppercase font-semibold">PIN Code</p>
                  <p class="font-mono font-semibold text-slate-800">{{ invitation.pin_code || '—' }}</p>
                </div>
                <span [class]="pinState(invitation).css" class="px-2 py-1 rounded text-xs font-medium">{{ pinState(invitation).label }}</span>
              </div>
              <div class="grid grid-cols-2 gap-2 text-sm">
                <div>
                  <p class="text-xs text-slate-500">Visitor</p>
                  <p class="text-slate-700">{{ invitation.visitor_name }}</p>
                </div>
                <div>
                  <p class="text-xs text-slate-500">Apartment</p>
                  <p class="text-slate-700">{{ invitation.apartment_number }}</p>
                </div>
                <div>
                  <p class="text-xs text-slate-500">Gate</p>
                  <p class="text-slate-700">{{ gateName(invitation.gate_id) }}</p>
                </div>
                <div>
                  <p class="text-xs text-slate-500">Uses</p>
                  <p class="text-slate-700">{{ invitation.entries_used }} / {{ invitation.max_entries }}</p>
                </div>
                <div>
                  <p class="text-xs text-slate-500">Valid From</p>
                  <p class="text-slate-700">{{ invitation.date_from | date: 'short' }}</p>
                </div>
                <div>
                  <p class="text-xs text-slate-500">Valid Until</p>
                  <p class="text-slate-700">{{ invitation.date_to | date: 'short' }}</p>
                </div>
              </div>
              @if (invitation.status === 'approved' || invitation.status === 'pending') {
                <div class="flex flex-wrap gap-2 pt-1">
                  @if (invitation.status === 'pending') {
                    <button type="button" (click)="approvePin(invitation)" class="px-3 py-1.5 text-xs rounded bg-emerald-100 text-emerald-700 hover:bg-emerald-200">Approve</button>
                    <button type="button" (click)="declinePin(invitation)" class="px-3 py-1.5 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Decline</button>
                  }
                  @if (invitation.status === 'approved') {
                    <button type="button" (click)="openPinForm(invitation)" class="px-3 py-1.5 text-xs rounded bg-indigo-100 text-indigo-700 hover:bg-indigo-200">Edit</button>
                    @if (pinState(invitation).key === 'active') {
                      <button type="button" (click)="revokePin(invitation)" class="px-3 py-1.5 text-xs rounded bg-red-100 text-red-700 hover:bg-red-200">Revoke</button>
                      <button type="button" (click)="shareInvitation.set(invitation)" class="inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded bg-green-600 text-white hover:bg-green-500">
                        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="whatsappIcon"/></svg>
                        Share invitation
                      </button>
                    }
                  }
                </div>
              }
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class GatePinsTabComponent implements OnInit {
  private supabaseService = inject(SupabaseService);

  readonly gates = GATES;
  readonly gateName = gateName;
  readonly pinState = pinState;
  readonly whatsappIcon = 'M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.8h-.01a9.9 9.9 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.9 9.9 0 0 1-1.51-5.26c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.12 1.03 6.99 2.9a9.8 9.8 0 0 1 2.89 7c0 5.45-4.44 9.89-9.89 9.89M20.52 3.45A11.8 11.8 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.9 11.9 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.9 0-3.18-1.24-6.17-3.42-8.45';

  visitorInvitations = signal<VisitorInvitation[]>([]);
  private apartmentPhones = signal<Map<number, string>>(new Map());

  pinFilters: { id: PinFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Active' },
    { id: 'pending', label: 'Pending' },
    { id: 'inactive', label: 'Expired / Revoked' },
  ];
  pinFilter = signal<PinFilter>('active');
  pinSearch = signal('');
  filteredPins = computed(() => {
    const filter = this.pinFilter();
    const q = this.pinSearch().trim().toLowerCase();
    return this.visitorInvitations().filter(inv =>
      matchesPinFilter(inv, filter) &&
      (!q || `${inv.pin_code ?? ''} ${inv.visitor_name} ${inv.apartment_number}`.toLowerCase().includes(q)));
  });

  showPinForm = signal(false);
  editingPin = signal<VisitorInvitation | null>(null);
  editingPinId = computed(() => this.editingPin()?.id ?? null);
  pinNotice = signal('');
  pinSaving = signal(false);
  pinFormMessage = signal('');
  apartmentNumbers = generateBuildingLayout().map(a => a.apt_number).sort();
  pinForm = signal(this.emptyPinForm());
  pinValidFrom = computed(() => {
    const d = new Date(this.pinForm().from);
    return isNaN(d.getTime()) ? null : d;
  });
  pinValidUntil = computed(() => {
    const from = this.pinValidFrom();
    const n = this.pinForm().duration;
    return from && n > 0 ? new Date(from.getTime() + n * DURATION_MS[this.pinForm().unit]) : null;
  });
  pinFormValid = computed(() => {
    const f = this.pinForm();
    return !!f.apartment && !!f.gateId && !!f.visitor.trim() && !!this.pinValidUntil() && Number.isInteger(f.maxEntries)
      && f.maxEntries >= Math.max(1, this.editingPin()?.entries_used ?? 0);
  });

  shareInvitation = signal<VisitorInvitation | null>(null);
  copied = signal(false);

  ngOnInit() {
    this.loadVisitorInvitations();
    this.supabaseService.getApartmentPhones()
      .then(rows => this.apartmentPhones.set(new Map(rows.map(r => [Number(r.apt_number), r.resident_phone || r.owner_phone || '']))))
      .catch(() => {});
  }

  private emptyPinForm() {
    return {
      apartment: '',
      gateId: GATES[0].id,
      visitor: '',
      from: this.nowLocal(),
      duration: 1,
      unit: 'days' as DurationUnit,
      maxEntries: 1,
    };
  }

  nowLocal(): string {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  patchPinForm(patch: Partial<ReturnType<GatePinsTabComponent['emptyPinForm']>>) {
    this.pinForm.update(f => ({ ...f, ...patch }));
  }

  /** Past or empty values snap back to the current time (new PINs only). */
  setPinFrom(value: string) {
    const now = this.nowLocal();
    const keep = !!value && (this.editingPin() !== null || value >= now);
    this.patchPinForm({ from: keep ? value : now });
  }

  openPinForm(inv?: VisitorInvitation) {
    this.pinFormMessage.set('');
    this.pinNotice.set('');
    this.editingPin.set(inv ?? null);
    if (inv) {
      const from = new Date(inv.date_from);
      const ms = Math.max(60_000, new Date(inv.date_to).getTime() - from.getTime());
      const unit: DurationUnit = ms % DURATION_MS.days === 0 ? 'days' : ms % DURATION_MS.hours === 0 ? 'hours' : 'minutes';
      const pad = (n: number) => String(n).padStart(2, '0');
      this.pinForm.set({
        apartment: String(inv.apartment_number).padStart(3, '0'),
        gateId: inv.gate_id,
        visitor: inv.visitor_name,
        from: `${from.getFullYear()}-${pad(from.getMonth() + 1)}-${pad(from.getDate())}T${pad(from.getHours())}:${pad(from.getMinutes())}`,
        duration: Math.round(ms / DURATION_MS[unit]),
        unit,
        maxEntries: inv.max_entries,
      });
    } else {
      this.pinForm.set(this.emptyPinForm());
    }
    this.showPinForm.set(true);
  }

  closePinForm() {
    this.showPinForm.set(false);
  }

  async savePin() {
    if (!this.pinFormValid()) return;
    const editing = this.editingPin();
    // A form left open may now hold a start time in the past
    if (!editing) this.setPinFrom(this.pinForm().from);
    const f = this.pinForm();
    const payload = {
      apartment_number: parseInt(f.apartment, 10),
      visitor_name: f.visitor.trim(),
      gate_id: f.gateId,
      date_from: this.pinValidFrom()!.toISOString(),
      date_to: this.pinValidUntil()!.toISOString(),
      max_entries: f.maxEntries,
    };
    this.pinSaving.set(true);
    this.pinFormMessage.set('');
    try {
      if (editing) {
        await this.supabaseService.updateVisitorInvitation(editing.id, payload);
        this.pinNotice.set(`PIN ${editing.pin_code} updated.`);
      } else {
        const inv = await this.supabaseService.createApprovedVisitorPin(payload);
        this.pinFilter.set('active');
        this.pinNotice.set(`PIN created: ${inv.pin_code}`);
      }
      this.showPinForm.set(false);
      await this.loadVisitorInvitations();
    } catch (err: unknown) {
      console.error('Failed to save PIN:', err);
      this.pinFormMessage.set('Failed to save PIN.');
    } finally {
      this.pinSaving.set(false);
    }
  }

  pinCount(filter: PinFilter): number {
    return this.visitorInvitations().filter(inv => matchesPinFilter(inv, filter)).length;
  }

  async approvePin(inv: VisitorInvitation) {
    try {
      // PINs are unique; retry on the rare collision
      for (let attempt = 0; attempt < 5; attempt++) {
        const pin = String(Math.floor(Math.random() * 1_000_000)).padStart(6, '0');
        try {
          await this.supabaseService.approveVisitorInvitation({ id: inv.id }, pin);
          this.pinNotice.set(`Approved ${inv.visitor_name}. PIN: ${pin}`);
          this.shareInvitation.set({ ...inv, status: 'approved', pin_code: pin });
          break;
        } catch (err: unknown) {
          const code = (err as { code?: string } | null)?.code;
          if (code !== '23505' || attempt === 4) throw err;
        }
      }
      await this.loadVisitorInvitations();
    } catch (err: unknown) {
      console.error('Failed to approve PIN request:', err);
    }
  }

  async declinePin(inv: VisitorInvitation) {
    if (!confirm(`Decline the request from ${inv.visitor_name}?`)) return;
    try {
      await this.supabaseService.declineVisitorInvitation(inv.id, 'Declined by admin');
      await this.loadVisitorInvitations();
    } catch (err: unknown) {
      console.error('Failed to decline PIN request:', err);
    }
  }

  async revokePin(inv: VisitorInvitation) {
    if (!confirm(`Revoke PIN ${inv.pin_code} for ${inv.visitor_name}? It will stop working immediately.`)) return;
    try {
      await this.supabaseService.declineVisitorInvitation(inv.id, 'Revoked by admin');
      await this.loadVisitorInvitations();
    } catch (err: unknown) {
      console.error('Failed to revoke PIN:', err);
    }
  }

  private async loadVisitorInvitations() {
    try {
      this.visitorInvitations.set(await this.supabaseService.getVisitorInvitations());
    } catch (err: unknown) {
      console.error('Failed to load visitor invitations:', err);
    }
  }

  message(inv: VisitorInvitation): string {
    return invitationMessage(inv, gateBaseUrl());
  }

  copyInvitation(inv: VisitorInvitation) {
    navigator.clipboard.writeText(this.message(inv));
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  whatsappShareUrl(inv: VisitorInvitation): string {
    return whatsappUrl(this.message(inv), this.apartmentPhones().get(inv.apartment_number) ?? '');
  }
}
