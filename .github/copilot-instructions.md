# Project map (read this before exploring)

Building-management app for one residential building: public resident view + authenticated admin portal.
Angular 22 standalone components, signals, zoneless, SSR (`@angular/ssr` + Express), Tailwind 4, Supabase (Postgres + Auth + Storage). Hosted on Vercel; DB on Supabase.
Style/behaviour rules live in `.github/instructions/building-operations.instructions.md` — this file is only the map.

## Commands
- Tests: `npx ng test --watch=false` (Vitest 4 via `@angular/build:unit-test`, jsdom, globals `vi`/`describe`).
- Build: `npm run build` (= `node scripts/set-env.mjs && ng build`). Initial-bundle budget warning (~600 kB vs 500 kB) is known/accepted: mostly Angular + supabase-js.
- Dev: `npm start` (runs set-env, then `ng serve`). `npm audit` was clean after the Angular 22.3 update; keep all `@angular/*` on the same version.

## Environment / secrets
- `src/environments/environment.ts` is **gitignored** — never commit or print it. Shape: `{ production, supabaseUrl, supabaseKey, admin_pin, pin }` (see `environment.ts.example`).
- On Vercel, `scripts/set-env.mjs` generates it from `SUPABASE_URL`, `SUPABASE_KEY`, `ADMIN_PIN`, `PIN`.
- The key is a publishable (anon) key: it cannot run DDL. Schema changes are run by the owner in the Supabase SQL editor.

## Routes (`src/app/app.routes.ts`, all lazy)
`/` resident view · `/gate/:id` gate page (SSR) · `/scan?pin=` invitation link · `/admin/login` · `/admin/residents|finance|gate-qr` behind `authGuard` (client-side; real authorization is RLS). Gate Control (`gate-qr`) has tabs QR/PINs/Audit/Settings/Gate Cards.

## Detailed docs
`docs/ARCHITECTURE.md`, `docs/GATE-SYSTEM.md` (flows, `/api/*`, webhooks, RPCs), `docs/DATABASE.md`, `docs/DEVELOPMENT.md`. Keep them updated with any structural change.
- `models/gates.ts` — single source of truth for gate ids/names and `gateIdForApartment` (shared with `server.ts`; no Angular imports).
- `pages/admin-dashboard/gate-control/` — one lazy component per Gate Control tab + `gate-utils.ts`, `invitation-message.ts`.
- `src/server.ts` + `src/server/gate-access.service.ts` — Express gate API; anon key, so admin-table writes use SECURITY DEFINER RPCs.
- Env also includes `gate_device_config` and `webhook_secret` (from `GATE_DEVICE_CONFIG`, `WEBHOOK_SECRET`).

## Files (src/app)
- `models/building.ts` — Apartment, GateCard, StaffRole, `generateBuildingLayout()` (returns **67** apartments, not 66), card/apartment normalizers (card id = 10 digits zero-padded, apt = 3 digits), gate-card holder helpers (`parseGateCardHolder`, `gateCardHolderValue` → `'101'` or `'staff:security'`, `gateCardHolderLabel`).
- `models/payments.ts` — PaymentCollection + pure waterfall helpers (`collectionStatuses`, `remainingAmount`, `nextUnpaidCollection`, `isFullyPaid`, `incomeByApartment`, `collectionColor`, `collectionName(lang)`).
- `models/settings.ts` — `payment_url`, `whatsapp_url` only (`maintenance_fee` was removed).
- `services/supabase.service.ts` — the only DB access layer; column lists are constants (`GATE_CARD_COLUMNS`, `COLLECTION_COLUMNS`).
- `services/finance.service.ts` — transactions + collections signals, `incomeFor`, `remainingFor`.
- `services/translation.service.ts` — EN/AR dictionary + `lang` signal (persisted in localStorage `lang`, RTL for `ar`). Resident UI must be bilingual; admin UI is English only.
- `components/building-plan.component.ts` — shared floor/apartment grid with per-collection ✓ badges.
- `pages/resident-view/resident.component.ts` — public page: fee summary, one progress bar per active collection, apartment modal, own gate cards.
- `pages/admin-dashboard/manage-residents.component.ts` — apartments, approvals, settings, payment collections editor, add-payment modal.
- `pages/admin-dashboard/manage-finance.component.ts` — income/expense log, auto-fills remaining amount.
- `pages/admin-dashboard/manage-gate-cards.component.ts` — cards table (embedded as the Gate Cards tab of Gate Control), assign/block/staff, CSV import/export, gate keypad codes. Pure exports: `parseGateCardsCsv`, `gateCardsToCsv`, `matchesApartmentFilter`.

## Schema (`init.sql` = fresh install; `migrations/*.sql` = one-off upgrades, already applied to prod up to 2026-12)
Tables: `apartments`, `transactions`, `resident_info_approvals`, `app_settings` (single row `id = true`), `payment_collections`, `gate_cards`, `gates`, `visitor_invitations`, `gate_access_requests`, `gate_access_logs`, storage bucket `receipts`. Migrations: `001-init-gates`, `002-gate-access-features` (merged), `2026-12-…`.
RLS: public SELECT (residents are anonymous), writes only for `authenticated` (admin). Any schema change must update `init.sql` **and** add a migration file.

## Domain rules
- **Payment collections**: max 3 slots (ids 1–3). An apartment's total income fills active collections in id order (waterfall); check N is paid when income ≥ sum of amounts 1..N. `apartments.has_paid` = fully paid across all active collections (re-synced via `syncApartmentPaymentStatus`). Colors by slot: emerald, orange, fuchsia.
- **Gate cards**: holder is an apartment **or** a staff role (`security`/`admin`), never both (DB constraint). Blocked (lost/stolen) cards have no holder (DB constraint); blocking clears holder. Residents only query `is_blocked=false AND apt_number IS NOT NULL` (staff/blocked keys never reach the public page).
- **CSV**: `card_id,holder,status`; holder = apartment, `security`, `admin` or empty; status `blocked` imports as blocked; cards already blocked in DB are skipped. Export output round-trips through import.

## Testing conventions
- Specs live next to sources (`*.spec.ts`); test-only helpers must stay inside spec files (`tsconfig.app.json` compiles all other `src/**/*.ts`).
- Component specs: mock `SupabaseService` with `{ provide: SupabaseService, useValue: { method: vi.fn() } }` + `provideRouter([])`; use real `FinanceService`/`TranslationService`.
- Zoneless async init: after `fixture.detectChanges()` do `await new Promise(r => setTimeout(r)); await fixture.whenStable(); fixture.detectChanges();`.
- Never hit the real Supabase project from tests or scripts.
