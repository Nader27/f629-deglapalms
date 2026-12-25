-- 1. Apartments / Residents Table
CREATE TABLE apartments (
  apt_number VARCHAR(10) PRIMARY KEY, -- e.g. '101', '305', '414'
  floor VARCHAR(20) NOT NULL,
  block VARCHAR(20) NOT NULL,
  resident_name VARCHAR(100) DEFAULT '',
  resident_phone VARCHAR(20) DEFAULT '',
  owner_name VARCHAR(100) DEFAULT '',
  owner_phone VARCHAR(20) DEFAULT '',
  is_rented BOOLEAN DEFAULT FALSE,
  has_paid BOOLEAN DEFAULT FALSE,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE apartments ADD CONSTRAINT apartments_apt_number_three_digits CHECK (apt_number ~ '^[0-9]{3}$');

-- 2. Financial Transactions & Receipts (Money in Building Box)
CREATE TABLE transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type VARCHAR(10) CHECK (type IN ('income', 'expense')), -- 'income' (maintenance) or 'expense' (repairs/bills)
  amount DECIMAL(10, 2) NOT NULL,
  title VARCHAR(255) NOT NULL, -- e.g. "Elevator Repair", "Oct Maintenance 101"
  apt_number VARCHAR(10) REFERENCES apartments(apt_number) ON DELETE SET NULL,
  receipt_url TEXT, -- Link to uploaded receipt image
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- 3. Row Level Security (RLS) Policies
ALTER TABLE apartments ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

-- Allow ANYONE (Residents) to READ
CREATE POLICY "Public Read Apartments" ON apartments FOR SELECT USING (true);
CREATE POLICY "Public Read Transactions" ON transactions FOR SELECT USING (true);

-- Allow ONLY LOGGED-IN ADMINS to INSERT, UPDATE, DELETE
CREATE POLICY "Admin Full Access Apartments" ON apartments FOR ALL USING (auth.role() = 'authenticated');

-- 1b. Resident-submitted information waits here until an admin reviews it.
CREATE TABLE resident_info_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  apt_number VARCHAR(10) NOT NULL UNIQUE REFERENCES apartments(apt_number) ON DELETE CASCADE,
  resident_name VARCHAR(100) DEFAULT '',
  resident_phone VARCHAR(20) DEFAULT '',
  owner_name VARCHAR(100) DEFAULT '',
  owner_phone VARCHAR(20) DEFAULT '',
  is_rented BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE resident_info_approvals ENABLE ROW LEVEL SECURITY;

-- Residents can submit or replace a pending request, but cannot read apartment requests.
CREATE POLICY "Public Submit Resident Info Approval" ON resident_info_approvals
  FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Replace Resident Info Approval" ON resident_info_approvals
  FOR UPDATE USING (true) WITH CHECK (true);

-- Only authenticated admins can review and remove requests.
CREATE POLICY "Admin Read Resident Info Approvals" ON resident_info_approvals
  FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "Admin Delete Resident Info Approvals" ON resident_info_approvals
  FOR DELETE USING (auth.role() = 'authenticated');
CREATE POLICY "Admin Full Access Transactions" ON transactions FOR ALL USING (auth.role() = 'authenticated');

-- 4. App Settings (single row: payment link + WhatsApp group link, admin-configurable)
CREATE TABLE app_settings (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id), -- forces exactly one row
  payment_url TEXT,
  whatsapp_url TEXT,
  gate_access_timeout_minutes INTEGER NOT NULL DEFAULT 30 CHECK (gate_access_timeout_minutes BETWEEN 1 AND 1440),
  gate_support_whatsapp TEXT -- phone number (international, digits) or full WhatsApp link
);

ALTER TABLE app_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public Read Settings" ON app_settings FOR SELECT USING (true);
CREATE POLICY "Admin Full Access Settings" ON app_settings FOR ALL USING (auth.role() = 'authenticated');

INSERT INTO app_settings (id, payment_url, whatsapp_url) VALUES (true, NULL, NULL);

-- 4b. Payment collections (up to 3 amounts collected per apartment, e.g. Gate then Cameras).
-- Apartment income fills collections in slot order; check N is earned once income covers slots 1..N.
CREATE TABLE payment_collections (
  id SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 3),
  name_en VARCHAR(100) NOT NULL,
  name_ar VARCHAR(100) NOT NULL,
  amount DECIMAL(10, 2) NOT NULL CHECK (amount >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE payment_collections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Public Read Payment Collections" ON payment_collections FOR SELECT USING (true);
CREATE POLICY "Admin Full Access Payment Collections" ON payment_collections FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

INSERT INTO payment_collections (id, name_en, name_ar, amount) VALUES
  (1, 'Gate', 'البوابة', 2000),
  (2, 'Building Cameras', 'كاميرات المبنى', 1000);

-- 5. Gate cards (RFID card assignments). A card is held by an apartment OR a staff role (security/admin) or is unassigned
--    when both are NULL; blocked = lost/stolen and never assigned.
CREATE TABLE gate_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id VARCHAR(50) UNIQUE NOT NULL,
  apt_number VARCHAR(10) REFERENCES apartments(apt_number) ON DELETE SET NULL,
  staff_role VARCHAR(20) CHECK (staff_role IN ('security', 'admin')),
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE gate_cards ADD CONSTRAINT gate_cards_numeric_id CHECK (card_id ~ '^[0-9]{10}$');
ALTER TABLE gate_cards ADD CONSTRAINT gate_cards_single_holder CHECK (apt_number IS NULL OR staff_role IS NULL);
ALTER TABLE gate_cards ADD CONSTRAINT gate_cards_blocked_unassigned CHECK (NOT is_blocked OR (apt_number IS NULL AND staff_role IS NULL));
CREATE UNIQUE INDEX gate_cards_card_id_unique ON gate_cards(card_id);

ALTER TABLE gate_cards ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Public Read Gate Cards" ON gate_cards FOR SELECT USING (true);
CREATE POLICY "Admin Full Access Gate Cards" ON gate_cards FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- 6. Storage bucket for uploaded receipt/screenshot images (used by supabase.service.ts uploadReceipt())
INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public Read Receipt Images" ON storage.objects
  FOR SELECT USING (bucket_id = 'receipts');

CREATE POLICY "Admin Upload Receipt Images" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'receipts' AND auth.role() = 'authenticated');

CREATE POLICY "Admin Manage Receipt Images" ON storage.objects
  FOR UPDATE USING (bucket_id = 'receipts' AND auth.role() = 'authenticated');

CREATE POLICY "Admin Delete Receipt Images" ON storage.objects
  FOR DELETE USING (bucket_id = 'receipts' AND auth.role() = 'authenticated');

-- ============================================================================
-- 7. Gate access system (final state; matches production)
-- ============================================================================
-- Gate ids are random UUIDs; QR codes point at /gate/<uuid>. Device webhooks live in env vars (GATE_DEVICE_CONFIG).
ALTER TABLE app_settings
  ADD COLUMN gate_access_timeout_minutes INTEGER NOT NULL DEFAULT 30 CHECK (gate_access_timeout_minutes BETWEEN 1 AND 1440),
  ADD COLUMN gate_support_whatsapp TEXT;

CREATE TABLE public.gates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.gates (name) VALUES ('Front Gate'), ('Back Gate') ON CONFLICT (name) DO NOTHING;

-- Visitor invitations: residents file a pending request, the admin approves it and a PIN is set.
CREATE TABLE public.visitor_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  apartment_number INTEGER NOT NULL,
  visitor_name TEXT NOT NULL,
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  pin_code TEXT UNIQUE,
  date_from TIMESTAMPTZ NOT NULL,
  date_to TIMESTAMPTZ NOT NULL,
  max_entries INTEGER NOT NULL,
  entries_used INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID,
  reviewed_by_email TEXT,
  decline_reason TEXT,
  CONSTRAINT pin_format CHECK (pin_code IS NULL OR pin_code ~ '^\d{6}$'),
  CONSTRAINT valid_dates CHECK (date_to >= date_from),
  CONSTRAINT valid_entries CHECK (max_entries > 0),
  CONSTRAINT entries_not_exceeded CHECK (entries_used <= max_entries),
  CONSTRAINT valid_apartment CHECK (apartment_number >= 1 AND apartment_number <= 999),
  CONSTRAINT pin_required_when_approved CHECK (status != 'approved' OR pin_code IS NOT NULL)
);

CREATE INDEX idx_visitor_invitations_pin_code ON public.visitor_invitations(pin_code);
CREATE INDEX idx_visitor_invitations_status ON public.visitor_invitations(status);
CREATE INDEX idx_visitor_invitations_gate_id ON public.visitor_invitations(gate_id);
CREATE INDEX idx_visitor_invitations_apartment ON public.visitor_invitations(apartment_number);
CREATE INDEX idx_visitor_invitations_date_from ON public.visitor_invitations(date_from);
CREATE INDEX idx_visitor_invitations_created_at ON public.visitor_invitations(created_at DESC);

-- Audit trail of every gate attempt.
CREATE TABLE public.gate_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  source_id UUID REFERENCES public.visitor_invitations(id) ON DELETE SET NULL,
  apartment_number INTEGER,
  visitor_name TEXT,
  pin_code TEXT,
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  success BOOLEAN NOT NULL,
  error_message TEXT,
  error_code TEXT,
  ip_address INET,
  access_type TEXT CHECK (access_type IN ('pin', 'request', 'admin')),
  granted_by TEXT,
  CONSTRAINT valid_apartment CHECK (apartment_number IS NULL OR (apartment_number >= 1 AND apartment_number <= 999))
);

CREATE INDEX idx_gate_access_logs_gate_id ON public.gate_access_logs(gate_id);
CREATE INDEX idx_gate_access_logs_accessed_at ON public.gate_access_logs(accessed_at DESC);
CREATE INDEX idx_gate_access_logs_success ON public.gate_access_logs(success);
CREATE INDEX idx_gate_access_logs_error_code ON public.gate_access_logs(error_code);

-- Visitor at the gate asks the admin to open it.
CREATE TABLE public.gate_access_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 minutes'),
  decided_at TIMESTAMPTZ,
  decided_by UUID,
  decided_by_email TEXT
);

CREATE INDEX idx_gate_access_requests_status_expires ON public.gate_access_requests(status, expires_at);

-- The expiry is stamped by the database so anonymous visitors cannot choose their own.
CREATE FUNCTION public.set_gate_access_request_expiry()
RETURNS TRIGGER AS $$
DECLARE
  minutes INTEGER;
BEGIN
  SELECT gate_access_timeout_minutes INTO minutes FROM public.app_settings WHERE id = true;
  NEW.expires_at := NOW() + make_interval(mins => COALESCE(minutes, 30));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER gate_access_requests_set_expiry
  BEFORE INSERT ON public.gate_access_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_gate_access_request_expiry();

CREATE TABLE public.admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('visitor_request', 'resident_info')),
  related_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  CONSTRAINT unique_notification UNIQUE (admin_id, notification_type, related_id)
);

CREATE INDEX idx_admin_notifications_admin_id ON public.admin_notifications(admin_id);
CREATE INDEX idx_admin_notifications_read_at ON public.admin_notifications(read_at);

-- RLS
ALTER TABLE public.gates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visitor_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gate_access_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gate_access_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gates_public_read" ON public.gates FOR SELECT USING (true);

CREATE POLICY "visitor_invitations_public_read" ON public.visitor_invitations
  FOR SELECT USING (status = 'approved' AND date_from <= NOW() AND NOW() <= date_to);

-- Residents are anonymous: they may only file a pending request (no PIN, no usage, not reviewed).
CREATE POLICY "visitor_invitations_public_insert" ON public.visitor_invitations
  FOR INSERT WITH CHECK (status = 'pending' AND pin_code IS NULL AND entries_used = 0 AND reviewed_by IS NULL AND reviewed_at IS NULL);

CREATE POLICY "visitor_invitations_admin_all" ON public.visitor_invitations
  FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "gate_access_logs_authenticated_read" ON public.gate_access_logs
  FOR SELECT USING (auth.role() = 'authenticated');
CREATE POLICY "gate_access_logs_authenticated_insert" ON public.gate_access_logs
  FOR INSERT WITH CHECK (auth.role() = 'authenticated');

-- Visitors are anonymous: they may create a pending request and read its status by id; only the admin decides.
CREATE POLICY "gate_access_requests_public_insert" ON public.gate_access_requests
  FOR INSERT WITH CHECK (status = 'pending');
CREATE POLICY "gate_access_requests_public_read" ON public.gate_access_requests
  FOR SELECT USING (true);
CREATE POLICY "gate_access_requests_admin_update" ON public.gate_access_requests
  FOR UPDATE USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');
CREATE POLICY "gate_access_requests_admin_delete" ON public.gate_access_requests
  FOR DELETE USING (auth.role() = 'authenticated');

CREATE POLICY "admin_notifications_own" ON public.admin_notifications
  FOR ALL USING (admin_id = auth.uid()) WITH CHECK (admin_id = auth.uid());

-- Realtime: lets the admin dashboard get notified of new requests.
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.gate_access_requests;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- RPCs: the gate API runs with the anon key, so writes to admin-only data go through SECURITY DEFINER functions.
-- Atomically bump a PIN's usage; returns the new entries_used, or NULL when the invitation is not usable.
CREATE FUNCTION public.consume_visitor_invitation(p_id UUID)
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

CREATE FUNCTION public.log_gate_access(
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

-- Lets the gate API report "expired" instead of "invalid" (RLS hides out-of-window invitations from anon).
CREATE FUNCTION public.find_approved_invitation_by_pin(p_pin TEXT)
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

-- Brute-force guard for the PIN endpoint: blocked after 5 failures from one IP or 20 against one gate in 15 minutes.
CREATE FUNCTION public.pin_attempts_blocked(p_gate_id UUID, p_ip TEXT, p_minutes INTEGER DEFAULT 15)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COUNT(*) FILTER (WHERE p_ip ~ '^[0-9a-fA-F:.]+$' AND l.ip_address = p_ip::INET) >= 5
    OR COUNT(*) FILTER (WHERE l.gate_id = p_gate_id) >= 20
  FROM public.gate_access_logs l
  WHERE l.success = false
    AND l.access_type IS NULL
    AND l.error_code IN ('INVALID_PIN', 'INVALID_PIN_FORMAT', 'WRONG_GATE', 'EXPIRED', 'EXHAUSTED')
    AND l.accessed_at > NOW() - make_interval(mins => p_minutes);
$$;

REVOKE ALL ON FUNCTION public.pin_attempts_blocked(UUID, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pin_attempts_blocked(UUID, TEXT, INTEGER) TO anon, authenticated;

-- Anonymous spam guards (admins are exempt).
CREATE FUNCTION public.limit_anonymous_gate_requests()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), 'anon') = 'authenticated' THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.gate_access_requests
             WHERE gate_id = NEW.gate_id AND status = 'pending' AND created_at > NOW() - INTERVAL '2 minutes') THEN
    RAISE EXCEPTION 'A request for this gate is already pending' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT COUNT(*) FROM public.gate_access_requests WHERE created_at > NOW() - INTERVAL '1 hour') >= 30 THEN
    RAISE EXCEPTION 'Too many requests, try again later' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER gate_access_requests_limit
  BEFORE INSERT ON public.gate_access_requests
  FOR EACH ROW EXECUTE FUNCTION public.limit_anonymous_gate_requests();

CREATE FUNCTION public.limit_anonymous_invitations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), 'anon') = 'authenticated' THEN RETURN NEW; END IF;
  IF char_length(NEW.visitor_name) > 80 OR char_length(btrim(NEW.visitor_name)) < 2 THEN
    RAISE EXCEPTION 'Invalid visitor name' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.max_entries > 50 OR NEW.date_to - NEW.date_from > INTERVAL '31 days' THEN
    RAISE EXCEPTION 'Invitation limits exceeded' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT COUNT(*) FROM public.visitor_invitations
      WHERE apartment_number = NEW.apartment_number AND status = 'pending') >= 5 THEN
    RAISE EXCEPTION 'Too many pending invitations for this apartment' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT COUNT(*) FROM public.visitor_invitations WHERE created_at > NOW() - INTERVAL '1 hour') >= 60 THEN
    RAISE EXCEPTION 'Too many requests, try again later' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER visitor_invitations_limit
  BEFORE INSERT ON public.visitor_invitations
  FOR EACH ROW EXECUTE FUNCTION public.limit_anonymous_invitations();

-- 8. Web Push (admin device subscriptions)
-- Web Push: admin device subscriptions + the lookup the server uses to notify them.
CREATE TABLE public.push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage push subscriptions" ON public.push_subscriptions
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- The server runs with the anon key, so it can only read subscriptions while a fresh pending request exists.
-- p_ref is the row id for 'access' / 'visitors' and the apartment number for 'residents'.
CREATE FUNCTION public.list_push_subscriptions(p_kind TEXT, p_ref TEXT)
RETURNS TABLE (endpoint TEXT, p256dh TEXT, auth TEXT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.endpoint, s.p256dh, s.auth
  FROM public.push_subscriptions s
  WHERE CASE p_kind
    WHEN 'access' THEN EXISTS (
      SELECT 1 FROM public.gate_access_requests r
      WHERE r.id::text = p_ref AND r.status = 'pending' AND r.created_at > NOW() - INTERVAL '10 minutes')
    WHEN 'visitors' THEN EXISTS (
      SELECT 1 FROM public.visitor_invitations v
      WHERE v.id::text = p_ref AND v.status = 'pending' AND v.created_at > NOW() - INTERVAL '10 minutes')
    WHEN 'residents' THEN EXISTS (
      SELECT 1 FROM public.resident_info_approvals a
      WHERE a.apt_number = p_ref AND a.created_at > NOW() - INTERVAL '10 minutes')
    ELSE FALSE
  END;
$$;

REVOKE ALL ON FUNCTION public.list_push_subscriptions(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_push_subscriptions(TEXT, TEXT) TO anon, authenticated;

-- Lets the server drop subscriptions the push service reports as gone (HTTP 404/410).
CREATE FUNCTION public.delete_push_subscription(p_endpoint TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.push_subscriptions WHERE endpoint = p_endpoint;
$$;

REVOKE ALL ON FUNCTION public.delete_push_subscription(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_push_subscription(TEXT) TO anon, authenticated;

