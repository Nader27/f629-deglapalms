-- One-off: run in the Supabase SQL editor AFTER the Turnstile deploy works, then delete this file (already in init.sql).
-- Closes the direct anonymous inserts so forms can only be submitted through the verified server endpoints.
DROP POLICY IF EXISTS "visitor_invitations_public_insert" ON public.visitor_invitations;
DROP POLICY IF EXISTS "gate_access_requests_public_insert" ON public.gate_access_requests;
