// Posting class results from the Scoring Portal to the public Results page.
// A "class" is every judge's sheet for the same association, discipline, division and go.
import { supabase } from '@/lib/supabaseClient';

export const sameClass = (a, b) => a.associationId === b.associationId && a.disciplineName === b.disciplineName
  && a.divisionName === b.divisionName && (a.goNumber || 0) === (b.goNumber || 0);

export const classKeysOf = (rows, row) => (row ? rows.filter((r) => sameClass(r, row)).map((r) => r.key) : []);

/**
 * Where a class is in the posting flow. byKey = saved result rows by sheet key ({ posted_at }).
 *   waiting = not every judge has completed it, ready = all done but not posted, posted = all judges posted.
 */
export const postState = (keys, byKey) => {
  const total = keys.length;
  const done = keys.filter((k) => byKey?.[k]).length;
  if (total === 0 || done < total) return { state: 'waiting', done, total };
  return { state: keys.every((k) => byKey[k].posted_at) ? 'posted' : 'ready', done, total };
};

/** Post (on = true) or unpost a class: every judge's saved results get the same posted_at. */
export const setClassPosted = (showId, keys, on) => supabase.from('scoring_class_results')
  .update({ posted_at: on ? new Date().toISOString() : null })
  .eq('show_id', String(showId)).in('sheet_key', keys);

export const loadAutoPost = async (showId) => {
  const { data, error } = await supabase.from('scoring_show_settings').select('auto_post').eq('show_id', String(showId)).maybeSingle();
  return { ok: !error, on: !!data?.auto_post };
};

export const saveAutoPost = (showId, on) => supabase.from('scoring_show_settings')
  .upsert({ show_id: String(showId), auto_post: !!on, updated_at: new Date().toISOString() }, { onConflict: 'show_id' });

/**
 * Called right after a judge completes a class. If Auto-post is on and every judge of the class
 * is now done, post it. Never throws: a posting problem must not break completing the class.
 */
export const autoPostIfReady = async (showId, sheetKey, rows) => {
  try {
    const row = (rows || []).find((r) => r.key === sheetKey);
    if (!row) return false;
    const setting = await loadAutoPost(showId);
    if (!setting.ok || !setting.on) return false;
    const keys = classKeysOf(rows, row);
    const { data } = await supabase.from('scoring_class_results').select('sheet_key').eq('show_id', String(showId)).in('sheet_key', keys);
    if ((data || []).length !== keys.length) return false;
    const { error } = await setClassPosted(showId, keys, true);
    return !error;
  } catch {
    return false;
  }
};
