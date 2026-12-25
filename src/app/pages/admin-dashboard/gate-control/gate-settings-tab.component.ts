import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { SupabaseService, GateWebhookStatus } from '../../../services/supabase.service';
import { GATES } from '../../../models/gates';
import { gateQrUrl, matchesPinFilter } from './gate-utils';

@Component({
  selector: 'app-gate-settings-tab',
  standalone: true,
  imports: [DatePipe],
  template: `
    <div class="max-w-3xl space-y-6">
      <div>
        <h3 class="text-lg font-semibold text-slate-800">Gate Settings</h3>
        <p class="text-sm text-slate-600">Overview of gate configuration stored in the database.</p>
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        @for (s of settingsStats(); track s.label) {
          <div class="rounded-lg border border-slate-200 bg-white p-3">
            <div class="text-2xl font-bold text-slate-800">{{ s.value }}</div>
            <div class="text-xs text-slate-500">{{ s.label }}</div>
          </div>
        }
      </div>

      <div class="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <h4 class="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-50">Gates</h4>
        <ul class="divide-y divide-slate-100">
          @for (g of gates; track g.id) {
            <li class="px-4 py-3 text-sm">
              <div class="font-semibold text-slate-800">{{ g.name }} <span class="text-slate-500 font-normal" dir="rtl">{{ g.nameAr }}</span></div>
              <div class="text-xs text-slate-500 break-all">{{ qrUrl(g.id) }}</div>
              <div class="text-xs mt-1 break-all">
                <span class="font-semibold text-slate-600">Webhook:</span>
                @if (webhookFor(g.id); as w) {
                  @if (w.configured) {
                    <span class="text-emerald-700">Configured</span>
                    <span class="text-slate-500 font-mono">{{ w.url }}</span>
                    <span class="text-slate-400">· secret {{ w.secret_configured ? 'set' : 'not set' }}</span>
                  } @else {
                    <span class="text-red-600">Not configured</span>
                    <span class="text-slate-400">(add "{{ w.name.toLowerCase() }}" to GATE_DEVICE_CONFIG)</span>
                  }
                } @else {
                  <span class="text-slate-400">{{ webhookError() ? 'Unavailable' : 'Loading…' }}</span>
                }
              </div>
              <div class="text-xs text-slate-400">Created {{ createdAt | date:'mediumDate' }}</div>
            </li>
          }
        </ul>
      </div>

      <label class="block max-w-md">
        <span class="text-sm font-semibold text-slate-700">Access request timeout (minutes)</span>
        <input type="number" min="1" max="1440" step="1" [value]="timeoutMinutes()" (input)="timeoutMinutes.set(+$any($event.target).value)"
          class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
        <span class="text-xs text-slate-500">How long a visitor's request stays open for approval (1–1440).</span>
      </label>
      <label class="block max-w-md">
        <span class="text-sm font-semibold text-slate-700">WhatsApp support number or link</span>
        <input type="text" [value]="supportWhatsapp()" (input)="supportWhatsapp.set($any($event.target).value)" placeholder="201001234567 or https://wa.me/..."
          class="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2" />
        <span class="text-xs text-slate-500">Used by the "WhatsApp Support" button on the gate page. Use the international number without + or spaces, or a full link.</span>
      </label>
      <button type="button" (click)="saveTimeout()" [disabled]="!timeoutValid() || savingSettings()"
        class="px-4 py-2 rounded-lg bg-indigo-600 text-white font-semibold hover:bg-indigo-700 disabled:opacity-50">
        {{ savingSettings() ? 'Saving…' : 'Save' }}
      </button>
      @if (settingsMessage()) {
        <p class="text-sm text-slate-600">{{ settingsMessage() }}</p>
      }
    </div>
  `,
})
export class GateSettingsTabComponent implements OnInit {
  private supabaseService = inject(SupabaseService);

  readonly gates = GATES;
  readonly createdAt = new Date().toISOString();
  readonly qrUrl = gateQrUrl;

  timeoutMinutes = signal(30);
  supportWhatsapp = signal('');
  webhooks = signal<GateWebhookStatus[]>([]);
  webhookError = signal(false);
  savingSettings = signal(false);
  settingsMessage = signal('');
  timeoutValid = computed(() => Number.isInteger(this.timeoutMinutes()) && this.timeoutMinutes() >= 1 && this.timeoutMinutes() <= 1440);

  cardCounts = signal({ total: 0, blocked: 0, staff: 0 });
  activePins = signal(0);
  settingsStats = computed(() => [
    { label: 'Gates', value: this.gates.length },
    { label: 'Gate cards', value: this.cardCounts().total },
    { label: 'Blocked / staff cards', value: `${this.cardCounts().blocked} / ${this.cardCounts().staff}` },
    { label: 'Active PINs', value: this.activePins() },
  ]);

  webhookFor(gateId: string) {
    return this.webhooks().find(w => w.gate_id === gateId) ?? null;
  }

  ngOnInit() {
    this.supabaseService.getGateAccessTimeout().then(m => this.timeoutMinutes.set(m));
    this.supabaseService.getGateSupportWhatsapp().then(v => this.supportWhatsapp.set(v));
    this.supabaseService.getGateWebhookStatus().then(s => this.webhooks.set(s)).catch(() => this.webhookError.set(true));
    this.supabaseService.getGateCards().then(c => this.cardCounts.set({
      total: c.length,
      blocked: c.filter(x => x.is_blocked).length,
      staff: c.filter(x => !!x.staff_role).length,
    })).catch(err => console.error('Failed to load gate card stats:', err));
    this.supabaseService.getVisitorInvitations()
      .then(list => this.activePins.set(list.filter(inv => matchesPinFilter(inv, 'active')).length))
      .catch(err => console.error('Failed to load visitor invitations:', err));
  }

  async saveTimeout() {
    this.savingSettings.set(true);
    this.settingsMessage.set('');
    try {
      this.timeoutMinutes.set(await this.supabaseService.setGateAccessTimeout(this.timeoutMinutes()));
      this.supportWhatsapp.set(await this.supabaseService.setGateSupportWhatsapp(this.supportWhatsapp()));
      this.settingsMessage.set('Saved.');
    } catch (err: unknown) {
      console.error('Failed to save gate settings:', err);
      this.settingsMessage.set('Save failed. Has migration 002 been run?');
    } finally {
      this.savingSettings.set(false);
    }
  }
}
