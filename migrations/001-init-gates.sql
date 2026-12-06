-- Phase 1: Gate Access Control System - Database Schema
-- Create all tables for visitor access invitations, PINs, and audit logging
-- Gate UUIDs are seeded here (immutable - never change via UI)

-- ============================================================================
-- Gates Table (Seeded - Immutable)
-- ============================================================================
-- Gate UUIDs are fixed and committed to version control
-- Physical QR codes on gates hardcode these UUIDs
-- Never change these values or all printed QR codes become invalid

CREATE TABLE IF NOT EXISTS public.gates (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL UNIQUE CHECK (name IN ('Front Gate', 'Back Gate')),
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed gates with fixed UUIDs (immutable)
-- These UUIDs are hardcoded in QR codes on the physical gates
INSERT INTO public.gates (id, name, description, created_at, updated_at) 
VALUES 
  ('550e8400-e29b-41d4-a716-446655440000', 'Front Gate', 'Main entrance gate', NOW(), NOW()),
  ('550e8400-e29b-41d4-a716-446655440001', 'Back Gate', 'Service/emergency gate', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- Visitor Access Requests Table (Pre-Approval Stage)
-- ============================================================================
-- Residents fill a form requesting visitor access
-- Admin reviews and approves/declines, which creates an invitation + PIN

CREATE TABLE IF NOT EXISTS public.visitor_access_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  apartment_number INTEGER NOT NULL,
  visitor_name TEXT NOT NULL,
  visitor_phone TEXT,
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  date_from DATE NOT NULL,
  date_to DATE NOT NULL,
  max_entries INTEGER NOT NULL,
  request_reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID,
  decline_reason TEXT,
  
  CONSTRAINT valid_dates CHECK (date_to >= date_from),
  CONSTRAINT valid_entries CHECK (max_entries > 0),
  CONSTRAINT valid_apartment CHECK (apartment_number >= 1 AND apartment_number <= 67)
);

CREATE INDEX idx_visitor_access_requests_status ON public.visitor_access_requests(status);
CREATE INDEX idx_visitor_access_requests_apartment ON public.visitor_access_requests(apartment_number);
CREATE INDEX idx_visitor_access_requests_created_at ON public.visitor_access_requests(created_at DESC);
CREATE INDEX idx_visitor_access_requests_gate_id ON public.visitor_access_requests(gate_id);

-- ============================================================================
-- Visitor Invitations Table (Post-Approval Stage)
-- ============================================================================
-- Created when admin approves a visitor access request
-- Contains the 6-digit PIN that the visitor will use

CREATE TABLE IF NOT EXISTS public.visitor_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  apartment_number INTEGER NOT NULL,
  visitor_name TEXT NOT NULL,
  visitor_phone TEXT,
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  pin_code TEXT NOT NULL UNIQUE,
  date_from DATE NOT NULL,
  date_to DATE NOT NULL,
  max_entries INTEGER NOT NULL,
  entries_used INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'exhausted', 'declined')),
  access_request_id UUID REFERENCES public.visitor_access_requests(id) ON DELETE SET NULL,
  
  CONSTRAINT pin_format CHECK (pin_code ~ '^\d{6}$'),
  CONSTRAINT valid_dates CHECK (date_to >= date_from),
  CONSTRAINT valid_entries CHECK (max_entries > 0),
  CONSTRAINT entries_not_exceeded CHECK (entries_used <= max_entries),
  CONSTRAINT valid_apartment CHECK (apartment_number >= 1 AND apartment_number <= 67)
);

CREATE INDEX idx_visitor_invitations_pin_code ON public.visitor_invitations(pin_code);
CREATE INDEX idx_visitor_invitations_status ON public.visitor_invitations(status);
CREATE INDEX idx_visitor_invitations_gate_id ON public.visitor_invitations(gate_id);
CREATE INDEX idx_visitor_invitations_apartment ON public.visitor_invitations(apartment_number);
CREATE INDEX idx_visitor_invitations_date_from ON public.visitor_invitations(date_from);
CREATE INDEX idx_visitor_invitations_created_at ON public.visitor_invitations(created_at DESC);

-- ============================================================================
-- Gate PINs Table (Pre-Defined PINs)
-- ============================================================================
-- Admin can create pre-defined 6-digit PINs for specific gates
-- Used for direct access without an invitation (e.g., maintenance staff)

CREATE TABLE IF NOT EXISTS public.gate_pins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  pin_code TEXT NOT NULL UNIQUE,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  max_uses INTEGER DEFAULT NULL, -- NULL = unlimited
  times_used INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'exhausted', 'revoked')),
  description TEXT,
  
  CONSTRAINT pin_format CHECK (pin_code ~ '^\d{6}$'),
  CONSTRAINT valid_uses CHECK (max_uses IS NULL OR max_uses > 0),
  CONSTRAINT uses_not_exceeded CHECK (times_used <= COALESCE(max_uses, times_used))
);

CREATE INDEX idx_gate_pins_pin_code ON public.gate_pins(pin_code);
CREATE INDEX idx_gate_pins_status ON public.gate_pins(status);
CREATE INDEX idx_gate_pins_gate_id ON public.gate_pins(gate_id);
CREATE INDEX idx_gate_pins_expires_at ON public.gate_pins(expires_at);

-- ============================================================================
-- Gate Devices Table (Device Configuration)
-- ============================================================================
-- Maps each gate to its physical device (Shelly, eWeLink, etc.)
-- Device auth keys stored in Supabase Secrets vault (never in .env)

CREATE TABLE IF NOT EXISTS public.gate_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL UNIQUE REFERENCES public.gates(id) ON DELETE CASCADE,
  device_type TEXT NOT NULL CHECK (device_type IN ('shelly', 'ewelink', 'tailscale', 'mock')),
  device_id TEXT,
  region TEXT,
  inching_duration_ms INTEGER NOT NULL DEFAULT 1000,
  config_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  CONSTRAINT valid_duration CHECK (inching_duration_ms > 0 AND inching_duration_ms <= 5000)
);

CREATE INDEX idx_gate_devices_device_type ON public.gate_devices(device_type);

-- ============================================================================
-- Gate Access Logs Table (Audit Trail)
-- ============================================================================
-- Log every access attempt (successful or failed) for security and debugging

CREATE TABLE IF NOT EXISTS public.gate_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  access_type TEXT NOT NULL CHECK (access_type IN ('direct_pin', 'invitation')),
  source_id UUID, -- visitor_invitations.id or gate_pins.id
  apartment_number INTEGER,
  visitor_name TEXT,
  pin_code TEXT, -- last 2 digits only or hash for security
  accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  success BOOLEAN NOT NULL,
  error_message TEXT,
  error_code TEXT CHECK (
    error_code IN (
      'INVALID_PIN', 
      'EXPIRED', 
      'EXHAUSTED', 
      'WRONG_GATE', 
      'RATE_LIMIT',
      'DEVICE_ERROR',
      'UNKNOWN'
    )
  ),
  ip_address INET,
  
  CONSTRAINT valid_apartment CHECK (apartment_number IS NULL OR (apartment_number >= 1 AND apartment_number <= 67))
);

CREATE INDEX idx_gate_access_logs_gate_id ON public.gate_access_logs(gate_id);
CREATE INDEX idx_gate_access_logs_accessed_at ON public.gate_access_logs(accessed_at DESC);
CREATE INDEX idx_gate_access_logs_success ON public.gate_access_logs(success);
CREATE INDEX idx_gate_access_logs_error_code ON public.gate_access_logs(error_code);

-- ============================================================================
-- QR Code Metadata Table (Optional - for tracking)
-- ============================================================================
-- Stores metadata about QR codes generated for gates
-- QR code content is deterministic: https://app.com/gate?id=<gate_uuid>

CREATE TABLE IF NOT EXISTS public.gate_qr_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL UNIQUE REFERENCES public.gates(id) ON DELETE CASCADE,
  qr_url TEXT NOT NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  regenerated_at TIMESTAMPTZ,
  print_count INTEGER NOT NULL DEFAULT 0,
  last_printed_at TIMESTAMPTZ,
  
  CONSTRAINT valid_url CHECK (qr_url LIKE 'https://%/gate?id=%')
);

-- ============================================================================
-- Admin Notifications Table (Real-Time)
-- ============================================================================
-- Tracks which admins have been notified of pending requests
-- Used to show notification badge in admin dashboard

CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL,
  request_id UUID NOT NULL REFERENCES public.visitor_access_requests(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  
  CONSTRAINT unique_notification UNIQUE (admin_id, request_id)
);

CREATE INDEX idx_admin_notifications_admin_id ON public.admin_notifications(admin_id);
CREATE INDEX idx_admin_notifications_read_at ON public.admin_notifications(read_at);

-- ============================================================================
-- Row Level Security (RLS) Policies
-- ============================================================================

-- Gates: Public read (anyone can query gate details)
ALTER TABLE public.gates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gates_public_read" ON public.gates
  FOR SELECT
  USING (true);

-- Visitor Invitations: Public read if valid and not expired
ALTER TABLE public.visitor_invitations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "visitor_invitations_public_read" ON public.visitor_invitations
  FOR SELECT
  USING (
    -- Allow read if invitation is active and date range is current
    status = 'active' 
    AND date_from <= CURRENT_DATE 
    AND CURRENT_DATE <= date_to
  );

CREATE POLICY "visitor_invitations_admin_all" ON public.visitor_invitations
  FOR ALL
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

-- Gate PINs: Authenticated users only (accessed via backend edge functions)
ALTER TABLE public.gate_pins ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gate_pins_authenticated_only" ON public.gate_pins
  FOR SELECT
  USING (auth.role() = 'authenticated');

-- Visitor Access Requests: Authenticated only
ALTER TABLE public.visitor_access_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "visitor_access_requests_authenticated" ON public.visitor_access_requests
  FOR ALL
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

-- Gate Devices: Authenticated only (sensitive device config)
ALTER TABLE public.gate_devices ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gate_devices_authenticated_only" ON public.gate_devices
  FOR SELECT
  USING (auth.role() = 'authenticated');

-- Access Logs: Authenticated only (admin audit trail)
ALTER TABLE public.gate_access_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gate_access_logs_authenticated_read" ON public.gate_access_logs
  FOR SELECT
  USING (auth.role() = 'authenticated');

CREATE POLICY "gate_access_logs_authenticated_insert" ON public.gate_access_logs
  FOR INSERT
  WITH CHECK (auth.role() = 'authenticated');

-- QR Code Metadata: Authenticated only
ALTER TABLE public.gate_qr_codes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gate_qr_codes_authenticated" ON public.gate_qr_codes
  FOR ALL
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

-- Admin Notifications: User can see their own notifications
ALTER TABLE public.admin_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin_notifications_own" ON public.admin_notifications
  FOR ALL
  USING (admin_id = auth.uid())
  WITH CHECK (admin_id = auth.uid());

-- ============================================================================
-- Verification Queries (Run After Migration)
-- ============================================================================
-- SELECT * FROM public.gates;
-- SELECT * FROM public.visitor_access_requests;
-- SELECT * FROM public.visitor_invitations;
-- SELECT * FROM public.gate_pins;
-- SELECT * FROM public.gate_devices;
-- SELECT * FROM public.gate_access_logs;
-- SELECT * FROM public.gate_qr_codes;
-- SELECT * FROM public.admin_notifications;
