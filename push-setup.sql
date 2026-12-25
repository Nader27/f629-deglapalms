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
