# Database (Supabase)

- `init.sql` is the single, complete schema for a fresh install (it matches production). Production already has everything in it.
- For future changes: update `init.sql` and, to upgrade the live DB, add a new idempotent `migrations/YYYY-MM-<name>.sql` (create the folder again) that the owner runs once in the Supabase SQL editor; fold it into `init.sql` and delete it afterwards. The publishable key cannot run DDL.

## Tables

`apartments`, `transactions`, `resident_info_approvals`, `app_settings` (single row `id = true`), `payment_collections`, `gate_cards`, `gates`, `visitor_invitations`, `gate_access_requests`, `gate_access_logs`; storage bucket `receipts`.

## RLS

Public SELECT where residents are anonymous; writes only for `authenticated` (admin). Server writes to admin-only tables use SECURITY DEFINER RPCs (see [GATE-SYSTEM.md](GATE-SYSTEM.md)).

## Domain rules

- **Payment collections:** max 3 slots (ids 1–3). Apartment income fills active collections in id order (waterfall); check N is paid when income ≥ sum of amounts 1..N. `apartments.has_paid` = fully paid across all active collections (`syncApartmentPaymentStatus`).
- **Gate cards:** holder is an apartment **or** staff role (`security`/`admin`), never both. Blocked cards have no holder. Residents only see `is_blocked=false AND apt_number IS NOT NULL`. CSV format `card_id,holder,status` round-trips.
- Card id = 10 digits zero-padded; apartment = 3 digits; `generateBuildingLayout()` returns 67 apartments.
