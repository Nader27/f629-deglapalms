-- One-off migration for existing databases created from an older init.sql.
-- Run once in the Supabase SQL editor before deploying the matching app version.

BEGIN;

-- Gate cards can be held by building staff (security/admin) instead of an apartment, never both.
ALTER TABLE gate_cards ADD COLUMN IF NOT EXISTS staff_role VARCHAR(20) CHECK (staff_role IN ('security', 'admin'));
ALTER TABLE gate_cards DROP CONSTRAINT IF EXISTS gate_cards_single_holder;
ALTER TABLE gate_cards ADD CONSTRAINT gate_cards_single_holder CHECK (apt_number IS NULL OR staff_role IS NULL);

-- Blocked (lost/stolen) gate cards are always unassigned.
ALTER TABLE gate_cards ADD COLUMN IF NOT EXISTS is_blocked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE gate_cards DROP CONSTRAINT IF EXISTS gate_cards_blocked_unassigned;
ALTER TABLE gate_cards ADD CONSTRAINT gate_cards_blocked_unassigned CHECK (NOT is_blocked OR (apt_number IS NULL AND staff_role IS NULL));

-- Up to 3 payment collections, filled in slot order from each apartment's income.
CREATE TABLE IF NOT EXISTS payment_collections (
  id SMALLINT PRIMARY KEY CHECK (id BETWEEN 1 AND 3),
  name_en VARCHAR(100) NOT NULL,
  name_ar VARCHAR(100) NOT NULL,
  amount DECIMAL(10, 2) NOT NULL CHECK (amount >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

ALTER TABLE payment_collections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Public Read Payment Collections" ON payment_collections;
DROP POLICY IF EXISTS "Admin Full Access Payment Collections" ON payment_collections;
CREATE POLICY "Public Read Payment Collections" ON payment_collections FOR SELECT USING (true);
CREATE POLICY "Admin Full Access Payment Collections" ON payment_collections FOR ALL USING (auth.role() = 'authenticated') WITH CHECK (auth.role() = 'authenticated');

-- Slot 1 keeps the already-collected Gate fee (moved out of app_settings.maintenance_fee, which is then dropped).
DO $$
DECLARE
  gate_fee DECIMAL(10, 2) := 2000;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'app_settings' AND column_name = 'maintenance_fee'
  ) THEN
    EXECUTE 'SELECT COALESCE((SELECT maintenance_fee FROM app_settings WHERE id), 2000)' INTO gate_fee;
  END IF;

  INSERT INTO payment_collections (id, name_en, name_ar, amount)
  VALUES (1, 'Gate', 'البوابة', gate_fee)
  ON CONFLICT (id) DO NOTHING;
END $$;

-- Slot 2 starts the Building Cameras collection.
INSERT INTO payment_collections (id, name_en, name_ar, amount)
VALUES (2, 'Building Cameras', 'كاميرات المبنى', 1000)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE app_settings DROP COLUMN IF EXISTS maintenance_fee;

COMMIT;
