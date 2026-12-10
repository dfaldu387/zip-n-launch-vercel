-- Scoring Portal is now its own section in Manage Access. A Section Admin with
-- "Scoring Portal" can use the scoring tables and post results, like one with
-- "Results Entry" or "Patterns & Scoresheets".
--
-- Replaces only the function from 20261210110000_show_admins_post_results.sql; the
-- table policies that call it do not change. Safe to run twice.

CREATE OR REPLACE FUNCTION public.can_post_show_results(p_show text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT CASE
        WHEN p_show ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            EXISTS (
                SELECT 1
                FROM public.projects p
                WHERE p.id = p_show::uuid
                  AND (
                        p.user_id = auth.uid()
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
                            AND (
                                  COALESCE(a->>'role', 'full_admin') = 'full_admin'
                               OR (jsonb_typeof(a->'sections') = 'array'
                                   AND (a->'sections') ?| ARRAY['results', 'patternsScoresheets', 'scoringPortal'])
                                )
                        )
                  )
            )
        ELSE false
    END;
$$;

GRANT EXECUTE ON FUNCTION public.can_post_show_results(text) TO authenticated;
