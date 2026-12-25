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
