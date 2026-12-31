// How many maneuvers a custom pattern class has. One setting for the whole class: every judge and
// the manager read and change the same one, until the first back number is added to the class.

/** The newest saved setting of the class. A judge added later has no row of their own yet. */
export const latestConfig = (rows) => (rows || [])
  .filter((r) => r.custom_maneuvers)
  .sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')))[0]?.custom_maneuvers || null;

const failed = (error) => ({ config: null, locked: true, error });

/**
 * db = the scoring database. judge = the judge page's own call (a judge may only touch their own
 * sheet, so the server reads and writes the whole class for them), null for the manager.
 * Returns { config, locked, error }.
 */
export const loadClassManeuvers = async ({ db, judge, showId, sheetKey, classKeys }) => {
  if (judge) {
    const res = await judge(sheetKey);
    return res.error ? failed(res.error.message) : { config: res.data.config, locked: res.data.locked, error: null };
  }
  const [set, ents] = await Promise.all([
    db.from('scoring_class_settings').select('custom_maneuvers, updated_at').eq('show_id', String(showId)).in('sheet_key', classKeys),
    db.from('scoring_entries').select('id').eq('show_id', String(showId)).in('sheet_key', classKeys).limit(1),
  ]);
  const error = set.error || ents.error;
  return error ? failed(error.message) : { config: latestConfig(set.data), locked: (ents.data || []).length > 0, error: null };
};

/** Saves for every judge of the class. Returns { locked, error }; nothing is saved when locked. */
export const saveClassManeuvers = async ({ db, judge, showId, sheetKey, classKeys, config }) => {
  if (judge) {
    const res = await judge(sheetKey, config);
    return res.error ? { locked: false, error: res.error.message } : { locked: !res.data.saved, error: null };
  }
  // Checked again here: somebody may have added a back number since the page last looked.
  const now = await loadClassManeuvers({ db, showId, sheetKey, classKeys });
  if (now.error || now.locked) return { locked: !now.error, error: now.error };
  const { error } = await db.from('scoring_class_settings').upsert(
    classKeys.map((key) => ({ show_id: String(showId), sheet_key: key, custom_maneuvers: config, updated_at: new Date().toISOString() })),
    { onConflict: 'show_id,sheet_key' },
  );
  return { locked: false, error: error?.message || null };
};
