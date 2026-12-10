-- Show admins (Manage Access list) can open the pattern book that is linked to
-- their show. Before this, only the book's owner could read it, so an admin saw
-- a show with no pattern-book classes (Scoring Portal, Results, Pattern Book
-- Builder all looked empty).
--
-- READ  : the owner, any Full Admin and any Section Admin of the linked show.
-- WRITE : the owner or a Full Admin of the linked show (an admin with no `role`
--         counts as Full Admin, same as the app). Section Admins stay read-only.
--
-- Additive only: it does not touch or replace any existing policy on
-- public.projects. Safe to run more than once.

-- The show a pattern book belongs to (either link key), or NULL when none/invalid.
CREATE OR REPLACE FUNCTION public.linked_show_id(pd jsonb)
RETURNS uuid
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT CASE
        WHEN COALESCE(pd->>'linkedShowProjectId', pd->>'linkedProjectId')
             ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        THEN COALESCE(pd->>'linkedShowProjectId', pd->>'linkedProjectId')::uuid
        ELSE NULL
    END;
$$;

-- Owner, or a Full Admin (role missing = full_admin) of the show.
CREATE OR REPLACE FUNCTION public.is_show_full_admin(p_show_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.projects p
        WHERE p.id = p_show_id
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
                    AND COALESCE(a->>'role', 'full_admin') = 'full_admin'
                )
          )
    );
$$;

GRANT EXECUTE ON FUNCTION public.linked_show_id(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_show_full_admin(uuid) TO authenticated;

DROP POLICY IF EXISTS "Show admins can read linked pattern book" ON public.projects;
CREATE POLICY "Show admins can read linked pattern book"
ON public.projects FOR SELECT TO authenticated
USING (
    project_type = 'pattern_book'
    AND public.linked_show_id(project_data) IS NOT NULL
    AND public.can_access_show_as_admin(public.linked_show_id(project_data))
);

DROP POLICY IF EXISTS "Show full admins can update linked pattern book" ON public.projects;
CREATE POLICY "Show full admins can update linked pattern book"
ON public.projects FOR UPDATE TO authenticated
USING (
    project_type = 'pattern_book'
    AND public.linked_show_id(project_data) IS NOT NULL
    AND public.is_show_full_admin(public.linked_show_id(project_data))
)
WITH CHECK (
    project_type = 'pattern_book'
    AND public.linked_show_id(project_data) IS NOT NULL
    AND public.is_show_full_admin(public.linked_show_id(project_data))
);
