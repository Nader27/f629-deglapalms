-- Gate access features on top of 001-init-gates.sql (already applied to production; safe to re-run):
--   1. Gate access requests (visitor at the gate asks the admin to open it) + configurable timeout
--   2. Visitor invitation validity window as TIMESTAMPTZ, public read/insert policies
--   3. Gate support WhatsApp setting
--   4. Atomic PIN usage counter (consume_visitor_invitation)
--   5. Audit trail (log_gate_access, access_type / granted_by, reviewer emails)
--   6. PIN lookup that also sees expired invitations (find_approved_invitation_by_pin)

-- ============================================================================
-- 1. Gate access requests
-- ============================================================================
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS gate_access_timeout_minutes INTEGER NOT NULL DEFAULT 30
  CHECK (gate_access_timeout_minutes BETWEEN 1 AND 1440);

CREATE TABLE IF NOT EXISTS public.gate_access_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes'),
  decided_at TIMESTAMPTZ,
  decided_by UUID,
  decided_by_email TEXT
);

CREATE INDEX IF NOT EXISTS idx_gate_access_requests_status_expires ON public.gate_access_requests(status, expires_at);

-- The expiry is stamped by the database so anonymous visitors cannot choose their own.
CREATE OR REPLACE FUNCTION public.set_gate_access_request_expiry()
RETURNS TRIGGER AS $$
DECLARE
  minutes INTEGER;
BEGIN
  SELECT gate_access_timeout_minutes INTO minutes FROM public.app_settings WHERE id = true;
  NEW.expires_at := NOW() + make_interval(mins => COALESCE(minutes, 30));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER gate_access_requests_set_expiry
  BEFORE INSERT ON public.gate_access_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_gate_access_request_expiry();

ALTER TABLE public.gate_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "gate_access_requests_public_insert" ON public.gate_access_requests;
DROP POLICY IF EXISTS "gate_access_requests_public_read" ON public.gate_access_requests;
DROP POLICY IF EXISTS "gate_access_requests_admin_update" ON public.gate_access_requests;
DROP POLICY IF EXISTS "gate_access_requests_admin_delete" ON public.gate_access_requests;

-- Visitors are anonymous: they may create a pending request and read its status by id.
CREATE POLICY "gate_access_requests_public_insert" ON public.gate_access_requests
  FOR INSERT
  WITH CHECK (status = 'pending');

CREATE POLICY "gate_access_requests_public_read" ON public.gate_access_requests
  FOR SELECT
  USING (true);

-- Only the admin can approve or decline.
CREATE POLICY "gate_access_requests_admin_update" ON public.gate_access_requests
  FOR UPDATE
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "gate_access_requests_admin_delete" ON public.gate_access_requests
  FOR DELETE
  USING (auth.role() = 'authenticated');

-- Realtime: lets the admin dashboard get notified of new requests.
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.gate_access_requests;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- 2. Visitor invitations: validity window (date + time) and policies
-- ============================================================================
-- Apartments are numbered by floor (001-015, 101-116, ... 411-414), not 1-67.
ALTER TABLE public.visitor_invitations DROP CONSTRAINT IF EXISTS valid_apartment;
ALTER TABLE public.visitor_invitations ADD CONSTRAINT valid_apartment CHECK (apartment_number >= 1 AND apartment_number <= 999);

-- Who approved the PIN (admin email, shown in the audit log)
ALTER TABLE public.visitor_invitations ADD COLUMN IF NOT EXISTS reviewed_by_email TEXT;

DROP POLICY IF EXISTS "visitor_invitations_public_read" ON public.visitor_invitations;

DO $$
BEGIN
  IF (SELECT data_type FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'visitor_invitations' AND column_name = 'date_from') = 'date' THEN
    ALTER TABLE public.visitor_invitations
      ALTER COLUMN date_from TYPE TIMESTAMPTZ USING date_from::timestamptz,
      ALTER COLUMN date_to TYPE TIMESTAMPTZ USING (date_to + 1)::timestamptz - INTERVAL '1 second';
  END IF;
END $$;

CREATE POLICY "visitor_invitations_public_read" ON public.visitor_invitations
  FOR SELECT
  USING (
    status = 'approved'
    AND date_from <= NOW()
    AND NOW() <= date_to
  );

-- Residents are anonymous: they may only file a pending request (no PIN, no usage, not reviewed).
DROP POLICY IF EXISTS "visitor_invitations_public_insert" ON public.visitor_invitations;
CREATE POLICY "visitor_invitations_public_insert" ON public.visitor_invitations
  FOR INSERT
  WITH CHECK (
    status = 'pending'
    AND pin_code IS NULL
    AND entries_used = 0
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
  );

-- ============================================================================
-- 3. Gate page "WhatsApp Support" button target, editable in Gate Settings
-- ============================================================================
ALTER TABLE public.app_settings ADD COLUMN IF NOT EXISTS gate_support_whatsapp TEXT;

-- ============================================================================
-- 4. Atomic PIN usage counter
-- ============================================================================
-- SECURITY DEFINER: gate openings come from anonymous visitors, who have no UPDATE rights on the table.
-- Returns the new entries_used, or NULL when the invitation is not usable.
CREATE OR REPLACE FUNCTION public.consume_visitor_invitation(p_id UUID)
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.visitor_invitations
  SET entries_used = entries_used + 1
  WHERE id = p_id
    AND status = 'approved'
    AND entries_used < max_entries
    AND NOW() BETWEEN date_from AND date_to
  RETURNING entries_used;
$$;

REVOKE ALL ON FUNCTION public.consume_visitor_invitation(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_visitor_invitation(UUID) TO anon, authenticated;

-- ============================================================================
-- 5. Audit trail
-- ============================================================================
-- Server-side codes beyond the original list (e.g. RATE_LIMITED, SERVER_ERROR) must be accepted, and apartments go up to 999.
ALTER TABLE public.gate_access_logs DROP CONSTRAINT IF EXISTS gate_access_logs_error_code_check;
ALTER TABLE public.gate_access_logs DROP CONSTRAINT IF EXISTS valid_apartment;
ALTER TABLE public.gate_access_logs
  ADD CONSTRAINT valid_apartment CHECK (apartment_number IS NULL OR (apartment_number >= 1 AND apartment_number <= 999));

ALTER TABLE public.gate_access_logs
  ADD COLUMN IF NOT EXISTS access_type TEXT CHECK (access_type IN ('pin', 'request', 'admin')),
  ADD COLUMN IF NOT EXISTS granted_by TEXT;

-- SECURITY DEFINER: gate openings come from anonymous visitors, who cannot INSERT into the admin-only log table.
CREATE OR REPLACE FUNCTION public.log_gate_access(
  p_gate_id UUID,
  p_success BOOLEAN,
  p_access_type TEXT DEFAULT NULL,
  p_source_id UUID DEFAULT NULL,
  p_apartment_number INTEGER DEFAULT NULL,
  p_visitor_name TEXT DEFAULT NULL,
  p_pin_code TEXT DEFAULT NULL,
  p_error_code TEXT DEFAULT NULL,
  p_error_message TEXT DEFAULT NULL,
  p_ip_address TEXT DEFAULT NULL,
  p_granted_by TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.gate_access_logs (
    gate_id, source_id, apartment_number, visitor_name, pin_code, success,
    error_code, error_message, ip_address, access_type, granted_by
  ) VALUES (
    p_gate_id, p_source_id, p_apartment_number, LEFT(p_visitor_name, 200), LEFT(p_pin_code, 16), p_success,
    LEFT(p_error_code, 50), LEFT(p_error_message, 300),
    CASE WHEN p_ip_address ~ '^[0-9a-fA-F:.]+$' THEN p_ip_address::INET END,
    p_access_type, LEFT(p_granted_by, 200)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.log_gate_access(UUID, BOOLEAN, TEXT, UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_gate_access(UUID, BOOLEAN, TEXT, UUID, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 6. PIN lookup that also sees expired / not-yet-valid invitations
-- ============================================================================
-- RLS only exposes approved invitations inside their window to anon; this lets the gate API say "expired" instead of "invalid".
CREATE OR REPLACE FUNCTION public.find_approved_invitation_by_pin(p_pin TEXT)
RETURNS TABLE (
  id UUID,
  apartment_number INTEGER,
  visitor_name TEXT,
  gate_id UUID,
  pin_code TEXT,
  date_from TIMESTAMPTZ,
  date_to TIMESTAMPTZ,
  max_entries INTEGER,
  entries_used INTEGER
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT v.id, v.apartment_number, v.visitor_name, v.gate_id, v.pin_code,
         v.date_from, v.date_to, v.max_entries, v.entries_used
  FROM public.visitor_invitations v
  WHERE v.pin_code = p_pin AND v.status = 'approved'
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.find_approved_invitation_by_pin(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.find_approved_invitation_by_pin(TEXT) TO anon, authenticated;
