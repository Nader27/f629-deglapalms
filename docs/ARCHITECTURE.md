# Architecture

Building-management app for one residential building: a public resident view, an authenticated admin portal and a gate-access system.

**Stack:** Angular 22 (standalone components, signals, zoneless, SSR via `@angular/ssr` + Express), Tailwind 4, Supabase (Postgres, Auth, Storage, Realtime), hosted on Vercel.

## Routes (`src/app/app.routes.ts`, all lazy)

| Route | Page | Access |
| --- | --- | --- |
| `/` | Resident view (fees, apartments, own gate cards) | public |
| `/gate/:id` | Gate page: PIN entry, QR scan, request access (server-rendered) | public |
| `/scan?pin=` | Invitation link: opens the gate with the embedded PIN (client-rendered) | public |
| `/admin/login` | Admin login | public |
| `/admin/residents` | Apartments, approvals, settings, payment collections | `authGuard` |
| `/admin/finance` | Income/expense log | `authGuard` |
| `/admin/gate-qr` | Gate Control: tabs QR Codes, PIN Management, Audit Logs, Settings, Gate Cards | `authGuard` |

`visitors`, `notifications`, `pending-approvals`, `gate-cards` under `/admin` are redirects kept for old bookmarks. `authGuard` is client-side only; real authorization is Postgres RLS.

## Source layout (`src/app`)

- `models/` – pure types and helpers: `building.ts`, `payments.ts`, `settings.ts`, `visitor-access.ts`, `gates.ts`.
  - `gates.ts` is the single source of truth for gate ids/names and `gateIdForApartment()` (last two digits 7–10 → front gate, else back gate). It has no Angular imports because `server.ts` uses it too.
- `services/supabase.service.ts` – the only browser DB access layer (column lists are constants).
- `services/finance.service.ts`, `translation.service.ts` (EN/AR, RTL), `notification.service.ts` (realtime + browser notifications), `session.service.ts`.
- `components/` – shared UI: `building-plan`, `floor-tabs`, `qr-scanner` (lazy `jsqr`), `pin-verification`, `access-status`, `rfid-fob-preview`.
- `pages/admin-dashboard/` – `admin-layout` (shared header with active style + notifications bell), `manage-*` pages, `gate-qr-management` (tab shell) and `gate-control/` (one lazy component per tab, plus `gate-utils.ts`, `invitation-message.ts`).
- `pages/gate/` – `gate-access` and `gate-scan`.

## Server (`src/server.ts`, `src/server/gate-access.service.ts`)

Express serves the SSR app and the gate API. It uses the anon Supabase key, so writes to admin-only tables go through SECURITY DEFINER RPCs.

See [GATE-SYSTEM.md](GATE-SYSTEM.md) for endpoints and flows and [DATABASE.md](DATABASE.md) for schema.

## Conventions

- Resident UI is bilingual (EN/AR); admin UI is English only.
- Guard `window`/`localStorage` in components that run on the server (`/gate/:id` is SSR).
- Specs live beside sources; test-only helpers stay in spec files.
- Never hit the real Supabase project from tests or scripts.
