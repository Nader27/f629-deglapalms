import { Component, OnInit, OnDestroy, inject, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SupabaseService } from '../../services/supabase.service';
import { TranslationService } from '../../services/translation.service';
import { TranslatePipe } from '../../pipes/translate.pipe';
import { Subject } from 'rxjs';
import { takeUntil } from 'rxjs/operators';

interface AdminNotification {
  id: string;
  type: 'approval_request' | 'access_granted' | 'access_denied' | 'invitation_declined';
  title: string;
  message: string;
  apartment_number?: number;
  visitor_name?: string;
  gate_name?: string;
  pin_code?: string;
  status: 'unread' | 'read' | 'archived';
  created_at: string;
  metadata?: Record<string, any>;
}

interface AccessLog {
  id: string;
  gate_name: string;
  visitor_name?: string;
  pin_code?: string;
  status: 'success' | 'failed';
  reason?: string;
  timestamp: string;
}

@Component({
  selector: 'app-admin-notifications',
  standalone: true,
  imports: [CommonModule, TranslatePipe],
  template: `
    <div class="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-6">
      <div class="max-w-6xl mx-auto">
        <!-- Header -->
        <div class="flex justify-between items-center mb-8">
          <div>
            <h1 class="text-4xl font-bold text-gray-900">{{ 'admin.notifications' | translate }}</h1>
            <p class="text-gray-600 mt-2">Real-time approval requests and access logs</p>
          </div>
          <div class="text-right">
            <div class="text-3xl font-bold text-blue-600">{{ unreadCount() }}</div>
            <p class="text-sm text-gray-600">{{ 'admin.notifications_new' | translate: { count: unreadCount() } }}</p>
          </div>
        </div>

        <!-- Tabs -->
        <div class="mb-6 flex gap-2 border-b border-gray-200">
          <button 
            *ngFor="let tab of tabs()"
            (click)="selectedTab.set(tab)"
            class="px-6 py-3 font-semibold transition"
            [class.border-b-2]="selectedTab() === tab"
            [class.border-blue-600]="selectedTab() === tab"
            [class.text-blue-600]="selectedTab() === tab"
            [class.text-gray-600]="selectedTab() !== tab"
          >
            {{ 'tab.' + tab | translate }}
            <span *ngIf="tab === 'pending'" class="ml-2 bg-red-500 text-white text-xs rounded-full px-2 py-0.5">
              {{ unreadCount() }}
            </span>
          </button>
        </div>

        <!-- Pending Approvals Tab -->
        <div *ngIf="selectedTab() === 'pending'" class="space-y-4">
          <div *ngIf="pendingNotifications().length === 0" class="text-center py-12 text-gray-500 bg-white rounded-lg">
            {{ 'admin.no_pending' | translate }}
          </div>

          <div 
            *ngFor="let notif of pendingNotifications()"
            class="bg-white rounded-lg shadow-lg p-6 border-l-4 border-yellow-500"
          >
            <!-- Header -->
            <div class="flex justify-between items-start mb-4">
              <div>
                <h3 class="text-xl font-bold text-gray-800">{{ notif.title }}</h3>
                <p class="text-sm text-gray-600 mt-1">{{ formatDate(notif.created_at) }}</p>
              </div>
              <span class="px-3 py-1 bg-yellow-100 text-yellow-800 rounded-full text-xs font-semibold">
                {{ 'status.pending' | translate }}
              </span>
            </div>

            <!-- Message -->
            <p class="text-gray-700 mb-4">{{ notif.message }}</p>

            <!-- Details -->
            <div class="grid grid-cols-2 gap-4 mb-6 p-4 bg-gray-50 rounded-lg">
              <div *ngIf="notif.apartment_number">
                <p class="text-xs text-gray-600 font-semibold">{{ 'resident.visitors.apartment' | translate }}</p>
                <p class="text-lg font-bold text-gray-800">{{ notif.apartment_number }}</p>
              </div>
              <div *ngIf="notif.visitor_name">
                <p class="text-xs text-gray-600 font-semibold">{{ 'visitor.visitor_name' | translate }}</p>
                <p class="text-lg font-bold text-gray-800">{{ notif.visitor_name }}</p>
              </div>
              <div *ngIf="notif.gate_name">
                <p class="text-xs text-gray-600 font-semibold">{{ 'visitor.gate' | translate }}</p>
                <p class="text-lg font-bold text-gray-800">{{ notif.gate_name }}</p>
              </div>
            </div>

            <!-- Actions -->
            <div class="flex gap-3">
              <button 
                (click)="approveRequest(notif.id)"
                class="flex-1 bg-green-600 text-white px-4 py-3 rounded-lg font-semibold hover:bg-green-700 transition"
              >
                {{ 'visitor.approve' | translate }}
              </button>
              <button 
                (click)="declineRequest(notif.id)"
                class="flex-1 bg-red-600 text-white px-4 py-3 rounded-lg font-semibold hover:bg-red-700 transition"
              >
                {{ 'visitor.decline' | translate }}
              </button>
              <button 
                (click)="markAsRead(notif.id)"
                class="px-4 py-3 border-2 border-gray-300 text-gray-700 rounded-lg font-semibold hover:border-gray-400 transition"
              >
                {{ 'admin.mark_read' | translate }}
              </button>
            </div>
          </div>
        </div>

        <!-- Recent Activity Tab -->
        <div *ngIf="selectedTab() === 'activity'" class="space-y-4">
          <div *ngIf="activityNotifications().length === 0" class="text-center py-12 text-gray-500 bg-white rounded-lg">
            {{ 'admin.no_activity' | translate }}
          </div>

          <div 
            *ngFor="let notif of activityNotifications()"
            class="bg-white rounded-lg shadow-lg p-6 border-l-4"
            [class.border-green-500]="notif.type === 'access_granted'"
            [class.border-red-500]="notif.type === 'access_denied'"
            [class.border-blue-500]="notif.type !== 'access_granted' && notif.type !== 'access_denied'"
          >
            <!-- Header -->
            <div class="flex justify-between items-start mb-4">
              <div>
                <h3 class="text-xl font-bold text-gray-800">{{ notif.title }}</h3>
                <p class="text-sm text-gray-600 mt-1">{{ formatDate(notif.created_at) }}</p>
              </div>
              <span 
                class="px-3 py-1 rounded-full text-xs font-semibold"
                [class.bg-green-100]="notif.type === 'access_granted'"
                [class.text-green-800]="notif.type === 'access_granted'"
                [class.bg-red-100]="notif.type === 'access_denied'"
                [class.text-red-800]="notif.type === 'access_denied'"
                [class.bg-blue-100]="notif.type !== 'access_granted' && notif.type !== 'access_denied'"
                [class.text-blue-800]="notif.type !== 'access_granted' && notif.type !== 'access_denied'"
              >
                {{ ('status.' + (notif.type === 'access_granted' ? 'approved' : 'declined')) | translate }}
              </span>
            </div>

            <!-- Message -->
            <p class="text-gray-700 mb-4">{{ notif.message }}</p>

            <!-- Details -->
            <div class="grid grid-cols-2 gap-4 p-4 bg-gray-50 rounded-lg">
              <div *ngIf="notif.gate_name">
                <p class="text-xs text-gray-600 font-semibold">{{ 'visitor.gate' | translate }}</p>
                <p class="text-lg font-bold text-gray-800">{{ notif.gate_name }}</p>
              </div>
              <div *ngIf="notif.pin_code">
                <p class="text-xs text-gray-600 font-semibold">{{ 'visitor.pin' | translate }}</p>
                <p class="text-lg font-bold text-gray-800 font-mono">{{ maskPin(notif.pin_code) }}</p>
              </div>
            </div>

            <!-- Archive Button -->
            <div class="mt-4">
              <button 
                (click)="archiveNotification(notif.id)"
                class="text-sm text-gray-600 hover:text-gray-800 font-semibold"
              >
                {{ 'admin.archive' | translate }}
              </button>
            </div>
          </div>
        </div>

        <!-- Access Logs Tab -->
        <div *ngIf="selectedTab() === 'logs'" class="bg-white rounded-lg shadow-lg overflow-hidden">
          <div *ngIf="accessLogs().length === 0" class="text-center py-12 text-gray-500">
            {{ 'admin.no_logs' | translate }}
          </div>

          <div *ngIf="accessLogs().length > 0" class="overflow-x-auto">
            <table class="w-full">
              <thead class="bg-gray-100 border-b border-gray-200">
                <tr>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-700">{{ 'visitor.time' | translate }}</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-700">{{ 'visitor.gate' | translate }}</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-700">{{ 'visitor.pin' | translate }}</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-700">{{ 'visitor.success' | translate }}</th>
                  <th class="px-6 py-3 text-left text-sm font-semibold text-gray-700">{{ 'visitor.reason' | translate }}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-200">
                <tr *ngFor="let log of accessLogs()" class="hover:bg-gray-50">
                  <td class="px-6 py-4 text-sm text-gray-900">{{ formatDateTime(log.timestamp) }}</td>
                  <td class="px-6 py-4 text-sm font-semibold text-gray-900">{{ log.gate_name }}</td>
                  <td class="px-6 py-4 text-sm font-mono text-gray-900">{{ maskPin(log.pin_code) }}</td>
                  <td class="px-6 py-4 text-sm">
                    <span 
                      class="px-3 py-1 rounded-full text-xs font-semibold"
                      [class.bg-green-100]="log.status === 'success'"
                      [class.text-green-800]="log.status === 'success'"
                      [class.bg-red-100]="log.status === 'failed'"
                      [class.text-red-800]="log.status === 'failed'"
                    >
                      {{ ('status.' + log.status) | translate }}
                    </span>
                  </td>
                  <td class="px-6 py-4 text-sm text-gray-600">{{ log.reason || '-' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Archived Tab -->
        <div *ngIf="selectedTab() === 'archived'" class="space-y-4">
          <div *ngIf="archivedNotifications().length === 0" class="text-center py-12 text-gray-500 bg-white rounded-lg">
            {{ 'admin.no_archived' | translate }}
          </div>

          <div 
            *ngFor="let notif of archivedNotifications()"
            class="bg-gray-50 rounded-lg shadow p-6 opacity-75 hover:opacity-100 transition"
          >
            <!-- Header -->
            <div class="flex justify-between items-start mb-4">
              <div>
                <h3 class="text-lg font-bold text-gray-700">{{ notif.title }}</h3>
                <p class="text-sm text-gray-600 mt-1">{{ formatDate(notif.created_at) }}</p>
              </div>
              <button 
                (click)="restoreNotification(notif.id)"
                class="text-sm text-blue-600 hover:text-blue-800 font-semibold"
              >
                {{ 'admin.restore' | translate }}
              </button>
            </div>

            <!-- Message -->
            <p class="text-gray-600">{{ notif.message }}</p>
          </div>
        </div>
      </div>
    </div>
  `
})
export class AdminNotificationsComponent implements OnInit, OnDestroy {
  private supabase = inject(SupabaseService);
  private translation = inject(TranslationService);
  private destroy$ = new Subject<void>();

  selectedTab = signal<'pending' | 'activity' | 'logs' | 'archived'>('pending');
  tabs = signal<Array<'pending' | 'activity' | 'logs' | 'archived'>>(['pending', 'activity', 'logs', 'archived']);

  notifications = signal<AdminNotification[]>([]);
  accessLogs = signal<AccessLog[]>([]);

  pendingNotifications = computed(() =>
    this.notifications().filter(n => n.type === 'approval_request' && n.status === 'unread')
  );

  activityNotifications = computed(() =>
    this.notifications().filter(n => ['access_granted', 'access_denied', 'invitation_declined'].includes(n.type) && n.status === 'read')
  );

  archivedNotifications = computed(() =>
    this.notifications().filter(n => n.status === 'archived')
  );

  unreadCount = computed(() => this.pendingNotifications().length);

  ngOnInit() {
    this.loadNotifications();
    this.loadAccessLogs();
    this.subscribeToRealTimeUpdates();
  }

  private async loadNotifications() {
    try {
      // In a real app, fetch from /api/admin/notifications
      const mockNotifications: AdminNotification[] = [
        {
          id: '1',
          type: 'approval_request',
          title: 'New Visitor Access Request',
          message: 'Jane Smith (Apt 101) has requested visitor access through Front Gate for Dec 10-15',
          apartment_number: 101,
          visitor_name: 'Jane Smith',
          gate_name: 'Front Gate',
          status: 'unread',
          created_at: new Date().toISOString()
        },
        {
          id: '2',
          type: 'access_granted',
          title: 'Visitor Access Approved',
          message: 'PIN 123456 has been approved and sent to Apt 102',
          gate_name: 'Back Gate',
          pin_code: '123456',
          status: 'read',
          created_at: new Date(Date.now() - 3600000).toISOString()
        }
      ];
      this.notifications.set(mockNotifications);
    } catch (error) {
      console.error('Error loading notifications:', error);
    }
  }

  private async loadAccessLogs() {
    try {
      // In a real app, fetch from /api/admin/access-logs
      const mockLogs: AccessLog[] = [
        {
          id: '1',
          gate_name: 'Front Gate',
          pin_code: '123456',
          status: 'success',
          timestamp: new Date().toISOString()
        },
        {
          id: '2',
          gate_name: 'Back Gate',
          pin_code: '654321',
          status: 'failed',
          reason: 'Invalid PIN',
          timestamp: new Date(Date.now() - 1800000).toISOString()
        }
      ];
      this.accessLogs.set(mockLogs);
    } catch (error) {
      console.error('Error loading access logs:', error);
    }
  }

  private subscribeToRealTimeUpdates() {
    // In a real app, subscribe to Supabase real-time
    // this.supabase.subscribeToAdminNotifications()
    //   .pipe(takeUntil(this.destroy$))
    //   .subscribe(notifications => this.notifications.set(notifications));
  }

  async approveRequest(notificationId: string) {
    try {
      // In a real app, call /api/admin/notifications/{id}/approve
      console.log('Approving notification:', notificationId);
      this.markAsRead(notificationId);
    } catch (error) {
      console.error('Error approving request:', error);
    }
  }

  async declineRequest(notificationId: string) {
    try {
      // In a real app, call /api/admin/notifications/{id}/decline
      console.log('Declining notification:', notificationId);
      this.markAsRead(notificationId);
    } catch (error) {
      console.error('Error declining request:', error);
    }
  }

  markAsRead(notificationId: string) {
    const updated = this.notifications().map(n =>
      n.id === notificationId ? { ...n, status: 'read' as const } : n
    );
    this.notifications.set(updated);
  }

  archiveNotification(notificationId: string) {
    const updated = this.notifications().map(n =>
      n.id === notificationId ? { ...n, status: 'archived' as const } : n
    );
    this.notifications.set(updated);
  }

  restoreNotification(notificationId: string) {
    const updated = this.notifications().map(n =>
      n.id === notificationId ? { ...n, status: 'read' as const } : n
    );
    this.notifications.set(updated);
  }

  maskPin(pin?: string): string {
    if (!pin) return '••••••';
    if (pin.length < 2) return pin;
    return pin.substring(0, 2) + '••••';
  }

  formatDate(dateString: string): string {
    return new Date(dateString).toLocaleDateString(this.translation.lang() === 'ar' ? 'ar-EG' : 'en-US');
  }

  formatDateTime(dateString: string): string {
    const date = new Date(dateString);
    return date.toLocaleString(this.translation.lang() === 'ar' ? 'ar-EG' : 'en-US');
  }

  ngOnDestroy() {
    this.destroy$.next();
    this.destroy$.complete();
  }
}
