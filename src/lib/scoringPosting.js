// Posting class results from the Scoring Portal to the public Results page.
// A "class" is every judge's sheet for the same association, discipline, division and go.
import { supabase } from '@/lib/supabaseClient';
import { loadClassData, sheetForJudge } from '@/lib/classSheetData';
import { publicSheetOf } from '@/lib/classSheetRows';
import { classNumbersShown } from '@/lib/showBillUtils';
import { getScheduledClasses } from '@/lib/resultsUtils';
import { photoIdsForJudges, matchQrToRows } from '@/lib/manualResults';
import { classIdOf, withSubLabel } from '@/lib/scoringSubTypes';

export const sameClass = (a, b) => a.associationId === b.associationId && a.disciplineName === b.disciplineName
  && a.divisionName === b.divisionName && (a.goNumber || 0) === (b.goNumber || 0)
  && classIdOf(a) === classIdOf(b);

// Only the judges who count: a silenced judge is not waited for and not published.
export const classKeysOf = (rows, row) => (row ? rows.filter((r) => sameClass(r, row) && !r.isSilenced).map((r) => r.key) : []);

/**
 * Where a class is in the posting flow. byKey = saved result rows by sheet key ({ posted_at }).
 *   waiting = a judge has sent neither results nor a photo (photoKeys = judges with a photo), ready = all done but not posted, posted = all judges posted.
 */
export const postState = (keys, byKey, photoKeys = []) => {
  const total = keys.length;
  const withResults = keys.filter((k) => byKey?.[k]);
  const sent = keys.filter((k) => byKey?.[k] || photoKeys.includes(k));
  if (total === 0 || sent.length < total) return { state: 'waiting', done: withResults.length, total };
  // A judge who only sent a photo has no result row: the class is posted when every result row is.
  const posted = withResults.length > 0 && withResults.every((k) => byKey[k].posted_at);
  return { state: posted ? 'posted' : 'ready', done: withResults.length, total };
};

/**
 * Approve (on = true) or hide the score sheet photos of one class. A photo uploaded by QR code stays
 * private until its class is posted or marked Final. Returns { error }; never throws.
 */
export const setClassPhotosPublic = async (showId, { rows, row }, on) => {
  try {
    const { data, error } = await supabase.rpc('list_posted_score_sheets', { p_project_id: showId });
    if (error) return { error };
    const judges = rows.filter((r) => sameClass(r, row));
    const set = (list, value) => {
      const ids = list.length ? photoIdsForJudges(data?.sheets || [], rows, list) : [];
      return ids.length ? supabase.from('score_sheet_qr_codes').update({ public_ok: value }).in('id', ids) : { error: null };
    };
    // A silenced judge's photo never goes public.
    if (on) {
      const hidden = await set(judges.filter((j) => j.isSilenced), false);
      if (hidden.error) return hidden;
    }
    return await set(on ? judges.filter((j) => !j.isSilenced) : judges, !!on);
  } catch (error) {
    return { error };
  }
};

/**
 * Post (on = true) or unpost a class. Posting also saves each judge's public copy of the
 * sheet, which is the only thing the public Results page reads. Returns { error }.
 * ctx = { rows, row, book, show, only }. only = the judge keys to publish (Results Entry approves
 * a class even when a judge sent no placings); without it every judge of the class is published.
 */
export const setClassPosted = async (showId, { rows, row, book, show, only }, on) => {
  const judges = rows.filter((r) => sameClass(r, row));
  const keys = judges.map((r) => r.key);
  const table = () => supabase.from('scoring_class_results');
  // Photos follow the class. If the photo column is not there yet (SQL not run), posting still works.
  const photos = await setClassPhotosPublic(showId, { rows, row }, on);
  if (photos.error) console.warn('Could not update the score sheet photos:', photos.error.message);
  if (!on) return table().update({ posted_at: null, public_sheet: null }).eq('show_id', String(showId)).in('sheet_key', keys);
  try {
    const data = await loadClassData(showId, judges, book);
    const postedAt = new Date().toISOString();
    const numbered = classNumbersShown(show?.project_data);
    const scheduled = getScheduledClasses(show?.project_data);
    const published = judges.filter((j) => !j.isSilenced && (!only || only.includes(j.key)));
    const silenced = judges.filter((j) => j.isSilenced).map((j) => j.key);
    if (silenced.length > 0) {
      // Take back anything of theirs that was public before.
      const { error } = await table().update({ posted_at: null, public_sheet: null }).eq('show_id', String(showId)).in('sheet_key', silenced);
      if (error) return { error };
    }
    for (const judge of published) {
      const index = judges.indexOf(judge);
      const slot = scheduled.find((sc) => sc.itemId === judge.scheduleItemId);
      const publicSheet = publicSheetOf(sheetForJudge(data, book, judge), {
        classKey: classIdOf(judge),
        scheduleItemId: judge.scheduleItemId || null,
        classNumber: numbered ? judge.classNumber ?? null : null,
        association: judge.associationId || '',
        discipline: withSubLabel(judge.disciplineName || '', judge),
        division: judge.divisionName || '',
        go: judge.goNumber || null,
        date: judge.date || null,
        dayLabel: slot?.dayLabel || '',
        arenaName: slot?.arenaName || '',
        judgeName: judge.judgeName || '',
        judgeIndex: index,
        judgeCount: published.length,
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

/** The public copy with its day and arena added, or null when there is nothing to add. */
export const withDayArena = (publicSheet, slot) => (publicSheet && slot && publicSheet.arenaName === undefined
  ? { ...publicSheet, dayLabel: slot.dayLabel || '', arenaName: slot.arenaName || '' }
  : null);

/** Older posted classes have no day or arena, so the public filters would hide them. Never throws. */
export const addMissingDayArena = async (showId, { rows, projectData }) => {
  try {
    const { data, error } = await supabase.from('scoring_class_results').select('sheet_key, public_sheet')
      .eq('show_id', String(showId)).not('posted_at', 'is', null);
    if (error) return;
    const scheduled = getScheduledClasses(projectData);
    for (const saved of data || []) {
      const itemId = rows.find((r) => r.key === saved.sheet_key)?.scheduleItemId;
      const next = withDayArena(saved.public_sheet, scheduled.find((sc) => sc.itemId === itemId));
      if (next) {
        await supabase.from('scoring_class_results').update({ public_sheet: next })
          .eq('show_id', String(showId)).eq('sheet_key', saved.sheet_key);
      }
    }
  } catch (e) {
    console.warn('Could not add day and arena to posted classes:', e.message);
  }
};

export const loadAutoPost = async (showId) => {
  const { data, error } = await supabase.from('scoring_show_settings').select('auto_post, updated_at').eq('show_id', String(showId)).maybeSingle();
  // since = when the setting was last saved: only classes finished after that are posted by themselves.
  return { ok: !error, on: !!data?.auto_post, since: data?.updated_at || null };
};

export const saveAutoPost = (showId, on) => supabase.from('scoring_show_settings')
  .upsert({ show_id: String(showId), auto_post: !!on, updated_at: new Date().toISOString() }, { onConflict: 'show_id' });

/**
 * What auto-post does for one class. keys = every judge's sheet key; saved = result rows ({ sheet_key, posted_at });
 * photoKeys = judges with an uploaded score sheet photo. A judge has "sent" something with results or a photo.
 *   ready = every judge has sent something, only = judges whose placings go public, alreadyPosted = refresh without asking the setting.
 */
export const autoPostPlan = (keys, saved, photoKeys) => {
  const withResults = keys.filter((k) => (saved || []).some((d) => d.sheet_key === k));
  const sent = keys.filter((k) => withResults.includes(k) || (photoKeys || []).includes(k));
  const ready = keys.length > 0 && sent.length === keys.length;
  const alreadyPosted = withResults.length > 0 && (saved || []).filter((d) => keys.includes(d.sheet_key)).every((d) => d.posted_at);
  return { ready, only: withResults, alreadyPosted };
};

/**
 * Called right after a judge completes (or re-saves) a class, or a score sheet photo is uploaded. Publishes the class
 * when every judge has sent results or a photo and Auto-post is on. A class that is already posted gets its public
 * copy refreshed. Never throws: a posting problem must not break completing the class.
 */
export const autoPostIfReady = async (showId, sheetKey, { rows, book, show }) => {
  try {
    const row = (rows || []).find((r) => r.key === sheetKey);
    if (!row) return false;
    const keys = classKeysOf(rows, row);
    const [saved, photos] = await Promise.all([
      supabase.from('scoring_class_results').select('sheet_key, posted_at').eq('show_id', String(showId)).in('sheet_key', keys),
      supabase.rpc('list_posted_score_sheets', { p_project_id: showId }),
    ]);
    if (saved.error) return false;
    const photoKeys = (photos.data?.sheets || []).flatMap((p) => {
      const found = matchQrToRows(p, rows);
      return found.length === 1 && keys.includes(found[0].key) ? [found[0].key] : [];
    });
    const plan = autoPostPlan(keys, saved.data || [], photoKeys);
    if (!plan.ready) return false;
    if (!plan.alreadyPosted) {
      const setting = await loadAutoPost(showId);
      if (!setting.ok || !setting.on) return false;
    }
    const result = await setClassPosted(showId, { rows, row, book, show, only: plan.only }, true);
    return !result.error;
  } catch {
    return false;
  }
};

/**
 * Classes the Scoring Portal should post by itself right now: every judge has sent something (state 'ready'),
 * and the newest judge finished AFTER Auto-post was turned on (older finished classes need Mark Final, as before).
 * Returns one row per class. `done` = already tried for this exact set of completions, so a failure is not retried in a loop.
 */
export const classesToAutoPost = (rows, completed, photoKeys, since, done) => {
  const sinceMs = Date.parse(since || '');
  if (!Number.isFinite(sinceMs)) return [];
  const seen = new Set();
  const out = [];
  (rows || []).forEach((r) => {
    const keys = classKeysOf(rows, r);
    const sig = keys.join('^');
    if (seen.has(sig)) return;
    seen.add(sig);
    if (postState(keys, completed, photoKeys).state !== 'ready') return;
    const newest = Math.max(...keys.map((k) => Date.parse(completed?.[k]?.completed_at || '') || 0));
    if (!(newest > sinceMs)) return;
    const tryKey = `${sig}@${newest}`;
    if (done?.has(tryKey)) return;
    out.push({ row: r, keys, tryKey });
  });
  return out;
};

/** The judge lines of Final classes that the database does not know about yet. */
export const missingLocks = (finalKeys, lockedKeys) => [...new Set(finalKeys)].filter((k) => !(lockedKeys instanceof Set ? lockedKeys.has(k) : (lockedKeys || []).includes(k)));

const noTable = (error) => ['42P01', 'PGRST205'].includes(error?.code);

/**
 * Mark Final: lock these judge lines in the database (scoring_locked_sheets). Returns { error, skipped }.
 * skipped = the table is not there yet (SQL not run): the screens still freeze the class.
 */
export const lockSheets = async (showId, keys) => {
  if (!keys.length) return { error: null };
  const { error } = await supabase.from('scoring_locked_sheets')
    .upsert(keys.map((k) => ({ show_id: String(showId), sheet_key: k })), { onConflict: 'show_id,sheet_key', ignoreDuplicates: true });
  return noTable(error) ? { error: null, skipped: true } : { error };
};

/** Reopen: let the judges change these lines again. */
export const unlockSheets = async (showId, keys) => {
  if (!keys.length) return { error: null };
  const { error } = await supabase.from('scoring_locked_sheets').delete().eq('show_id', String(showId)).in('sheet_key', keys);
  return noTable(error) ? { error: null, skipped: true } : { error };
};

/** Judge lines already locked in the database, or null when the table is not there yet. */
export const loadLockedKeys = async (showId) => {
  const { data, error } = await supabase.from('scoring_locked_sheets').select('sheet_key').eq('show_id', String(showId));
  return error ? null : new Set((data || []).map((d) => d.sheet_key));
};
