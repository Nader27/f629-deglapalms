-- One-off: run in the Supabase SQL editor, then delete this file (already folded into init.sql).

-- Failed PIN attempts in the last p_minutes: from one IP, and against one gate overall.
CREATE OR REPLACE FUNCTION public.pin_attempts_blocked(p_gate_id UUID, p_ip TEXT, p_minutes INTEGER DEFAULT 15)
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
CREATE OR REPLACE FUNCTION public.limit_anonymous_gate_requests()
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

DROP TRIGGER IF EXISTS gate_access_requests_limit ON public.gate_access_requests;
CREATE TRIGGER gate_access_requests_limit
  BEFORE INSERT ON public.gate_access_requests
  FOR EACH ROW EXECUTE FUNCTION public.limit_anonymous_gate_requests();

CREATE OR REPLACE FUNCTION public.limit_anonymous_invitations()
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

DROP TRIGGER IF EXISTS visitor_invitations_limit ON public.visitor_invitations;
CREATE TRIGGER visitor_invitations_limit
  BEFORE INSERT ON public.visitor_invitations
  FOR EACH ROW EXECUTE FUNCTION public.limit_anonymous_invitations();
