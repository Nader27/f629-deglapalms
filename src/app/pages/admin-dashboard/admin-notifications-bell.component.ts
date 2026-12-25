import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NotificationSection, NotificationService } from '../../services/notification.service';
import { SupabaseService } from '../../services/supabase.service';
import { ResidentInfoApproval } from '../../models/building';
import { VisitorInvitation, GateAccessRequest } from '../../models/visitor-access';
import { gateName } from '../../models/gates';

type Section = NotificationSection;


@Component({
  selector: 'app-admin-notifications-bell',
  standalone: true,
  imports: [DatePipe],
  template: `
    <button type="button" (click)="open.set(true)" title="Notifications"
      class="relative px-3 sm:px-5 w-full rounded-xl bg-red-600 text-white font-semibold hover:bg-red-700 transition flex items-center justify-center gap-2 shadow-sm"
      style="font-size: clamp(0.8rem, 0.4vw + 0.7rem, 1rem)">
      <span class="text-[1.15em] leading-none">🔔</span> <span class="hidden sm:inline whitespace-nowrap">Notifications</span>
      @if (total() > 0) {
        <span class="absolute -top-2 -right-2 min-w-6 h-6 px-1.5 rounded-full bg-amber-400 text-slate-900 text-xs font-bold flex items-center justify-center ring-2 ring-white">{{ total() }}</span>
      }
    </button>

    @if (open()) {
      <div class="fixed inset-0 z-50 bg-black/50 flex items-start justify-center p-4 overflow-y-auto" (click)="open.set(false)">
        <div class="bg-white rounded-xl shadow-xl w-full max-w-3xl my-8" role="dialog" aria-modal="true" aria-label="Notifications" (click)="$event.stopPropagation()">
          <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200">
            <h2 class="text-xl font-bold text-slate-800">🔔 Notifications</h2>
            <button type="button" (click)="open.set(false)" class="text-slate-500 hover:text-slate-800 text-2xl leading-none" aria-label="Close">×</button>
          </div>

          <div class="p-6 space-y-8 max-h-[75vh] overflow-y-auto">
            @if (canAskPermission()) {
              <button type="button" (click)="enableNotifications()" class="w-full px-4 py-2 rounded-lg bg-indigo-50 text-indigo-700 text-sm font-semibold hover:bg-indigo-100">
                Enable device notifications
              </button>
            }
            <section id="notif-section-access" class="space-y-3">
              <h3 class="text-sm font-bold uppercase tracking-wide text-slate-600">Request Access <span class="ml-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs">{{ count('access') }}</span></h3>
              @for (req of visibleAccess(); track req.id) {
                <div class="border border-amber-200 rounded-lg p-4 flex flex-wrap justify-between gap-3">
                  <div>
                    <h3 class="font-bold text-slate-800">{{ gateName(req.gate_id) }} – access request</h3>
                    <p class="text-sm text-slate-600">Someone at the gate is asking to be let in.</p>
                    <p class="text-xs text-slate-500 mt-1">{{ req.created_at | date: 'short' }} · expires in {{ timeLeft(req) }}</p>
                  </div>
                  <div class="flex gap-2 self-start">
                    <button type="button" [disabled]="busy() === req.id" (click)="decideAccess(req, 'approved')" class="px-3 py-2 rounded-lg bg-green-600 text-white text-sm hover:bg-green-700 disabled:opacity-50">Approve</button>
                    <button type="button" [disabled]="busy() === req.id" (click)="decideAccess(req, 'declined')" class="px-3 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-700 disabled:opacity-50">Decline</button>
                  </div>
                </div>
              } @empty {
                <p class="text-center text-slate-500 py-4 bg-slate-50 rounded-lg">No pending access requests</p>
              }
            </section>

            <section id="notif-section-visitors" class="space-y-3">
              <h3 class="text-sm font-bold uppercase tracking-wide text-slate-600">Visitor Invitations <span class="ml-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs">{{ count('visitors') }}</span></h3>
              @for (inv of visibleVisitors(); track inv.id) {
                <div class="border border-amber-200 rounded-lg p-4">
                  <div class="flex flex-wrap justify-between gap-3 mb-3">
                    <div>
                      <h3 class="font-bold text-slate-800">{{ inv.visitor_name }}</h3>
                      <p class="text-sm text-slate-600">Apartment {{ inv.apartment_number }} • {{ gateName(inv.gate_id) }}</p>
                    </div>
                    <div class="flex gap-2">
                      <button type="button" (click)="approveVisitor(inv)" [disabled]="busy() === inv.id" class="px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-500 disabled:opacity-50">✓ Approve</button>
                      <button type="button" (click)="rejectVisitor(inv)" [disabled]="busy() === inv.id" class="px-3 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-500 disabled:opacity-50">✗ Reject</button>
                    </div>
                  </div>
                  <p class="text-sm text-slate-700">{{ inv.date_from | date: 'short' }} → {{ inv.date_to | date: 'short' }} • Max entries {{ inv.max_entries }}</p>
                  <p class="text-xs text-slate-500 mt-1">Submitted {{ inv.created_at | date: 'short' }}</p>
                </div>
              } @empty {
                <p class="text-center text-slate-500 py-4 bg-slate-50 rounded-lg">No pending visitor invitations</p>
              }
            </section>

            <section id="notif-section-residents" class="space-y-3">
              <h3 class="text-sm font-bold uppercase tracking-wide text-slate-600">Resident Info Change Requests <span class="ml-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs">{{ count('residents') }}</span></h3>
              @for (a of visibleInfo(); track a.id) {
                <div class="border border-amber-200 rounded-lg p-4">
                  <div class="flex flex-wrap justify-between gap-3 mb-3">
                    <div>
                      <h3 class="font-bold text-slate-800">Apartment {{ a.apt_number }}</h3>
                      <p class="text-sm text-slate-600">{{ a.is_rented ? 'Resident' : 'Owner' }} info change request</p>
                    </div>
                    <div class="flex gap-2">
                      <button type="button" (click)="approveInfo(a)" [disabled]="busy() === a.id" class="px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm hover:bg-emerald-500 disabled:opacity-50">✓ Approve</button>
                      <button type="button" (click)="rejectInfo(a)" [disabled]="busy() === a.id" class="px-3 py-2 rounded-lg bg-red-600 text-white text-sm hover:bg-red-500 disabled:opacity-50">✗ Reject</button>
                    </div>
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 rounded-lg text-sm">
                    <div><p class="text-xs text-slate-500 uppercase font-semibold">{{ a.is_rented ? 'Resident' : 'Owner' }}</p><p class="text-slate-800">{{ (a.is_rented ? a.resident_name : a.owner_name) || '—' }}</p></div>
                    <div><p class="text-xs text-slate-500 uppercase font-semibold">Phone</p><p class="text-slate-800">{{ (a.is_rented ? a.resident_phone : a.owner_phone) || '—' }}</p></div>
                    @if (a.is_rented) {
                      <div><p class="text-xs text-slate-500 uppercase font-semibold">Owner</p><p class="text-slate-800">{{ a.owner_name || '—' }}</p></div>
                      <div><p class="text-xs text-slate-500 uppercase font-semibold">Owner Phone</p><p class="text-slate-800">{{ a.owner_phone || '—' }}</p></div>
                    }
                  </div>
                  <p class="text-xs text-slate-500 mt-2">Submitted {{ a.created_at | date: 'short' }}</p>
                </div>
              } @empty {
                <p class="text-center text-slate-500 py-4 bg-slate-50 rounded-lg">No pending resident info requests</p>
              }
            </section>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`:host { display: flex; }`],
})
export class AdminNotificationsBellComponent implements OnInit, OnDestroy {
  private supabase = inject(SupabaseService);
  private notifications = inject(NotificationService);

  open = signal(false);
  busy = signal<string | null>(null);
  infoApprovals = signal<ResidentInfoApproval[]>([]);
  visitorInvitations = signal<VisitorInvitation[]>([]);
  // Real pending requests from the database plus console-injected test items (dev mode only).
  accessRequests = signal<GateAccessRequest[]>([]);
  private now = signal(Date.now());
  private tick: ReturnType<typeof setInterval> | null = null;
  visibleAccess = computed(() => this.accessRequests().filter(r => new Date(r.expires_at).getTime() > this.now()));
  // Console-injected test items (dev mode only) are kept apart so reloads from the database don't drop them.
  visibleInfo = computed(() => this.infoApprovals());
  visibleVisitors = computed(() => this.visitorInvitations());
  total = computed(() => this.visibleAccess().length + this.visibleVisitors().length + this.visibleInfo().length);

  constructor() {
    effect(() => {
      const request = this.notifications.openSection();
      if (!request) return;
      this.open.set(true);
      setTimeout(() => document.getElementById('notif-section-' + request.section)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    });
  }

  ngOnInit() {
    this.loadInfo();
    this.loadVisitors();
    this.loadAccess();
    this.tick = setInterval(() => this.now.set(Date.now()), 1000);
    this.notifications.subscribeToGateAccessRequests(() => this.loadAccess());
    this.notifications.subscribeToApprovalRequests(() => this.loadInfo());
    this.notifications.subscribeToVisitorInvitations(() => this.loadVisitors());
  }

  ngOnDestroy() {
    this.notifications.unsubscribeFromApprovalRequests();
    this.notifications.unsubscribeFromVisitorInvitations();
    this.notifications.unsubscribeFromGateAccessRequests();
    if (this.tick) clearInterval(this.tick);
  }

  count(id: Section): number {
    return id === 'access' ? this.visibleAccess().length : id === 'visitors' ? this.visibleVisitors().length : this.visibleInfo().length;
  }

  timeLeft(req: GateAccessRequest): string {
    const seconds = Math.max(0, Math.ceil((new Date(req.expires_at).getTime() - this.now()) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }

  permissionState = signal(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  canAskPermission = computed(() => this.permissionState() === 'default');

  // Must run from a tap: mobile browsers ignore permission prompts that are not user-initiated.
  async enableNotifications() {
    await this.notifications.requestNotificationPermission();
    this.permissionState.set(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  }

  private async loadAccess() {
    try {
      this.accessRequests.set(await this.supabase.getPendingGateAccessRequests());
    } catch (err) {
      console.error('Failed to load gate access requests:', err);
    }
  }

  async decideAccess(req: GateAccessRequest, status: 'approved' | 'declined') {
    await this.run(req.id, async () => {
      await this.supabase.decideGateAccessRequest(req.id, status);
      await this.loadAccess();
    });
  }

  readonly gateName = gateName;

  private async loadInfo() {
    try {
      this.infoApprovals.set(await this.supabase.getInfoApprovals());
    } catch (err) {
      console.error('Failed to load approvals:', err);
    }
  }

  private async loadVisitors() {
    try {
      this.visitorInvitations.set(await this.supabase.getVisitorInvitations('pending'));
    } catch (err) {
      console.error('Failed to load visitor invitations:', err);
    }
  }

  async approveInfo(a: ResidentInfoApproval) {
    if (!a.id) return;
    await this.run(a.id, async () => {
      await this.supabase.approveInfoRequest(a);
      await this.loadInfo();
    });
  }

  async rejectInfo(a: ResidentInfoApproval) {
    if (!a.id) return;
    await this.run(a.id, async () => {
      await this.supabase.deleteInfoApproval(a.id!);
      await this.loadInfo();
    });
  }

  async approveVisitor(inv: VisitorInvitation) {
    await this.run(inv.id, async () => {
      const pin = Math.random().toString().slice(2, 8);
      await this.supabase.approveVisitorInvitation({ id: inv.id }, pin);
      alert(`Visitor invitation approved!\nPIN: ${pin}\n\nShare this PIN with the resident.`);
      await this.loadVisitors();
    });
  }

  async rejectVisitor(inv: VisitorInvitation) {
    const reason = prompt('Decline reason (optional):');
    if (reason === null) return;
    await this.run(inv.id, async () => {
      await this.supabase.declineVisitorInvitation(inv.id, reason || '');
      await this.loadVisitors();
    });
  }

  private async run(id: string, action: () => Promise<void>) {
    this.busy.set(id);
    try {
      await action();
    } catch (err) {
      console.error('Notification action failed:', err);
      alert('Action failed');
    } finally {
      this.busy.set(null);
    }
  }
}
