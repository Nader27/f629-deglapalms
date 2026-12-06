import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { RealtimeChannel } from '@supabase/supabase-js';
import { ResidentInfoApproval } from '../models/building';

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private supabase = inject(SupabaseService);
  private approvalsChannel: RealtimeChannel | null = null;
  private visitorInvitationsChannel: RealtimeChannel | null = null;
  private notificationPermissionRequested = false;

  /**
   * Request permission to show browser notifications.
   */
  async requestNotificationPermission(): Promise<boolean> {
    if (!('Notification' in window)) {
      console.warn('[NotificationService] Browser does not support notifications');
      return false;
    }

    if (Notification.permission === 'granted') {
      console.log('[NotificationService] Notification permission already granted');
      return true;
    }

    if (Notification.permission !== 'denied' && !this.notificationPermissionRequested) {
      this.notificationPermissionRequested = true;
      console.log('[NotificationService] Requesting notification permission...');
      const permission = await Notification.requestPermission();
      console.log('[NotificationService] Notification permission result:', permission);
      return permission === 'granted';
    }

    console.log('[NotificationService] Notification permission already denied');
    return false;
  }

  /**
   * Show a browser notification.
   */
  notify(title: string, options?: NotificationOptions): void {
    if (!('Notification' in window)) {
      console.warn('[NotificationService] Browser does not support notifications');
      return;
    }

    if (Notification.permission !== 'granted') {
      console.warn('[NotificationService] Notification permission not granted. Current permission:', Notification.permission);
      return;
    }

    try {
      const notification = new Notification(title, {
        icon: '/building-icon.png',
        badge: '/building-badge.png',
        tag: 'building-app-notification',
        ...options,
      });
      console.log('[NotificationService] Notification sent:', title);
      
      // Handle notification events
      notification.onclick = () => {
        console.log('[NotificationService] Notification clicked:', title);
        window.focus();
      };
    } catch (error) {
      console.error('[NotificationService] Failed to show notification:', error);
    }
  }

  /**
   * Subscribe to new resident info approval requests.
   * Triggers a notification when a new request is added.
   */
  /**
   * Subscribe to new approval requests (resident info updates).
   * Triggers a notification when a resident submits an info update request.
   */
  subscribeToApprovalRequests(onNewRequest: (count: number) => void): void {
    if (this.approvalsChannel) {
      console.log('[NotificationService] Already subscribed to approval requests');
      return;
    }

    console.log('[NotificationService] Subscribing to approval requests...');
    try {
      this.approvalsChannel = this.supabase.client
        .channel('public:resident_info_approvals', {
          config: {
            broadcast: { self: true },
            presence: { key: 'notifications' }
          }
        })
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'resident_info_approvals' },
          (payload) => {
            console.log('[NotificationService] ✅ DATABASE CHANGE RECEIVED - New approval request:', payload);
            const approval = payload.new as ResidentInfoApproval;
            this.notify('New Resident Info Request', {
              body: `Apartment ${approval.apt_number} has submitted a request to update resident information.`,
              tag: 'approval-request',
              requireInteraction: true,
            });
            // Reload approvals count
            this.getApprovalCount().then(count => onNewRequest(count));
          }
        )
        .subscribe((status) => {
          console.log('[NotificationService] Approvals channel subscription status:', status);
          if (status === 'SUBSCRIBED') {
            console.log('[NotificationService] ✅ Successfully subscribed to resident_info_approvals table');
          } else if (status === 'CHANNEL_ERROR') {
            console.error('[NotificationService] ❌ Channel error subscribing to resident_info_approvals');
          } else if (status === 'TIMED_OUT') {
            console.error('[NotificationService] ❌ Subscription timed out for resident_info_approvals');
          }
        });
    } catch (error) {
      console.error('[NotificationService] ❌ Error subscribing to approval requests:', error);
    }
  }

  /**
   * Unsubscribe from approval request notifications.
   */
  unsubscribeFromApprovalRequests(): void {
    if (this.approvalsChannel) {
      this.supabase.client.removeChannel(this.approvalsChannel);
      this.approvalsChannel = null;
    }
  }

  /**
   * Get current count of pending approval requests.
   */
  async getApprovalCount(): Promise<number> {
    try {
      const approvals = await this.supabase.getInfoApprovals();
      return approvals.length;
    } catch {
      return 0;
    }
  }

  /**
   * Subscribe to new visitor invitation requests.
   * Triggers a notification when a new invitation is submitted.
   */
  subscribeToVisitorInvitations(onNewInvitation: (count: number) => void): void {
    if (this.visitorInvitationsChannel) {
      console.log('[NotificationService] Already subscribed to visitor invitations');
      return;
    }

    console.log('[NotificationService] Subscribing to visitor invitations...');
    try {
      this.visitorInvitationsChannel = this.supabase.client
        .channel('public:visitor_invitations', {
          config: {
            broadcast: { self: true },
            presence: { key: 'notifications' }
          }
        })
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'visitor_invitations' },
          (payload) => {
            console.log('[NotificationService] ✅ DATABASE CHANGE RECEIVED - New visitor invitation:', payload);
            const invitation = payload.new as any;
            const gateName = invitation.gate_id === '613bc93a-4c52-43fe-84d1-86f90bccf2a9' ? 'Front Gate' : 'Back Gate';
            this.notify('New Visitor Invitation Request', {
              body: `Apartment ${invitation.apartment_number}: ${invitation.visitor_name} requests access to ${gateName}`,
              tag: 'visitor-invitation-request',
              requireInteraction: true,
            });
            // Reload invitations count
            this.getVisitorInvitationCount().then(count => onNewInvitation(count));
          }
        )
        .subscribe((status) => {
          console.log('[NotificationService] Visitor invitations channel subscription status:', status);
          if (status === 'SUBSCRIBED') {
            console.log('[NotificationService] ✅ Successfully subscribed to visitor_invitations table');
          } else if (status === 'CHANNEL_ERROR') {
            console.error('[NotificationService] ❌ Channel error subscribing to visitor_invitations');
          } else if (status === 'TIMED_OUT') {
            console.error('[NotificationService] ❌ Subscription timed out for visitor_invitations');
          }
        });
    } catch (error) {
      console.error('[NotificationService] ❌ Error subscribing to visitor invitations:', error);
    }
  }

  /**
   * Unsubscribe from visitor invitation notifications.
   */
  unsubscribeFromVisitorInvitations(): void {
    if (this.visitorInvitationsChannel) {
      this.supabase.client.removeChannel(this.visitorInvitationsChannel);
      this.visitorInvitationsChannel = null;
    }
  }

  /**
   * Get current count of pending visitor invitations.
   */
  async getVisitorInvitationCount(): Promise<number> {
    try {
      const invitations = await this.supabase.getVisitorInvitations('pending');
      return invitations.length;
    } catch {
      return 0;
    }
  }
}
