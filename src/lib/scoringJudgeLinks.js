// Scoring Portal judge access (Phase 1): one private link per judge of a show.
// Rows live in scoring_judge_links; the email is sent by the send-judge-scoring-link function.
import { supabase } from '@/lib/supabaseClient';
import { invokeAsUser } from '@/lib/edgeFunctions';
import { classIdOf, withSubLabel } from '@/lib/scoringSubTypes';
import { isCustomPatternRow, maneuversForRow, patternPreviewForRow } from '@/lib/scoringPatternManeuvers';

const newSecret = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : `${Date.now()}${Math.random().toString(16).slice(2)}`);

export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());

/** Judge names on the show's score sheets, each once, in the order they first appear. */
export const judgeNamesOf = (rows) => [...new Set((rows || []).map((r) => (r.judgeName || '').trim()).filter(Boolean))];

/**
 * The class list a judge's page uses: only that judge's sheets, nothing else of the show.
 * Each sheet carries what the judge's page cannot look up without the show: the pattern steps
 * (the maneuver columns), whether the class uses a custom pattern, and the pattern preview.
 */
export const sheetsOf = async (rows, judgeName, book) => {
  const mine = (rows || []).filter((r) => (r.judgeName || '').trim() === judgeName);
  const bookData = book?.project_data || null;
  return Promise.all(mine.map(async (r) => {
    let patternSteps = null;
    let preview = null;
    if (bookData) {
      try { patternSteps = await maneuversForRow(supabase, bookData, r); } catch { /* keep the sample list */ }
      try { preview = await patternPreviewForRow(supabase, bookData, r); } catch { /* no preview */ }
    }
    return {
      // Every judge's sheet of this class: the server needs them to save class-wide settings.
      classKeys: rows.filter((x) => classIdOf(x) === classIdOf(r)).map((x) => x.key),
      key: r.key, classNumber: r.classNumber ?? null, associationId: r.associationId || '',
      disciplineId: r.disciplineId ?? null, disciplineName: r.disciplineName || '',
      divisionName: withSubLabel(r.divisionName || '', r), subType: r.subType || null, goNumber: r.goNumber || 0, date: r.date || null,
      judgeName: (r.judgeName || '').trim(),
      isCustom: bookData ? isCustomPatternRow(bookData, r) : false,
      patternSteps, preview,
    };
  }));
};

/** Saved links for a show, keyed by judge name. */
export const loadJudgeLinks = async (showId) => {
  const { data, error } = await supabase
    .from('scoring_judge_links')
    .select('id, judge_name, email, is_active, sent_at, sheets')
    .eq('show_id', String(showId));
  if (error) throw error;
  return Object.fromEntries((data || []).map((l) => [l.judge_name, l]));
};

/**
 * Save the judge's email, make a NEW secret (an older link stops working), turn the link on,
 * and email it. Throws a readable Error when something fails.
 */
export const sendJudgeLink = async (showId, judgeName, email, rows, book) => {
  const clean = String(email || '').trim();
  if (!isEmail(clean)) throw new Error('Enter a valid email address.');
  const sheets = await sheetsOf(rows, judgeName, book);
  const { error: saveError } = await supabase.from('scoring_judge_links').upsert(
    {
      show_id: String(showId), judge_name: judgeName, email: clean,
      secret: newSecret(), is_active: true, sheets, updated_at: new Date().toISOString(),
    },
    { onConflict: 'show_id,judge_name' },
  );
  if (saveError) throw new Error(saveError.message);
  const { data, error } = await invokeAsUser('send-judge-scoring-link', {
    showId: String(showId), judgeName, origin: window.location.origin,
  });
  if (error) {
    // The function's own message (for example "You do not have access") is in the response body.
    let msg = error.message;
    try { const body = await error.context?.json?.(); if (body?.error) msg = body.error; } catch { /* keep the generic message */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
};

/** Turn a judge's link off (the saved link stops working) or back on. */
export const setJudgeLinkActive = async (showId, judgeName, active) => {
  const { error } = await supabase
    .from('scoring_judge_links')
    .update({ is_active: active, updated_at: new Date().toISOString() })
    .eq('show_id', String(showId))
    .eq('judge_name', judgeName);
  if (error) throw new Error(error.message);
};

/**
 * Keep each judge's saved class list up to date (the schedule may have changed since the link
 * was sent). Only judges who already have a link are touched, and only when the list differs.
 */
export const refreshJudgeSheets = async (showId, rows, links, book) => {
  for (const name of Object.keys(links)) {
    const sheets = await sheetsOf(rows, name, book);
    if (JSON.stringify(links[name].sheets || []) === JSON.stringify(sheets)) continue;
    const { error } = await supabase
      .from('scoring_judge_links')
      .update({ sheets, updated_at: new Date().toISOString() })
      .eq('show_id', String(showId))
      .eq('judge_name', name);
    if (error) console.error('Could not refresh judge classes:', error);
  }
};

/** The judge's own page: loads their classes from the private link (no login). */
export const getJudgeScoring = async (token) => {
  const { data, error } = await supabase.functions.invoke('judge-scoring', { body: { action: 'get', token } });
  if (error) {
    let msg = 'Something went wrong. Please try again.';
    try { const body = await error.context?.json?.(); if (body?.error) msg = body.error; } catch { /* keep the generic message */ }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
};
