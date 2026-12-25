import { createClient } from '@supabase/supabase-js';
import { environment } from '../environments/environment';
import { isKnownGateId } from '../app/models/gates';
import { sendPush } from './push.service';

export interface PublicRequestResult {
  status: number;
  body: unknown;
}

const NOT_CONFIGURED: PublicRequestResult = { status: 503, body: { success: false, error: 'Service not configured' } };
const CAPTCHA_FAILED: PublicRequestResult = { status: 403, body: { success: false, errorCode: 'CAPTCHA_FAILED', error: 'Verification failed. Please try again.' } };

/** Service-role client: only ever created on the server; the key is a runtime env var, never part of the browser bundle. */
function adminClient() {
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  return key ? createClient(environment.supabaseUrl, key, { auth: { persistSession: false } }) : null;
}

async function verifyTurnstile(token: unknown, ip: string): Promise<boolean | null> {
  const secret = process.env['TURNSTILE_SECRET'];
  if (!secret) return null;
  if (typeof token !== 'string' || !token || token.length > 2048) return false;
  const form = new URLSearchParams({ secret, response: token });
  if (ip && ip !== 'unknown') form.set('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

/** Database trigger messages are safe to show; anything else stays generic. */
function insertError(error: { code?: string; message?: string }): PublicRequestResult {
  if (error.code === 'P0001') return { status: 429, body: { success: false, error: error.message } };
  console.error('Public request insert failed:', error);
  return { status: 400, body: { success: false, error: 'Could not save the request' } };
}

export async function createAccessRequest(body: { gate_id?: unknown; token?: unknown } | undefined, ip: string): Promise<PublicRequestResult> {
  const captcha = await verifyTurnstile(body?.token, ip);
  const db = adminClient();
  if (captcha === null || !db) return NOT_CONFIGURED;
  if (!captcha) return CAPTCHA_FAILED;
  const gateId = body?.gate_id;
  if (typeof gateId !== 'string' || !isKnownGateId(gateId)) {
    return { status: 400, body: { success: false, error: 'Invalid gate ID' } };
  }
  const { data, error } = await db
    .from('gate_access_requests')
    .insert({ gate_id: gateId, status: 'pending' })
    .select('id, gate_id, status, created_at, expires_at, decided_at')
    .single();
  if (error) return insertError(error);
  await sendPush('access', data.id).catch(() => undefined);
  return { status: 200, body: { success: true, data } };
}

interface InvitationBody {
  apartment_number?: unknown;
  visitor_name?: unknown;
  gate_id?: unknown;
  date_from?: unknown;
  date_to?: unknown;
  max_entries?: unknown;
  token?: unknown;
}

export async function createInvitationRequest(body: InvitationBody | undefined, ip: string): Promise<PublicRequestResult> {
  const captcha = await verifyTurnstile(body?.token, ip);
  const db = adminClient();
  if (captcha === null || !db) return NOT_CONFIGURED;
  if (!captcha) return CAPTCHA_FAILED;
  const { apartment_number, visitor_name, gate_id, date_from, date_to, max_entries } = body ?? {};
  const valid =
    Number.isInteger(apartment_number) && (apartment_number as number) >= 1 && (apartment_number as number) <= 999 &&
    typeof visitor_name === 'string' &&
    typeof gate_id === 'string' && isKnownGateId(gate_id) &&
    typeof date_from === 'string' && typeof date_to === 'string' && !isNaN(Date.parse(date_from)) && !isNaN(Date.parse(date_to)) &&
    Number.isInteger(max_entries) && (max_entries as number) >= 1;
  if (!valid) return { status: 400, body: { success: false, error: 'Invalid invitation request' } };
  const id = crypto.randomUUID();
  const { error } = await db.from('visitor_invitations').insert({
    id,
    apartment_number,
    visitor_name: (visitor_name as string).trim(),
    gate_id,
    date_from,
    date_to,
    max_entries,
    entries_used: 0,
    status: 'pending',
  });
  if (error) return insertError(error);
  await sendPush('visitors', id).catch(() => undefined);
  return { status: 200, body: { success: true, data: { id } } };
}
