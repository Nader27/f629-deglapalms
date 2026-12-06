import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { signal, computed } from '@angular/core';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

import { TranslationService } from '../../services/translation.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { PinGeneratorService } from '../../services/pin-generator.service';

interface VisitorInvitation {
  id: string;
  apartment_number: number;
  visitor_name: string;
  gate_id: string;
  gate_name: string;
  date_from: string;
  date_to: string;
  max_entries: number;
  entries_used: number;
  pin_code?: string;
  status: 'pending' | 'approved' | 'declined' | 'revoked';
  created_at: string;
  approved_at?: string;
  declined_at?: string;
  decline_reason?: string;
}

interface GateAccessLog {
  id: string;
  pin_code: string;
  gate_id: string;
  gate_name: string;
  attempted_at: string;
  success: boolean;
  error_code?: string;
  error_message?: string;
}

type TabType = 'pending' | 'active' | 'history' | 'logs';

@Component({
  selector: 'app-admin-visitors',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <div class="min-h-screen bg-gray-50 p-6">
      <div class="max-w-7xl mx-auto">
        <!-- Header -->
        <div class="mb-8">
          <h1 class="text-3xl font-bold text-gray-900">Visitor Invitations</h1>
          <p class="text-gray-600 mt-2">Manage visitor access requests and track access logs</p>
        </div>

        <!-- Tabs -->
        <div class="mb-6 border-b border-gray-200">
          <div class="flex gap-4">
            <button
              *ngFor="let tab of tabs"
              (click)="selectedTab.set(tab)"
              [class.border-b-2]="selectedTab() === tab"
              [class.border-blue-600]="selectedTab() === tab"
              [class.text-blue-600]="selectedTab() === tab"
              [class.text-gray-600]="selectedTab() !== tab"
              class="px-4 py-2 font-medium transition"
            >
              {{ tabLabel(tab) }} <span *ngIf="tabCount(tab) > 0">({{ tabCount(tab) }})</span>
            </button>
          </div>
        </div>

        <!-- Pending Approvals Tab -->
        <div *ngIf="selectedTab() === 'pending'">
          <div *ngIf="pendingInvitations().length === 0" class="bg-white rounded-lg p-8 text-center">
            <p class="text-gray-600">No pending approval requests</p>
          </div>

          <div *ngFor="let inv of pendingInvitations()" class="bg-white rounded-lg shadow mb-4 p-6">
            <div class="flex items-start justify-between mb-4">
              <div>
                <h3 class="text-lg font-bold text-gray-900">{{ inv.visitor_name }}</h3>
                <p class="text-sm text-gray-600">Apartment {{ inv.apartment_number }} • {{ inv.gate_name }}</p>
              </div>
              <span class="px-3 py-1 bg-yellow-100 text-yellow-800 rounded-full text-sm font-medium">Pending</span>
            </div>

            <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 p-4 bg-gray-50 rounded">
              <div>
                <p class="text-xs text-gray-600">Valid From</p>
                <p class="font-semibold text-gray-900">{{ inv.date_from | date }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-600">Valid Until</p>
                <p class="font-semibold text-gray-900">{{ inv.date_to | date }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-600">Max Entries</p>
                <p class="font-semibold text-gray-900">{{ inv.max_entries }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-600">Request Date</p>
                <p class="font-semibold text-gray-900">{{ inv.created_at | date: 'short' }}</p>
              </div>
            </div>

            <div class="flex gap-3">
              <button
                (click)="approveInvitation(inv)"
                class="flex-1 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 transition font-medium"
              >
                Approve & Generate PIN
              </button>
              <button
                (click)="declineInvitation(inv)"
                class="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition font-medium"
              >
                Decline
              </button>
            </div>
          </div>
        </div>

        <!-- Active Invitations Tab -->
        <div *ngIf="selectedTab() === 'active'">
          <div *ngIf="activeInvitations().length === 0" class="bg-white rounded-lg p-8 text-center">
            <p class="text-gray-600">No active invitations</p>
          </div>

          <div *ngFor="let inv of activeInvitations()" class="bg-white rounded-lg shadow mb-4 p-6">
            <div class="flex items-start justify-between mb-4">
              <div>
                <h3 class="text-lg font-bold text-gray-900">{{ inv.visitor_name }}</h3>
                <p class="text-sm text-gray-600">Apartment {{ inv.apartment_number }} • {{ inv.gate_name }}</p>
              </div>
              <span class="px-3 py-1 bg-green-100 text-green-800 rounded-full text-sm font-medium">Approved</span>
            </div>

            <!-- PIN Display -->
            <div class="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
              <p class="text-xs text-gray-600 mb-2">PIN Code (Share with resident)</p>
              <div class="flex items-center gap-3">
                <code class="text-2xl font-bold text-blue-600 tracking-widest">{{ maskPin(inv.pin_code) }}</code>
                <button
                  (click)="copyPin(inv.pin_code)"
                  class="p-2 hover:bg-blue-100 rounded transition"
                  title="Copy PIN"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" class="w-5 h-5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.216 0-2.25 1.034-2.25 2.25v2.25m7.5 7.5H2.25M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z" />
                  </svg>
                </button>
              </div>
            </div>

            <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 p-4 bg-gray-50 rounded">
              <div>
                <p class="text-xs text-gray-600">Valid From</p>
                <p class="font-semibold text-gray-900">{{ inv.date_from | date }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-600">Valid Until</p>
                <p class="font-semibold text-gray-900">{{ inv.date_to | date }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-600">Usage</p>
                <p class="font-semibold text-gray-900">{{ inv.entries_used }} / {{ inv.max_entries }}</p>
              </div>
              <div>
                <p class="text-xs text-gray-600">Approved</p>
                <p class="font-semibold text-gray-900">{{ inv.approved_at | date: 'short' }}</p>
              </div>
            </div>

            <div class="flex gap-3">
              <button
                (click)="viewAccessLogs(inv.pin_code)"
                class="flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition font-medium"
              >
                View Access Logs
              </button>
              <button
                (click)="revokeInvitation(inv)"
                class="flex-1 px-4 py-2 bg-orange-600 text-white rounded-lg hover:bg-orange-700 transition font-medium"
              >
                Revoke
              </button>
            </div>
          </div>
        </div>

        <!-- History Tab -->
        <div *ngIf="selectedTab() === 'history'">
          <div *ngIf="historyInvitations().length === 0" class="bg-white rounded-lg p-8 text-center">
            <p class="text-gray-600">No history to display</p>
          </div>

          <div class="bg-white rounded-lg shadow overflow-x-auto">
            <table class="w-full">
              <thead class="bg-gray-100 border-b border-gray-200">
                <tr>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Visitor</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Apartment</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Gate</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Status</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Date</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200">
                <tr *ngFor="let inv of historyInvitations()" class="hover:bg-gray-50">
                  <td class="px-6 py-4 text-sm text-gray-900">{{ inv.visitor_name }}</td>
                  <td class="px-6 py-4 text-sm text-gray-600">{{ inv.apartment_number }}</td>
                  <td class="px-6 py-4 text-sm text-gray-600">{{ inv.gate_name }}</td>
                  <td class="px-6 py-4 text-sm">
                    <span *ngIf="inv.status === 'approved'" class="px-2 py-1 bg-green-100 text-green-800 rounded text-xs font-medium">Approved</span>
                    <span *ngIf="inv.status === 'declined'" class="px-2 py-1 bg-red-100 text-red-800 rounded text-xs font-medium">Declined</span>
                    <span *ngIf="inv.status === 'revoked'" class="px-2 py-1 bg-orange-100 text-orange-800 rounded text-xs font-medium">Revoked</span>
                  </td>
                  <td class="px-6 py-4 text-sm text-gray-600">{{ inv.created_at | date: 'short' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Access Logs Tab -->
        <div *ngIf="selectedTab() === 'logs'">
          <div *ngIf="accessLogs().length === 0" class="bg-white rounded-lg p-8 text-center">
            <p class="text-gray-600">No access logs to display</p>
          </div>

          <div class="bg-white rounded-lg shadow overflow-x-auto">
            <table class="w-full">
              <thead class="bg-gray-100 border-b border-gray-200">
                <tr>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Time</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Gate</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">PIN (Masked)</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Status</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-900">Error</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200">
                <tr *ngFor="let log of accessLogs()" class="hover:bg-gray-50">
                  <td class="px-6 py-4 text-sm text-gray-900">{{ log.attempted_at | date: 'short' }}</td>
                  <td class="px-6 py-4 text-sm text-gray-600">{{ log.gate_name }}</td>
                  <td class="px-6 py-4 text-sm font-mono text-gray-900">{{ maskPin(log.pin_code) }}</td>
                  <td class="px-6 py-4 text-sm">
                    <span *ngIf="log.success" class="px-2 py-1 bg-green-100 text-green-800 rounded text-xs font-medium">✓ Success</span>
                    <span *ngIf="!log.success" class="px-2 py-1 bg-red-100 text-red-800 rounded text-xs font-medium">✗ Failed</span>
                  </td>
                  <td class="px-6 py-4 text-sm text-gray-600">
                    <span *ngIf="log.error_code" class="font-mono text-xs">{{ log.error_code }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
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
export class AdminVisitorsComponent implements OnInit, OnDestroy {
  private translationService = inject(TranslationService);
  private pinGeneratorService = inject(PinGeneratorService);
  private destroy$ = new Subject<void>();

  // State
  invitations = signal<VisitorInvitation[]>([]);
  accessLogs = signal<GateAccessLog[]>([]);
  selectedTab = signal<TabType>('pending');
  tabs: TabType[] = ['pending', 'active', 'history', 'logs'];

  // Computed properties
  pendingInvitations = computed(() =>
    this.invitations().filter(inv => inv.status === 'pending')
  );

  activeInvitations = computed(() =>
    this.invitations().filter(inv => inv.status === 'approved')
  );

  historyInvitations = computed(() =>
    this.invitations().filter(inv => inv.status === 'declined' || inv.status === 'revoked')
  );

  ngOnInit() {
    this.loadInvitations();
    this.loadAccessLogs();
  }

  tabCount(tab: TabType): number {
    switch (tab) {
      case 'pending':
        return this.pendingInvitations().length;
      case 'active':
        return this.activeInvitations().length;
      case 'history':
        return this.historyInvitations().length;
      case 'logs':
        return this.accessLogs().length;
      default:
        return 0;
    }
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }

  private async loadInvitations() {
    try {
      // In a real app, fetch from /api/visitor-invitations
      // For now, use mock data
      const mockInvitations: VisitorInvitation[] = [
        {
          id: '1',
          apartment_number: 101,
          visitor_name: 'John Smith',
          gate_id: '613bc93a-4c52-43fe-84d1-86f90bccf2a9',
          gate_name: 'Front Gate',
          date_from: '2026-12-06',
          date_to: '2026-12-08',
          max_entries: 3,
          entries_used: 0,
          status: 'pending',
          created_at: new Date().toISOString()
        },
        {
          id: '2',
          apartment_number: 202,
          visitor_name: 'Jane Doe',
          gate_id: '613bc93a-4c52-43fe-84d1-86f90bccf2a9',
          gate_name: 'Front Gate',
          date_from: '2026-12-05',
          date_to: '2026-12-10',
          max_entries: 5,
          entries_used: 2,
          pin_code: '123456',
          status: 'approved',
          created_at: '2026-12-05T10:00:00Z',
          approved_at: '2026-12-05T10:30:00Z'
        }
      ];
      this.invitations.set(mockInvitations);
    } catch (err: any) {
      console.error('Failed to load invitations:', err);
    }
  }

  private async loadAccessLogs() {
    try {
      // In a real app, fetch from /api/gate-access-logs
      const mockLogs: GateAccessLog[] = [
        {
          id: '1',
          pin_code: '123456',
          gate_id: '613bc93a-4c52-43fe-84d1-86f90bccf2a9',
          gate_name: 'Front Gate',
          attempted_at: new Date(Date.now() - 3600000).toISOString(),
          success: true
        },
        {
          id: '2',
          pin_code: '654321',
          gate_id: '018d7e29-4402-4ded-86f5-b5ca2a5052cf',
          gate_name: 'Back Gate',
          attempted_at: new Date(Date.now() - 7200000).toISOString(),
          success: false,
          error_code: 'INVALID_PIN',
          error_message: 'PIN not found'
        }
      ];
      this.accessLogs.set(mockLogs);
    } catch (err: any) {
      console.error('Failed to load access logs:', err);
    }
  }

  tabLabel(tab: TabType): string {
    const labels: Record<TabType, string> = {
      pending: 'Pending Approvals',
      active: 'Active Invitations',
      history: 'History',
      logs: 'Access Logs'
    };
    return labels[tab];
  }

  approveInvitation(inv: VisitorInvitation) {
    // Generate PIN
    const pin = this.pinGeneratorService.generatePin();

    // Update invitation
    const updated = { ...inv, status: 'approved' as const, pin_code: pin, approved_at: new Date().toISOString() };
    const idx = this.invitations().findIndex(i => i.id === inv.id);
    if (idx >= 0) {
      const updated_invitations = [...this.invitations()];
      updated_invitations[idx] = updated;
      this.invitations.set(updated_invitations);
    }

    // Show PIN to admin
    alert(`PIN generated: ${pin}\n\nShare this with the resident via WhatsApp or other method.`);
  }

  declineInvitation(inv: VisitorInvitation) {
    const reason = prompt('Decline reason (optional):');
    const updated = { ...inv, status: 'declined' as const, declined_at: new Date().toISOString(), decline_reason: reason || undefined };
    const idx = this.invitations().findIndex(i => i.id === inv.id);
    if (idx >= 0) {
      const updated_invitations = [...this.invitations()];
      updated_invitations[idx] = updated;
      this.invitations.set(updated_invitations);
    }
  }

  revokeInvitation(inv: VisitorInvitation) {
    if (confirm('Are you sure you want to revoke this invitation?')) {
      const updated = { ...inv, status: 'revoked' as const };
      const idx = this.invitations().findIndex(i => i.id === inv.id);
      if (idx >= 0) {
        const updated_invitations = [...this.invitations()];
        updated_invitations[idx] = updated;
        this.invitations.set(updated_invitations);
      }
    }
  }

  maskPin(pin?: string): string {
    if (!pin) return '••••••';
    return this.pinGeneratorService.maskPin(pin as string);
  }

  copyPin(pin?: string) {
    if (pin) {
      navigator.clipboard.writeText(pin).then(() => {
        alert('PIN copied to clipboard');
      });
    }
  }

  viewAccessLogs(pin?: string) {
    if (!pin) return;
    this.selectedTab.set('logs');
    // In a real app, filter logs by PIN
  }
}
