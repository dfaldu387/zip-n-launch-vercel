-- Show Full Admins (added in Access Management) can send show emails.
--
-- Problem (Robert, 2026-12-21): the owner shared a show with another admin. When
-- that admin pressed "Request docs" they got "Edge Function returned a non-2xx
-- status code". The email functions ask can_manage_show(), and it only said yes
-- for the show owner, a site admin, or an assigned judge/staff member. It never
-- looked at the show's own admin list (projects.admins), so a Full Admin got 403.
--
-- Fix: can_manage_show() also says yes for a Full Admin of that show (same rule as
-- is_show_full_admin: matched by user id or by email, role missing = full_admin).
-- Section Admins stay out on purpose; they only open the tools they were given.
--
-- This one function feeds the email functions (health docs, contracts, booking
-- confirmations, supply orders, stall invoices) and a few security policies, so all
-- of them now accept a show Full Admin. Everything that worked before still works.
--
-- Run in the Supabase SQL editor. No function redeploy needed. Safe to run twice.

CREATE OR REPLACE FUNCTION public.can_manage_show(p_project_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.projects p
        WHERE p_project_id IS NOT NULL
          AND p.id::text = p_project_id
          AND (
                p.user_id = auth.uid()
             OR public.is_admin()
             OR public.can_read_assigned_project(p.id)
             OR EXISTS (
                  SELECT 1
                  FROM jsonb_array_elements(
                         CASE WHEN jsonb_typeof(to_jsonb(p.admins)) = 'array'
                              THEN to_jsonb(p.admins) ELSE '[]'::jsonb END
                       ) AS a
                  WHERE (
                          NULLIF(a->>'user_id', '')::uuid = auth.uid()
                       OR lower(a->>'email') = lower(auth.jwt() ->> 'email')
                        )
                    AND COALESCE(a->>'role', 'full_admin') = 'full_admin'
                )
          )
    );
$$;

GRANT EXECUTE ON FUNCTION public.can_manage_show(text) TO authenticated;
