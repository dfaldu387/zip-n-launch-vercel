-- One saved dashboard setup per user (which tools are on the show dashboard,
-- favorites, and the order of buckets and tools). Same setup for all of the user's shows.
CREATE TABLE IF NOT EXISTS user_dashboard_prefs (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    prefs JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE user_dashboard_prefs ENABLE ROW LEVEL SECURITY;

-- Each person can only see and change their own row.
DROP POLICY IF EXISTS "Own dashboard prefs: select" ON user_dashboard_prefs;
CREATE POLICY "Own dashboard prefs: select" ON user_dashboard_prefs
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Own dashboard prefs: insert" ON user_dashboard_prefs;
CREATE POLICY "Own dashboard prefs: insert" ON user_dashboard_prefs
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Own dashboard prefs: update" ON user_dashboard_prefs;
CREATE POLICY "Own dashboard prefs: update" ON user_dashboard_prefs
    FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Own dashboard prefs: delete" ON user_dashboard_prefs;
CREATE POLICY "Own dashboard prefs: delete" ON user_dashboard_prefs
    FOR DELETE USING (auth.uid() = user_id);
