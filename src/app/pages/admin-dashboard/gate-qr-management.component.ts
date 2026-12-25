import { Component, signal } from '@angular/core';
import { ManageGateCardsComponent } from './manage-gate-cards.component';
import { GateQrTabComponent } from './gate-control/gate-qr-tab.component';
import { GatePinsTabComponent } from './gate-control/gate-pins-tab.component';
import { GateAuditTabComponent } from './gate-control/gate-audit-tab.component';
import { GateSettingsTabComponent } from './gate-control/gate-settings-tab.component';

type GateTab = 'qr' | 'pins' | 'audit' | 'cards' | 'settings';

@Component({
  selector: 'app-gate-qr-management',
  standalone: true,
  imports: [ManageGateCardsComponent, GateQrTabComponent, GatePinsTabComponent, GateAuditTabComponent, GateSettingsTabComponent],
  template: `
    <div class="bg-slate-100 p-6">
      <div class="max-w-6xl mx-auto">
        <header class="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h1 class="text-2xl font-bold text-slate-800">Gate Control</h1>
            <p class="text-slate-500 text-sm">PIN Management, Audit Log, QR Codes for the Front and Back Gates</p>
          </div>
        </header>

        <div class="mb-6">
          <div class="flex flex-wrap gap-x-1 border-b border-slate-200 bg-white rounded-t-lg">
            @for (tab of tabs; track tab.id) {
              <button
                (click)="activeTab.set(tab.id)"
                [class.border-b-2]="activeTab() === tab.id"
                [class.border-indigo-600]="activeTab() === tab.id"
                [class.text-indigo-600]="activeTab() === tab.id"
                [class.text-slate-600]="activeTab() !== tab.id"
                class="px-3 sm:px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition whitespace-nowrap"
              >
                {{ tab.label }}
              </button>
            }
          </div>
        </div>

        <div class="bg-white rounded-b-lg shadow-sm border border-slate-200 p-6">
          @switch (activeTab()) {
            @case ('qr') { <app-gate-qr-tab /> }
            @case ('pins') { <app-gate-pins-tab /> }
            @case ('audit') { <app-gate-audit-tab /> }
            @case ('cards') { <app-manage-gate-cards /> }
            @case ('settings') { <app-gate-settings-tab /> }
          }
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
export class GateQrManagementComponent {
  readonly tabs: { id: GateTab; label: string }[] = [
    { id: 'qr', label: 'QR Code' },
    { id: 'pins', label: 'PIN Management' },
    { id: 'audit', label: 'Audit Log' },
    { id: 'cards', label: 'Gate Cards' },
    { id: 'settings', label: 'Gate Settings' },
  ];
  activeTab = signal<GateTab>('qr');
}
