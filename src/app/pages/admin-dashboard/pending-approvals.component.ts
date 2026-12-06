import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SupabaseService } from '../../services/supabase.service';
import { TranslationService } from '../../services/translation.service';
import { NotificationService } from '../../services/notification.service';
import { ResidentInfoApproval } from '../../models/building';
import { VisitorInvitation } from '../../models/visitor-access';

@Component({
  selector: 'app-pending-approvals',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, DatePipe],
  template: `
    <div class="min-h-screen bg-slate-100 p-6">
      <div class="max-w-6xl mx-auto">
        <!-- Header -->
        <header class="mb-6">
          <div class="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 class="text-3xl font-bold text-slate-800">Pending Approvals</h1>
              <p class="text-slate-500 text-sm">Review and approve pending resident info requests and visitor invitations</p>
            </div>
            <nav class="flex gap-2">
              <a routerLink="/" class="px-4 py-2 rounded-lg bg-white border border-slate-300 text-sm hover:bg-slate-50 flex items-center gap-2">
                🏠 View Public Page
              </a>
              <a routerLink="/admin/residents" class="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm hover:bg-slate-700">← Dashboard</a>
            </nav>
          </div>
        </header>

        <!-- Tabs -->
        <div class="mb-6 border-b border-slate-300">
          <div class="flex gap-4">
            <button
              (click)="selectedTab.set('residents')"
              [class.border-b-2]="selectedTab() === 'residents'"
              [class.border-indigo-600]="selectedTab() === 'residents'"
              [class.text-indigo-600]="selectedTab() === 'residents'"
              [class.text-slate-600]="selectedTab() !== 'residents'"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              Resident Info Requests <span class="ml-2 px-2 py-1 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">{{ infoApprovals().length }}</span>
            </button>
            <button
              (click)="selectedTab.set('visitors')"
              [class.border-b-2]="selectedTab() === 'visitors'"
              [class.border-indigo-600]="selectedTab() === 'visitors'"
              [class.text-indigo-600]="selectedTab() === 'visitors'"
              [class.text-slate-600]="selectedTab() !== 'visitors'"
              class="px-4 py-3 font-semibold text-sm hover:text-indigo-600 transition"
            >
              Visitor Invitations <span class="ml-2 px-2 py-1 rounded-full bg-amber-100 text-amber-700 text-xs font-bold">{{ visitorInvitations().length }}</span>
            </button>
          </div>
        </div>

        <!-- Resident Info Approvals Tab -->
        <div *ngIf="selectedTab() === 'residents'" class="space-y-4">
          @if (infoApprovals().length === 0) {
            <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-8 text-center">
              <p class="text-slate-500">No pending resident info requests</p>
            </div>
          } @else {
            @for (approval of infoApprovals(); track approval.id) {
              <div class="bg-white rounded-xl shadow-sm border border-amber-200 p-6">
                <div class="flex flex-wrap items-start justify-between gap-4 mb-4">
                  <div>
                    <h3 class="text-lg font-bold text-slate-800">Apartment {{ approval.apt_number }}</h3>
                    <p class="text-sm text-slate-600">{{ approval.is_rented ? 'Resident' : 'Owner' }} info request</p>
                  </div>
                  <div class="flex gap-2">
                    <button
                      (click)="approveResidentInfo(approval)"
                      [disabled]="actionInProgress() === approval.id"
                      class="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-500 disabled:opacity-50 transition"
                    >
                      {{ actionInProgress() === approval.id ? '...' : '✓ Approve' }}
                    </button>
                    <button
                      (click)="rejectResidentInfo(approval)"
                      [disabled]="actionInProgress() === approval.id"
                      class="px-4 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-500 disabled:opacity-50 transition"
                    >
                      {{ actionInProgress() === approval.id ? '...' : '✗ Reject' }}
                    </button>
                  </div>
                </div>

                <div class="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-slate-50 rounded-lg mb-4">
                  <div>
                    <p class="text-xs text-slate-500 uppercase font-semibold">{{ approval.is_rented ? 'Resident' : 'Owner' }} Name</p>
                    <p class="text-slate-800 font-medium">{{ approval.is_rented ? approval.resident_name : approval.owner_name }}</p>
                  </div>
                  <div>
                    <p class="text-xs text-slate-500 uppercase font-semibold">Phone</p>
                    @if (approval.is_rented ? approval.resident_phone : approval.owner_phone) {
                      <a [href]="'tel:' + (approval.is_rented ? approval.resident_phone : approval.owner_phone)" class="text-indigo-600 hover:underline">
                        {{ approval.is_rented ? approval.resident_phone : approval.owner_phone }}
                      </a>
                    } @else {
                      <p class="text-slate-500">—</p>
                    }
                  </div>
                  @if (approval.is_rented) {
                    <div>
                      <p class="text-xs text-slate-500 uppercase font-semibold">Owner Name</p>
                      <p class="text-slate-800 font-medium">{{ approval.owner_name || '—' }}</p>
                    </div>
                    <div>
                      <p class="text-xs text-slate-500 uppercase font-semibold">Owner Phone</p>
                      @if (approval.owner_phone) {
                        <a [href]="'tel:' + approval.owner_phone" class="text-indigo-600 hover:underline">
                          {{ approval.owner_phone }}
                        </a>
                      } @else {
                        <p class="text-slate-500">—</p>
                      }
                    </div>
                  }
                </div>

                <div class="text-xs text-slate-500">
                  Submitted on {{ approval.created_at | date: 'short' }}
                </div>
              </div>
            }
          }
        </div>

        <!-- Visitor Invitations Tab -->
        <div *ngIf="selectedTab() === 'visitors'" class="space-y-4">
          @if (visitorInvitations().length === 0) {
            <div class="bg-white rounded-xl shadow-sm border border-slate-200 p-8 text-center">
              <p class="text-slate-500">No pending visitor invitations</p>
            </div>
          } @else {
            @for (invitation of visitorInvitations(); track invitation.id) {
              <div class="bg-white rounded-xl shadow-sm border border-amber-200 p-6">
                <div class="flex flex-wrap items-start justify-between gap-4 mb-4">
                  <div>
                    <h3 class="text-lg font-bold text-slate-800">{{ invitation.visitor_name }}</h3>
                    <p class="text-sm text-slate-600">Apartment {{ invitation.apartment_number }} • Gate Access</p>
                  </div>
                  <div class="flex gap-2">
                    <button
                      (click)="approveVisitorInvitation(invitation)"
                      [disabled]="actionInProgress() === invitation.id"
                      class="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-500 disabled:opacity-50 transition"
                    >
                      {{ actionInProgress() === invitation.id ? '...' : '✓ Approve' }}
                    </button>
                    <button
                      (click)="rejectVisitorInvitation(invitation)"
                      [disabled]="actionInProgress() === invitation.id"
                      class="px-4 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-500 disabled:opacity-50 transition"
                    >
                      {{ actionInProgress() === invitation.id ? '...' : '✗ Reject' }}
                    </button>
                  </div>
                </div>

                <div class="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 bg-slate-50 rounded-lg mb-4">
                  <div>
                    <p class="text-xs text-slate-500 uppercase font-semibold">Valid From</p>
                    <p class="text-slate-800 font-medium">{{ invitation.date_from | date: 'short' }}</p>
                  </div>
                  <div>
                    <p class="text-xs text-slate-500 uppercase font-semibold">Valid Until</p>
                    <p class="text-slate-800 font-medium">{{ invitation.date_to | date: 'short' }}</p>
                  </div>
                  <div>
                    <p class="text-xs text-slate-500 uppercase font-semibold">Max Entries</p>
                    <p class="text-slate-800 font-medium">{{ invitation.max_entries }}</p>
                  </div>
                  <div>
                    <p class="text-xs text-slate-500 uppercase font-semibold">Gate</p>
                    <p class="text-slate-800 font-medium">{{ invitation.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate' }}</p>
                  </div>
                </div>

                <div class="text-xs text-slate-500">
                  Submitted on {{ invitation.created_at | date: 'short' }}
                </div>
              </div>
            }
          }
        </div>
      </div>
    </div>
  `
})
export class PendingApprovalsComponent implements OnInit, OnDestroy {
  private supabase = inject(SupabaseService);
  private notifications = inject(NotificationService);
  private translationService = inject(TranslationService);

  selectedTab = signal<'residents' | 'visitors'>('residents');
  infoApprovals = signal<ResidentInfoApproval[]>([]);
  visitorInvitations = signal<VisitorInvitation[]>([]);
  actionInProgress = signal<string | null>(null);

  async ngOnInit() {
    // Request notification permission for approval alerts
    console.log('[PendingApprovals] Requesting notification permission...');
    const hasPermission = await this.notifications.requestNotificationPermission();
    console.log('[PendingApprovals] Notification permission:', hasPermission ? 'GRANTED' : 'DENIED');

    this.loadApprovals();
    this.loadVisitorInvitations();

    // Subscribe to real-time updates
    console.log('[PendingApprovals] Setting up approval request subscriptions...');
    this.notifications.subscribeToApprovalRequests((count) => {
      console.log('[PendingApprovals] New approval requests count:', count);
      this.loadApprovals();
    });
    
    this.notifications.subscribeToVisitorInvitations((count) => {
      console.log('[PendingApprovals] New visitor invitations count:', count);
      this.loadVisitorInvitations();
    });
  }

  ngOnDestroy() {
    this.notifications.unsubscribeFromApprovalRequests();
    this.notifications.unsubscribeFromVisitorInvitations();
  }

  private async loadApprovals() {
    try {
      this.infoApprovals.set(await this.supabase.getInfoApprovals());
    } catch (err) {
      console.error('Failed to load approvals:', err);
    }
  }

  private async loadVisitorInvitations() {
    try {
      const invitations = await this.supabase.getVisitorInvitations('pending');
      this.visitorInvitations.set(invitations);
    } catch (err) {
      console.error('Failed to load visitor invitations:', err);
    }
  }

  async approveResidentInfo(approval: ResidentInfoApproval) {
    if (!approval.id) return;
    this.actionInProgress.set(approval.id);
    try {
      await this.supabase.approveInfoRequest(approval);
      this.loadApprovals();
    } catch (err) {
      console.error('Failed to approve:', err);
    } finally {
      this.actionInProgress.set(null);
    }
  }

  async rejectResidentInfo(approval: ResidentInfoApproval) {
    if (!approval.id) return;
    this.actionInProgress.set(approval.id);
    try {
      await this.supabase.deleteInfoApproval(approval.id);
      this.loadApprovals();
    } catch (err) {
      console.error('Failed to reject:', err);
    } finally {
      this.actionInProgress.set(null);
    }
  }

  async approveVisitorInvitation(invitation: VisitorInvitation) {
    this.actionInProgress.set(invitation.id);
    try {
      // Generate a random PIN
      const pin = Math.random().toString().slice(2, 8);
      const result = await this.supabase.approveVisitorInvitation({ id: invitation.id } as any, pin);
      alert(`Visitor invitation approved!\nPIN: ${pin}\n\nShare this PIN with the resident.`);
      this.loadVisitorInvitations();
    } catch (err) {
      console.error('Failed to approve:', err);
      alert('Failed to approve visitor invitation');
    } finally {
      this.actionInProgress.set(null);
    }
  }

  async rejectVisitorInvitation(invitation: VisitorInvitation) {
    const reason = prompt('Decline reason (optional):');
    if (reason === null) return; // User cancelled

    this.actionInProgress.set(invitation.id);
    try {
      await this.supabase.declineVisitorInvitation(invitation.id, reason || '');
      this.loadVisitorInvitations();
    } catch (err) {
      console.error('Failed to reject:', err);
      alert('Failed to reject visitor invitation');
    } finally {
      this.actionInProgress.set(null);
    }
  }
}
