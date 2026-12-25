import { Component, OnDestroy, OnInit, computed, effect, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { NotificationSection, NotificationService } from '../../services/notification.service';
import { SupabaseService } from '../../services/supabase.service';
import { ResidentInfoApproval } from '../../models/building';
import { VisitorInvitation, GateAccessRequest, generatePin } from '../../models/visitor-access';
import { gateName } from '../../models/gates';
import { gateBaseUrl } from './gate-control/gate-utils';
import { invitationMessage, whatsappUrl } from './gate-control/invitation-message';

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

    @if (approvedInvitation(); as inv) {
      <div class="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" (click)="closeApproved()">
        <div class="bg-white rounded-xl shadow-xl w-full max-w-sm p-6 space-y-4" role="dialog" aria-modal="true" aria-label="Invitation approved" (click)="$event.stopPropagation()">
          <h2 class="text-lg font-bold text-slate-800">✓ Visitor invitation approved</h2>
          <p class="text-sm text-slate-600">{{ inv.visitor_name }} · Apartment {{ inv.apartment_number }}</p>
          <p class="text-center font-mono text-3xl font-bold tracking-widest text-slate-800">{{ inv.pin_code }}</p>
          <div class="flex flex-wrap gap-2 justify-end">
            <button type="button" (click)="copyOtp()" class="px-3 py-2 text-sm rounded-lg bg-slate-100 hover:bg-slate-200">{{ copied() ? 'Copied ✓' : 'Copy OTP' }}</button>
            <a [href]="approvedWhatsappUrl()" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg bg-green-600 text-white hover:bg-green-500">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path [attr.d]="whatsappIcon"/></svg>
              Share on WhatsApp
            </a>
            <button type="button" (click)="closeApproved()" class="px-3 py-2 text-sm rounded-lg bg-slate-800 text-white hover:bg-slate-700">Close</button>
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
  approvedInvitation = signal<VisitorInvitation | null>(null);
  approvedPhone = signal('');
  copied = signal(false);
  readonly whatsappIcon = 'M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.8h-.01a9.9 9.9 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.9 9.9 0 0 1-1.51-5.26c0-5.45 4.44-9.89 9.9-9.89 2.64 0 5.12 1.03 6.99 2.9a9.8 9.8 0 0 1 2.89 7c0 5.45-4.44 9.89-9.89 9.89M20.52 3.45A11.8 11.8 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.9c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.9 11.9 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.9 0-3.18-1.24-6.17-3.42-8.45';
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
      const pin = generatePin();
      const approved = await this.supabase.approveVisitorInvitation({ id: inv.id }, pin);
      this.approvedInvitation.set({ ...inv, ...approved, pin_code: approved?.pin_code ?? pin });
      this.copied.set(false);
      await this.loadVisitors();
      this.supabase.getApartmentPhones()
        .then(rows => {
          const row = rows.find(r => Number(r.apt_number) === Number(inv.apartment_number));
          this.approvedPhone.set(row?.resident_phone || row?.owner_phone || '');
        })
        .catch(() => {});
    });
  }

  approvedMessage(): string {
    const inv = this.approvedInvitation();
    return inv ? invitationMessage(inv, gateBaseUrl()) : '';
  }

  approvedWhatsappUrl(): string {
    return whatsappUrl(this.approvedMessage(), this.approvedPhone());
  }

  async copyOtp() {
    const pin = this.approvedInvitation()?.pin_code;
    if (!pin) return;
    await navigator.clipboard.writeText(pin);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  closeApproved() {
    this.approvedInvitation.set(null);
    this.approvedPhone.set('');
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
