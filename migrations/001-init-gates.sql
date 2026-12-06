-- Phase 1: Gate Access Control System - Database Schema
-- Create all tables for visitor access invitations and audit logging
-- Gate IDs are random UUIDs generated at creation
-- QR URLs are based on gate ID: /gate?id=<uuid>
-- Device configuration handled via environment variables (GATE_DEVICES_CONFIG)

-- ============================================================================
-- Gates Table (Immutable IDs)
-- ============================================================================
-- Gate IDs are randomly generated UUIDs (immutable after creation)
-- QR URLs are computed based on gate ID: /gate?id=<uuid>
-- Device configuration (Shelly, eWeLink, Tailscale, Mock) is in env vars only
-- Each apartment uses a specific gate for access

CREATE TABLE IF NOT EXISTS public.gates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed gates with random UUIDs
-- These UUIDs map to physical gates via QR codes
-- QR URL format: /gate?id=<uuid>
-- Device config: See environment variable GATE_DEVICES_CONFIG
INSERT INTO public.gates (name, created_at, updated_at) 
VALUES 
  ('Front Gate', NOW(), NOW()),
  ('Back Gate', NOW(), NOW())
ON CONFLICT (name) DO NOTHING;

-- ============================================================================
-- Visitor Invitations Table (Merged Request + Invitation)
-- ============================================================================
-- Residents fill a form requesting visitor access
-- Admin reviews and approves/declines
-- Once approved, PIN is generated and invitation is active
-- Single unified table avoids duplication
-- Privacy-conscious: no visitor_phone or request_reason stored

CREATE TABLE IF NOT EXISTS public.visitor_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  apartment_number INTEGER NOT NULL,
  visitor_name TEXT NOT NULL,
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  pin_code TEXT UNIQUE,
  date_from DATE NOT NULL,
  date_to DATE NOT NULL,
  max_entries INTEGER NOT NULL,
  entries_used INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID,
  decline_reason TEXT,
  
  CONSTRAINT pin_format CHECK (pin_code IS NULL OR pin_code ~ '^\d{6}$'),
  CONSTRAINT valid_dates CHECK (date_to >= date_from),
  CONSTRAINT valid_entries CHECK (max_entries > 0),
  CONSTRAINT entries_not_exceeded CHECK (entries_used <= max_entries),
  CONSTRAINT valid_apartment CHECK (apartment_number >= 1 AND apartment_number <= 67),
  CONSTRAINT pin_required_when_approved CHECK (status != 'approved' OR pin_code IS NOT NULL)
);

CREATE INDEX idx_visitor_invitations_pin_code ON public.visitor_invitations(pin_code);
CREATE INDEX idx_visitor_invitations_status ON public.visitor_invitations(status);
CREATE INDEX idx_visitor_invitations_gate_id ON public.visitor_invitations(gate_id);
CREATE INDEX idx_visitor_invitations_apartment ON public.visitor_invitations(apartment_number);
CREATE INDEX idx_visitor_invitations_date_from ON public.visitor_invitations(date_from);
CREATE INDEX idx_visitor_invitations_created_at ON public.visitor_invitations(created_at DESC);

-- ============================================================================
-- Gate Access Logs Table (Audit Trail)
-- ============================================================================
-- Log every access attempt (successful or failed) for security and debugging

CREATE TABLE IF NOT EXISTS public.gate_access_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gate_id UUID NOT NULL REFERENCES public.gates(id) ON DELETE CASCADE,
  source_id UUID REFERENCES public.visitor_invitations(id) ON DELETE SET NULL,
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
-- Admin Notifications Table (Real-Time)
-- ============================================================================
-- Tracks which admins have been notified of pending requests (both visitor + resident info)
-- Used to show notification badge in admin dashboard
-- Covers: visitor_invitations (pending approval) + resident_info_approvals

CREATE TABLE IF NOT EXISTS public.admin_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID NOT NULL,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('visitor_request', 'resident_info')),
  related_id UUID NOT NULL, -- visitor_invitations.id or resident_info_approvals.id
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ,
  
  CONSTRAINT unique_notification UNIQUE (admin_id, notification_type, related_id)
);

CREATE INDEX idx_admin_notifications_admin_id ON public.admin_notifications(admin_id);
CREATE INDEX idx_admin_notifications_read_at ON public.admin_notifications(read_at);
CREATE INDEX idx_admin_notifications_type ON public.admin_notifications(notification_type);

-- ============================================================================
-- Row Level Security (RLS) Policies
-- ============================================================================

-- Gates: Public read (anyone can query gate details)
ALTER TABLE public.gates ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gates_public_read" ON public.gates
  FOR SELECT
  USING (true);

-- Visitor Invitations: Public read if valid, not expired, and approved
ALTER TABLE public.visitor_invitations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "visitor_invitations_public_read" ON public.visitor_invitations
  FOR SELECT
  USING (
    -- Allow read if invitation is approved, active, and date range is current
    status = 'approved' 
    AND date_from <= CURRENT_DATE 
    AND CURRENT_DATE <= date_to
  );

CREATE POLICY "visitor_invitations_admin_all" ON public.visitor_invitations
  FOR ALL
  USING (auth.role() = 'authenticated')
  WITH CHECK (auth.role() = 'authenticated');

-- Access Logs: Authenticated only (admin audit trail)
ALTER TABLE public.gate_access_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "gate_access_logs_authenticated_read" ON public.gate_access_logs
  FOR SELECT
  USING (auth.role() = 'authenticated');

CREATE POLICY "gate_access_logs_authenticated_insert" ON public.gate_access_logs
  FOR INSERT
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
-- SELECT * FROM public.visitor_invitations;
-- SELECT * FROM public.gate_access_logs;
-- SELECT * FROM public.admin_notifications;
