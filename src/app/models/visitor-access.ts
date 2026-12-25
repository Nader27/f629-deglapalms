/**
 * Visitor Access Control System Models
 * Defines types for gates, visitor invitations, and access logging
 */

/** Gate definition (Front Gate, Back Gate) */
export interface Gate {
  id: string; // UUID
  name: string;
  created_at?: string;
  updated_at?: string;
}

/** Visitor invitation status */
export type InvitationStatus = 'pending' | 'approved' | 'declined';

/** Visitor invitation - unified table for requests and approved invitations */
export interface VisitorInvitation {
  id: string; // UUID
  apartment_number: number; // 1-67
  visitor_name: string;
  gate_id: string; // UUID reference to gates table
  pin_code: string | null; // 6-digit code, only set when approved
  date_from: string; // ISO date
  date_to: string; // ISO date
  max_entries: number; // max number of times this invitation can be used
  entries_used: number; // how many times it has been used
  status: InvitationStatus; // pending, approved, or declined
  created_at?: string;
  created_by?: string; // UUID of resident who created the request
  reviewed_at?: string; // when admin reviewed it
  reviewed_by?: string; // UUID of admin who reviewed
  decline_reason?: string; // reason if declined
}

/** Gate access log - audit trail of all access attempts */
export interface GateAccessLog {
  id: string; // UUID
  gate_id: string; // UUID reference to gates table
  source_id: string | null; // UUID reference to visitor_invitations
  apartment_number: number | null;
  visitor_name: string | null;
  pin_code: string | null; // last 2 digits only or hash for security
  accessed_at?: string;
  success: boolean;
  error_message: string | null;
  error_code: string | null;
  ip_address: string | null;
  access_type?: 'pin' | 'request' | 'admin' | null;
  granted_by?: string | null; // email of the admin who approved the PIN/request or opened the gate
}

/** Gate access request - a visitor at the gate asks the admin to open it; expires after 30 minutes */
export interface GateAccessRequest {
  id: string; // UUID
  gate_id: string;
  status: 'pending' | 'approved' | 'declined';
  created_at: string;
  expires_at: string;
  decided_at?: string | null;
}

/** Admin notification for visitor requests */
export interface AdminNotification {
  id: string; // UUID
  admin_id: string; // UUID of admin user
  notification_type: 'visitor_request' | 'resident_info';
  related_id: string; // UUID of visitor_invitations.id or resident_info_approvals.id
  created_at?: string;
  read_at: string | null;
}

/** Form data for creating visitor invitation request */
export interface CreateVisitorInvitationRequest {
  apartment_number: number; // 1-67
  visitor_name: string;
  gate_id: string; // UUID of gate (Front Gate or Back Gate)
  date_from: string; // ISO date
  date_to: string; // ISO date
  max_entries: number; // max uses of this invitation
}

/** Admin approval response for visitor invitation */
export interface ApproveInvitationRequest {
  id: string; // UUID of the visitor_invitations row to approve
  pin_code?: string; // optional PIN - if not provided, one will be generated
}

/** Admin decline response */
export interface DeclineInvitationRequest {
  id: string; // UUID of the visitor_invitations row to decline
  decline_reason: string;
}

/** Access attempt response */
export interface GateAccessAttemptRequest {
  gate_id: string; // UUID of gate being accessed
  pin_code: string; // 6-digit PIN provided by visitor
  visitor_name?: string;
  apartment_number?: number;
  ip_address?: string;
}

/** Access attempt response */
export interface GateAccessAttemptResponse {
  success: boolean;
  error_code?: string;
  error_message?: string;
  gate_name?: string;
  webhook_sent?: boolean;
}

/** 6-digit PIN from the crypto RNG (Math.random is predictable). */
export function generatePin(): string {
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  return String(n % 1_000_000).padStart(6, '0');
}
