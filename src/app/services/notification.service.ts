import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { RealtimeChannel } from '@supabase/supabase-js';
import { ResidentInfoApproval } from '../models/building';

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private supabase = inject(SupabaseService);
  private approvalsChannel: RealtimeChannel | null = null;
  private visitorInvitationsChannel: RealtimeChannel | null = null;
  private residentUpdatesChannel: RealtimeChannel | null = null; // For resident session updates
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

  /**
   * Store resident session information in localStorage.
   * This allows residents (without login) to receive notifications
   * when their visitor invitation is approved/rejected.
   * 
   * Session includes:
   * - apartment_number: resident's apartment
   * - sessionId: unique identifier for this browser session
   * - createdAt: when session was created
   * - lastActive: for cleanup of old sessions
   */
  storeResidentSession(apartmentNumber: string): string {
    const sessionId = this.generateSessionId();
    const session = {
      sessionId,
      apartment_number: apartmentNumber,
      createdAt: new Date().toISOString(),
      lastActive: new Date().toISOString(),
    };
    
    sessionStorage.setItem('resident_session', JSON.stringify(session));
    console.log('[NotificationService] ✅ Resident session stored:', { apartment: apartmentNumber, sessionId });
    
    return sessionId;
  }

  /**
   * Get the current resident session if it exists.
   */
  getResidentSession(): { sessionId: string; apartment_number: string; createdAt: string; lastActive: string } | null {
    const session = sessionStorage.getItem('resident_session');
    if (session) {
      try {
        return JSON.parse(session);
      } catch {
        return null;
      }
    }
    return null;
  }

  /**
   * Clear resident session (on logout or app exit).
   */
  clearResidentSession(): void {
    sessionStorage.removeItem('resident_session');
    this.unsubscribeFromResidentUpdates();
    console.log('[NotificationService] Resident session cleared');
  }

  /**
   * Subscribe to updates on a resident's visitor invitations.
   * When an invitation is approved/rejected, the resident receives a notification.
   * 
   * This subscription listens for UPDATE events on visitor_invitations table
   * where status changes from 'pending' to 'approved' or 'declined'.
   */
  subscribeToResidentUpdates(apartmentNumber: string, onUpdate: (invitation: any) => void): void {
    if (this.residentUpdatesChannel) {
      console.log('[NotificationService] Already subscribed to resident updates for apartment', apartmentNumber);
      return;
    }

    console.log('[NotificationService] Setting up resident subscription for apartment', apartmentNumber);
    try {
      // Create a unique channel for this apartment
      const channelName = `resident:${apartmentNumber}:visitor_invitations`;
      
      this.residentUpdatesChannel = this.supabase.client
        .channel(channelName, {
          config: {
            broadcast: { self: true },
            presence: { key: 'resident-session' }
          }
        })
        .on(
          'postgres_changes',
          { 
            event: 'UPDATE', 
            schema: 'public', 
            table: 'visitor_invitations',
            filter: `apartment_number=eq.${apartmentNumber}` // Only listen to this apartment's invitations
          },
          (payload) => {
            const invitation = payload.new as any;
            console.log('[NotificationService] ✅ RESIDENT UPDATE RECEIVED - Visitor invitation updated:', invitation);
            
            // Check if status changed to approved or declined
            const oldStatus = (payload.old as any)?.status;
            const newStatus = invitation.status;
            
            if (oldStatus === 'pending' && newStatus === 'approved') {
              this.notify('Visitor Request Approved! 🎉', {
                body: `Your guest ${invitation.visitor_name} has been approved to visit the building. PIN: ${invitation.pin_code || 'TBD'}`,
                tag: 'visitor-approved',
                requireInteraction: true,
              });
            } else if (oldStatus === 'pending' && newStatus === 'declined') {
              this.notify('Visitor Request Declined', {
                body: `Your guest ${invitation.visitor_name}'s request was declined.${invitation.decline_reason ? ' Reason: ' + invitation.decline_reason : ''}`,
                tag: 'visitor-declined',
                requireInteraction: true,
              });
            }
            
            onUpdate(invitation);
          }
        )
        .subscribe((status) => {
          console.log('[NotificationService] Resident updates channel subscription status:', status);
          if (status === 'SUBSCRIBED') {
            console.log('[NotificationService] ✅ Resident successfully subscribed to invitation updates for apartment', apartmentNumber);
          } else if (status === 'CHANNEL_ERROR') {
            console.error('[NotificationService] ❌ Channel error subscribing to resident updates');
          } else if (status === 'TIMED_OUT') {
            console.error('[NotificationService] ❌ Subscription timed out for resident updates');
          }
        });
    } catch (error) {
      console.error('[NotificationService] ❌ Error subscribing to resident updates:', error);
    }
  }

  /**
   * Unsubscribe from resident update notifications.
   */
  unsubscribeFromResidentUpdates(): void {
    if (this.residentUpdatesChannel) {
      console.log('[NotificationService] Unsubscribing from resident updates');
      this.supabase.client.removeChannel(this.residentUpdatesChannel);
      this.residentUpdatesChannel = null;
    }
  }

  /**
   * Generate a unique session ID for anonymous residents.
   * Used to track sessions without authentication.
   */
  private generateSessionId(): string {
    return `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}
