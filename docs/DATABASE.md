# Database (Supabase)

- `init.sql` – fresh install. `migrations/*.sql` – one-off upgrades, **all already applied to production**:
  - `001-init-gates.sql`
  - `002-gate-access-features.sql` (merged, idempotent: invitation approvals, audit log, RPCs, settings)
  - `2026-12-blocked-cards-and-payment-collections.sql`
- Any schema change must update `init.sql` (where applicable) **and** add a new migration file. The publishable key cannot run DDL; the owner runs SQL in the Supabase SQL editor.

## Tables

`apartments`, `transactions`, `resident_info_approvals`, `app_settings` (single row `id = true`), `payment_collections`, `gate_cards`, `gates`, `visitor_invitations`, `gate_access_requests`, `gate_access_logs`; storage bucket `receipts`.

## RLS

Public SELECT where residents are anonymous; writes only for `authenticated` (admin). Server writes to admin-only tables use SECURITY DEFINER RPCs (see [GATE-SYSTEM.md](GATE-SYSTEM.md)).

## Domain rules

- **Payment collections:** max 3 slots (ids 1–3). Apartment income fills active collections in id order (waterfall); check N is paid when income ≥ sum of amounts 1..N. `apartments.has_paid` = fully paid across all active collections (`syncApartmentPaymentStatus`).
- **Gate cards:** holder is an apartment **or** staff role (`security`/`admin`), never both. Blocked cards have no holder. Residents only see `is_blocked=false AND apt_number IS NOT NULL`. CSV format `card_id,holder,status` round-trips.
- Card id = 10 digits zero-padded; apartment = 3 digits; `generateBuildingLayout()` returns 67 apartments.
