# Gate system

## Flows

1. **QR / gate page** – each gate has a QR pointing at `/gate/<gate-id>` (ids in `models/gates.ts`).
2. **PIN entry** – visitor enters a 6-digit PIN; the page POSTs `/api/gate-access`.
3. **Invitation link** – admins approve a visitor invitation and share `/scan?pin=<PIN>` (WhatsApp share in PIN Management, EN + AR message built by `gate-control/invitation-message.ts`). The scan page asks the visitor to scan the gate QR, then opens the gate.
4. **Request access** – visitor requests entry; admins see it in the notifications bell and approve; the gate page polls and then calls `/api/gate-access-requests/:id/open`.
5. **Admin open** – admins can open a gate directly (`/api/admin/gates/:gateId/open`).

Errors (`INVALID_PIN`, `EXPIRED`, `MAX_ENTRIES_EXCEEDED`, `WRONG_GATE`, `DEVICE_ERROR`, …) are returned as `errorCode`; the UI shows "Access Denied" with the reason.

## API (`src/server.ts` locally, `api/` on Vercel)

Vercel serves the Angular app as static files, so the Express server does not run there. The same four endpoints are implemented once in `src/server/api-handlers.ts` and exposed by both Express (`src/server.ts`, used by `ng serve`/SSR) and Vercel functions in `api/` (`gate-access.ts`, `gate-access-requests/[id]/open.ts`, `admin/gate-webhooks.ts`, `admin/gates/[gateId]/open.ts`, helpers in `api/_http.ts`). Add new endpoints in both places.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/api/gate-access` | Validate PIN, consume an entry, trigger webhook, log |
| POST | `/api/gate-access-requests/:id/open` | Open for an approved access request |
| GET | `/api/admin/gate-webhooks` | Show configured webhooks (admin) |
| POST | `/api/admin/gates/:gateId/open` | Admin open |

## Devices / webhooks

Configured at build time by `scripts/set-env.mjs` from the `GATE_DEVICE_CONFIG` env var (JSON keyed by lowercase gate name, e.g. `{"front gate":{"webhook_url":"https://..."}}`; a plain URL string is also accepted). `WEBHOOK_SECRET` adds an HMAC secret. Changing it needs a redeploy. The legacy `GATE_DEVICE_FRONT_GATE_WEBHOOK_URL` / `..._BACK_GATE_...` variables are still read as a fallback. Shelly devices are supported (`device_type`, `switch_id`, `pulse_seconds`).

## RPCs used by the server (anon key)

`consume_visitor_invitation`, `log_gate_access`, `find_approved_invitation_by_pin` (lets the server report EXPIRED rather than INVALID_PIN). Do not select newly-migrated columns in critical paths; use best-effort lookups.

## Audit log

Every PIN, request and admin open is written to `gate_access_logs` (who, gate, result, error, approver). The Audit Logs tab loads the latest 200 with `getAllGateAccessLogs`.

## Web Push (background notifications)

Realtime notifications only work while the admin page is open in the foreground (Android freezes background tabs). For background delivery, admin devices subscribe to Web Push (NotificationService.subscribeToPush, stored in push_subscriptions). When a request is created, the client calls POST /api/push-notify (src/server/push.service.ts, Express route + pi/push-notify.ts), which pushes via web-push only while a fresh pending request exists (list_push_subscriptions RPC). The service worker public/notification-sw.js shows the notification when no page is visible.

Env vars: VAPID_PUBLIC_KEY (build time and runtime), VAPID_PRIVATE_KEY (runtime), optional VAPID_SUBJECT (e.g. mailto:you@example.com). Generate keys with 
px web-push generate-vapid-keys.


## Abuse protection
- PIN endpoint: per-IP request limit (20/min, per instance), plus a database lockout (pin_attempts_blocked: 5 failures per IP or 20 per gate in 15 min). PINs come from the crypto RNG.
- Anonymous inserts are throttled by triggers (limit_anonymous_gate_requests, limit_anonymous_invitations): one pending request per gate per 2 min, 30 requests/hour, 5 pending invitations per apartment, 60 invitations/hour, bounded name/dates/entries. Admins are exempt.
- /api/push-notify is limited to 10 requests/min per IP; API bodies are capped at 10 kB; the Express server sets security headers. Admin routes are client-rendered only.
- Public forms (access request, invitation request) POST to `/api/gate-access-requests` and `/api/visitor-invitations` with a Cloudflare Turnstile token (`TurnstileService`). The server verifies it (`TURNSTILE_SECRET`) and inserts with `SUPABASE_SERVICE_ROLE_KEY` (server env only). There is no public INSERT policy on those tables.
