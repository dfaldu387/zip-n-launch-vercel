// Posting class results from the Scoring Portal to the public Results page.
// A "class" is every judge's sheet for the same association, discipline, division and go.
import { supabase } from '@/lib/supabaseClient';
import { loadClassData, sheetForJudge } from '@/lib/classSheetData';
import { publicSheetOf } from '@/lib/classSheetRows';
import { classNumbersShown } from '@/lib/showBillUtils';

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

/**
 * Post (on = true) or unpost a class. Posting also saves each judge's public copy of the
 * sheet, which is the only thing the public Results page reads. Returns { error }.
 * ctx = { rows, row, book, show }
 */
export const setClassPosted = async (showId, { rows, row, book, show }, on) => {
  const judges = rows.filter((r) => sameClass(r, row));
  const keys = judges.map((r) => r.key);
  const table = () => supabase.from('scoring_class_results');
  if (!on) return table().update({ posted_at: null, public_sheet: null }).eq('show_id', String(showId)).in('sheet_key', keys);
  try {
    const data = await loadClassData(showId, judges, book);
    const postedAt = new Date().toISOString();
    const numbered = classNumbersShown(show?.project_data);
    for (const [index, judge] of judges.entries()) {
      const publicSheet = publicSheetOf(sheetForJudge(data, book, judge), {
        classKey: [judge.associationId, judge.disciplineName, judge.divisionName, judge.goNumber || 0].join('|'),
        classNumber: numbered ? judge.classNumber ?? null : null,
        association: judge.associationId || '',
        discipline: judge.disciplineName || '',
        division: judge.divisionName || '',
        go: judge.goNumber || null,
        date: judge.date || null,
        judgeName: judge.judgeName || '',
        judgeIndex: index,
        judgeCount: judges.length,
      });
      const { error } = await table().update({ posted_at: postedAt, public_sheet: publicSheet })
        .eq('show_id', String(showId)).eq('sheet_key', judge.key);
      if (error) return { error };
    }
    return { error: null };
  } catch (error) {
    return { error };
  }
};

export const loadAutoPost = async (showId) => {
  const { data, error } = await supabase.from('scoring_show_settings').select('auto_post').eq('show_id', String(showId)).maybeSingle();
  return { ok: !error, on: !!data?.auto_post };
};

export const saveAutoPost = (showId, on) => supabase.from('scoring_show_settings')
  .upsert({ show_id: String(showId), auto_post: !!on, updated_at: new Date().toISOString() }, { onConflict: 'show_id' });

/**
 * Called right after a judge completes (or re-saves) a class. Posts it when every judge is done
 * and Auto-post is on. A class that is already posted gets its public copy refreshed.
 * Never throws: a posting problem must not break completing the class.
 */
export const autoPostIfReady = async (showId, sheetKey, { rows, book, show }) => {
  try {
    const row = (rows || []).find((r) => r.key === sheetKey);
    if (!row) return false;
    const keys = classKeysOf(rows, row);
    const { data, error } = await supabase.from('scoring_class_results').select('sheet_key, posted_at').eq('show_id', String(showId)).in('sheet_key', keys);
    if (error || (data || []).length !== keys.length) return false;
    if (!data.every((d) => d.posted_at)) {
      const setting = await loadAutoPost(showId);
      if (!setting.ok || !setting.on) return false;
    }
    const result = await setClassPosted(showId, { rows, row, book, show }, true);
    return !result.error;
  } catch {
    return false;
  }
};
