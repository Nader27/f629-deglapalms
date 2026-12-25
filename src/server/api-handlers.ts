import { gateAccessService } from './gate-access.service';
import { isKnownGateId } from '../app/models/gates';
import { isPushKind, sendPush } from './push.service';
import { createAccessRequest, createInvitationRequest } from './public-requests.service';

/** Framework-agnostic API logic shared by the Express server (src/server.ts) and the Vercel functions (api/). */
export interface ApiResult {
  status: number;
  body: unknown;
}

const INTERNAL_ERROR: ApiResult = { status: 500, body: { success: false, error: 'Internal server error' } };
const UNAUTHORIZED: ApiResult = { status: 401, body: { success: false, error: 'Unauthorized' } };
const TOO_MANY: ApiResult = { status: 429, body: { success: false, errorCode: 'RATE_LIMITED', error: 'Too many requests. Please try again later.' } };

const hits = new Map<string, number[]>();

/** Best-effort sliding window per instance; the database enforces the limits that must hold across instances. */
function tooManyRequests(bucket: string, ip: string, max: number, windowMs: number): boolean {
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter(t => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < windowMs)) hits.delete(k);
  return recent.length > max;
}

export function bearerToken(authorization: string | undefined): string {
  return (authorization ?? '').replace(/^Bearer\s+/i, '');
}

/** PIN entry: the frontend only sends gate_id and pin_code; device webhooks stay server-side. */
export async function handleGateAccess(body: { gate_id?: string; pin_code?: string } | undefined, ipAddress: string): Promise<ApiResult> {
  try {
    if (tooManyRequests('pin', ipAddress, 20, 60_000)) return TOO_MANY;
    const { gate_id, pin_code } = body ?? {};
    if (!gate_id || typeof gate_id !== 'string' || typeof pin_code !== 'string' || !pin_code) {
      return { status: 400, body: { success: false, error: 'Missing required fields: gate_id, pin_code' } };
    }
    if (!isKnownGateId(gate_id)) {
      return { status: 400, body: { success: false, error: 'Invalid gate ID' } };
    }

    const result = await gateAccessService.attemptAccess({ gate_id, pin_code, ip_address: ipAddress });
    if (result.success) {
      return {
        status: 200,
        body: {
          success: true,
          data: { gateId: result.gateId, gateName: result.gateName, accessGranted: true, message: result.message },
        },
      };
    }
    return { status: 403, body: { success: false, errorCode: result.errorCode, error: result.error } };
  } catch (error) {
    console.error('Error attempting gate access:', error);
    return INTERNAL_ERROR;
  }
}

/** Web Push to the admin devices for a just-created pending request. */
export async function handlePushNotify(body: { kind?: unknown; ref?: unknown } | undefined, ipAddress = 'unknown'): Promise<ApiResult> {
  try {
    if (tooManyRequests('push', ipAddress, 10, 60_000)) return TOO_MANY;
    const { kind, ref } = body ?? {};
    if (!isPushKind(kind) || typeof ref !== 'string' || !ref || ref.length > 64) {
      return { status: 400, body: { success: false, error: 'Invalid push request' } };
    }
    const delivered = await sendPush(kind, ref);
    return { status: 200, body: { success: true, delivered } };
  } catch (error) {
    console.error('Error sending push notification:', error);
    return INTERNAL_ERROR;
  }
}

/** Public forms: a Turnstile token is verified, then the row is created with the service role. */
export async function handleCreateAccessRequest(body: { gate_id?: unknown; token?: unknown } | undefined, ipAddress: string): Promise<ApiResult> {
  try {
    if (tooManyRequests('request', ipAddress, 10, 60_000)) return TOO_MANY;
    return await createAccessRequest(body, ipAddress);
  } catch (error) {
    console.error('Error creating access request:', error);
    return INTERNAL_ERROR;
  }
}

export async function handleCreateInvitation(body: Parameters<typeof createInvitationRequest>[0], ipAddress: string): Promise<ApiResult> {
  try {
    if (tooManyRequests('invitation', ipAddress, 10, 60_000)) return TOO_MANY;
    return await createInvitationRequest(body, ipAddress);
  } catch (error) {
    console.error('Error creating invitation request:', error);
    return INTERNAL_ERROR;
  }
}

/** Opens the gate for an approved, unexpired access request. */
export async function handleOpenRequest(requestId: string): Promise<ApiResult> {
  try {
    const result = await gateAccessService.openForApprovedRequest(requestId);
    if (result.success) {
      return { status: 200, body: { success: true, data: { gateName: result.gateName, message: result.message } } };
    }
    return { status: 403, body: { success: false, errorCode: result.errorCode, error: result.error } };
  } catch (error) {
    console.error('Error opening gate for request:', error);
    return INTERNAL_ERROR;
  }
}

/** Masked webhook configuration per gate. Admin only. */
export async function handleWebhookStatus(token: string): Promise<ApiResult> {
  try {
    if (!token || !(await gateAccessService.isAdminToken(token))) return UNAUTHORIZED;
    return { status: 200, body: { success: true, data: gateAccessService.getWebhookStatus() } };
  } catch (error) {
    console.error('Error reading webhook status:', error);
    return INTERNAL_ERROR;
  }
}

/** Sends the open webhook for a gate. Admin only. */
export async function handleAdminOpen(gateId: string, token: string): Promise<ApiResult> {
  try {
    const adminEmail = token ? await gateAccessService.getAdminEmail(token) : null;
    if (adminEmail === null) return UNAUTHORIZED;
    const result = await gateAccessService.openGateAsAdmin(gateId, adminEmail);
    return { status: result.success ? 200 : 502, body: result };
  } catch (error) {
    console.error('Error opening gate:', error);
    return INTERNAL_ERROR;
  }
}
