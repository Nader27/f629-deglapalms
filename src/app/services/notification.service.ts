import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { RealtimeChannel } from '@supabase/supabase-js';
import { ResidentInfoApproval } from '../models/building';
import { gateName as gateLabel } from '../models/gates';
import { VisitorInvitation } from '../models/visitor-access';
import { environment } from '../../environments/environment';

export type NotificationSection = 'access' | 'visitors' | 'residents';

function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + '='.repeat((4 - (value.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private supabase = inject(SupabaseService);
  private approvalsChannel: RealtimeChannel | null = null;
  private visitorInvitationsChannel: RealtimeChannel | null = null;
  private gateRequestsChannel: RealtimeChannel | null = null;
  private residentUpdatesChannel: RealtimeChannel | null = null; // For resident session updates
  private notificationPermissionRequested = false;

  /**
   * Request permission to show browser notifications.
   */
  async requestNotificationPermission(): Promise<boolean> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return false;
    }
    void this.registerWorker();

    if (Notification.permission === 'granted') {
      void this.subscribeToPush();
      return true;
    }

    if (Notification.permission !== 'denied' && !this.notificationPermissionRequested) {
      this.notificationPermissionRequested = true;
      const permission = await Notification.requestPermission();
      if (permission === 'granted') void this.subscribeToPush();
      return permission === 'granted';
    }

    return false;
  }

  /** Registers this device for Web Push so admins are notified even when Chrome is closed or in the background. */
  async subscribeToPush(): Promise<void> {
    const publicKey = (environment as { vapid_public_key?: string }).vapid_public_key;
    if (!publicKey) return;
    try {
      const registration = await this.registerWorker();
      if (!registration || !('pushManager' in registration)) return;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(publicKey) }));
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys) return;
      await this.supabase.savePushSubscription({ endpoint: json.endpoint, p256dh: json.keys['p256dh'], auth: json.keys['auth'] });
    } catch (error) {
      console.error('[NotificationService] Push subscription failed:', error);
    }
  }

  private workerRegistration: Promise<ServiceWorkerRegistration | null> | null = null;

  /** Android Chrome only shows notifications through a service worker; also routes clicks back to the app. */
  private registerWorker(): Promise<ServiceWorkerRegistration | null> {
    if (!this.workerRegistration) {
      this.workerRegistration =
        'serviceWorker' in navigator
          ? navigator.serviceWorker
              .register('/notification-sw.js')
              .then(() => {
                navigator.serviceWorker.addEventListener('message', (event) => {
                  if (event.data?.type === 'notification-click' && event.data.section) {
                    this.openSection.set({ section: event.data.section, at: Date.now() });
                  }
                });
                return navigator.serviceWorker.ready;
              })
              .catch((error) => {
                console.error('[NotificationService] Service worker registration failed:', error);
                return null;
              })
          : Promise.resolve(null);
    }
    return this.workerRegistration;
  }

  /** Section of the admin notifications dialog to open (set when a browser notification is clicked). */
  openSection = signal<{ section: NotificationSection; at: number } | null>(null);

  /**
   * Show a browser notification. `section` makes a click open that section of the admin dialog.
   */
  notify(title: string, options?: NotificationOptions & { section?: NotificationSection }): void {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }

    const { section, ...notificationOptions } = options ?? {};
    const finalOptions: NotificationOptions = {
      tag: 'building-app-notification',
      ...notificationOptions,
      data: { section },
    };

    void this.registerWorker().then((registration) => {
      try {
        if (registration) {
          void registration.showNotification(title, finalOptions);
          return;
        }
        const notification = new Notification(title, finalOptions);
        notification.onclick = () => {
          window.focus();
          if (section) this.openSection.set({ section, at: Date.now() });
          notification.close();
        };
      } catch (error) {
        console.error('[NotificationService] Failed to show notification:', error);
      }
    });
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
      return;
    }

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
            const approval = payload.new as ResidentInfoApproval;
            this.notify('New Resident Info Request', {
              body: `Apartment ${approval.apt_number} has submitted a request to update resident information.`,
              tag: 'approval-request',
              section: 'residents',
              requireInteraction: true,
            });
            // Reload approvals count
            this.getApprovalCount().then(count => onNewRequest(count));
          }
        )
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR') {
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
      return;
    }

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
            const invitation = payload.new as VisitorInvitation;
            this.notify('New Visitor Invitation Request', {
              body: `Apartment ${invitation.apartment_number}: ${invitation.visitor_name} requests access to ${gateLabel(invitation.gate_id)}`,
              tag: 'visitor-invitation-request',
              section: 'visitors',
              requireInteraction: true,
            });
            // Reload invitations count
            this.getVisitorInvitationCount().then(count => onNewInvitation(count));
          }
        )
        .subscribe((status) => {
          if (status === 'CHANNEL_ERROR') {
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
   * Subscribe to new gate access requests (a visitor at the gate asking to be let in).
   */
  subscribeToGateAccessRequests(onNewRequest: () => void): void {
    if (this.gateRequestsChannel) return;
    try {
      this.gateRequestsChannel = this.supabase.client
        .channel('public:gate_access_requests')
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'gate_access_requests' },
          (payload) => {
            const request = payload.new as { gate_id: string };
            const gateName = gateLabel(request.gate_id);
            this.notify('Gate Access Request', {
              body: `Someone at the ${gateName} is asking to be let in.`,
              tag: 'gate-access-request',
              section: 'access',
              requireInteraction: true,
            });
            onNewRequest();
          }
        )
        .subscribe();
    } catch (error) {
      console.error('[NotificationService] Error subscribing to gate access requests:', error);
    }
  }

  unsubscribeFromGateAccessRequests(): void {
    if (this.gateRequestsChannel) {
      this.supabase.client.removeChannel(this.gateRequestsChannel);
      this.gateRequestsChannel = null;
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
  }

  /**
   * Subscribe to updates on a resident's visitor invitations.
   * When an invitation is approved/rejected, the resident receives a notification.
   * 
   * This subscription listens for UPDATE events on visitor_invitations table
   * where status changes from 'pending' to 'approved' or 'declined'.
   */
  subscribeToResidentUpdates(apartmentNumber: string, onUpdate: (invitation: VisitorInvitation) => void): void {
    if (this.residentUpdatesChannel) {
      return;
    }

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
            const invitation = payload.new as VisitorInvitation;
            
            // Check if status changed to approved or declined
            const oldStatus = (payload.old as Partial<VisitorInvitation>)?.status;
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
          if (status === 'CHANNEL_ERROR') {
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
