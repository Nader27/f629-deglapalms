import { createClient } from '@supabase/supabase-js';
import type * as WebPush from 'web-push';
import { environment } from '../environments/environment';
import { gateName } from '../app/models/gates';

export type PushKind = 'access' | 'visitors' | 'residents';

// web-push v4 is ESM-only; the Vercel functions compile to CJS, so it must be loaded with a dynamic import (and lazily,
// so a load failure can never break the gate endpoints that share this module graph).
const loadWebPush = () => import('web-push') as Promise<typeof WebPush>;

interface StoredSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const KINDS: PushKind[] = ['access', 'visitors', 'residents'];
const sent = new Set<string>();

const supabase = createClient(environment.supabaseUrl, environment.supabaseKey, { auth: { persistSession: false } });

export function isPushKind(value: unknown): value is PushKind {
  return typeof value === 'string' && (KINDS as string[]).includes(value);
}

async function buildPayload(kind: PushKind, ref: string): Promise<{ title: string; body: string }> {
  if (kind === 'access') {
    const { data } = await supabase.from('gate_access_requests').select('gate_id').eq('id', ref).maybeSingle();
    const gate = data?.gate_id ? gateName(data.gate_id) : 'the gate';
    return { title: 'Gate Access Request', body: `Someone at the ${gate} is asking to be let in.` };
  }
  if (kind === 'visitors') {
    return { title: 'New Visitor Invitation Request', body: 'A resident requested a visitor invitation.' };
  }
  return { title: 'New Resident Info Request', body: `Apartment ${ref} submitted updated resident information.` };
}

/** Sends a Web Push to every admin device while a fresh pending request exists (the DB function enforces that). */
export async function sendPush(kind: PushKind, ref: string): Promise<number> {
  const publicKey = process.env['VAPID_PUBLIC_KEY'];
  const privateKey = process.env['VAPID_PRIVATE_KEY'];
  if (!publicKey || !privateKey) return 0;

  const key = `${kind}:${ref}`;
  if (sent.has(key)) return 0;
  sent.add(key);

  const { data, error } = await supabase.rpc('list_push_subscriptions', { p_kind: kind, p_ref: ref });
  if (error) throw error;
  const subscriptions = (data ?? []) as StoredSubscription[];
  if (!subscriptions.length) return 0;

  const webpush = await loadWebPush();
  webpush.setVapidDetails(process.env['VAPID_SUBJECT'] || 'mailto:admin@example.com', publicKey, privateKey);
  const payload = JSON.stringify({ ...(await buildPayload(kind, ref)), section: kind, tag: `${kind}-${ref}` });

  await Promise.all(
    subscriptions.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 600, urgency: 'high' });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await supabase.rpc('delete_push_subscription', { p_endpoint: s.endpoint });
        } else {
          console.error('Push send failed:', status, err);
        }
      }
    }),
  );
  return subscriptions.length;
}
