// Results typed by hand from a paper score sheet. They are saved in the same shape as a
// live-scored class, so Judges done, Post, Auto-post and the public page work unchanged.
// Pure helpers, tested in manualResults.test.js.

export const MANUAL_MODES = { score: 'Scores', time: 'Times', order: 'Placing order only' };

export const modeForSheetType = (sheetType) => (sheetType === 'time' ? 'time' : sheetType === 'notes' ? 'order' : 'score');

const FRACTIONS = { '¼': 0.25, '½': 0.5, '¾': 0.75 };

/** "71", "71.5", "71½", "71 1/2" -> number. null when it is not a number. */
export const parseScore = (text) => {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const glyph = t.match(/^(-?\d*)\s*([¼½¾])$/);
  if (glyph) return (Math.abs(Number(glyph[1])) || 0) * (t.startsWith('-') ? -1 : 1) + (t.startsWith('-') ? -1 : 1) * FRACTIONS[glyph[2]];
  const slash = t.match(/^(-?\d+)\s+([13])\/([24])$/);
  if (slash) return Number(slash[1]) + (t.startsWith('-') ? -1 : 1) * (Number(slash[2]) / Number(slash[3]));
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export const blankRow = () => ({ backNumber: '', value: '', dq: false, placing: '', riderName: '', horseName: '' });

/**
 * rows are in the order they were typed (that is the work order). Returns { results, error }.
 * Placings: highest score or lowest time first, equal values share a place. In 'order' mode the
 * typed order is the placing. A typed Place always wins.
 */
export const buildManualResults = (rows, mode) => {
  const used = (rows || []).filter((r) => String(r.backNumber).trim() || String(r.value).trim() || r.dq);
  if (used.length === 0) return { results: [], error: 'Type at least one back number.' };
  // Back numbers only, but still on Scores: point at the button for classes without scores.
  if (mode === 'score' && used.every((r) => !String(r.value).trim() && !r.dq)) {
    return { results: [], error: 'These horses have no score. If this class has no scores, click "Placing order only" at the top.' };
  }

  const seen = new Set();
  const list = [];
  for (const [i, r] of used.entries()) {
    const back = String(r.backNumber).trim();
    if (!back) return { results: [], error: `Row ${i + 1} has no back number.` };
    if (seen.has(back.toLowerCase())) return { results: [], error: `Back number ${back} is typed twice.` };
    seen.add(back.toLowerCase());

    const typed = String(r.value).trim();
    const value = mode === 'order' ? null : parseScore(typed);
    if (!r.dq && mode !== 'order') {
      if (typed && value === null) return { results: [], error: `"${typed}" for back number ${back} is not a number.` };
      if (!typed && mode === 'score') return { results: [], error: `Back number ${back} has no score. Type one or tick DQ.` };
    }
    const status = r.dq ? 'dq' : mode === 'time' ? (value === null ? 'no_time' : 'timed') : 'ok';
    const own = Number.parseInt(r.placing, 10);
    const rider = String(r.riderName || '').trim();
    const horse = String(r.horseName || '').trim();
    list.push({
      back_number: back,
      // Names are optional.
      ...(rider ? { rider_name: rider } : {}),
      ...(horse ? { horse_name: horse } : {}),
      work_order: i + 1,
      total: r.dq || mode === 'order' ? null : value,
      status,
      manual: true,
      mode,
      placing: null,
      placing_set: !r.dq && own > 0,
      own: own > 0 ? own : null,
    });
  }

  const ranked = list.filter((x) => x.status === 'ok' || x.status === 'timed');
  if (mode === 'order') {
    ranked.forEach((x, i) => { x.placing = i + 1; });
  } else {
    const dir = mode === 'time' ? 1 : -1;
    const sorted = [...ranked].sort((a, b) => dir * (a.total - b.total));
    sorted.forEach((x, i) => { x.placing = i > 0 && sorted[i - 1].total === x.total ? sorted[i - 1].placing : i + 1; });
  }
  ranked.forEach((x) => { if (x.placing_set) x.placing = x.own; });

  const results = list
    .map(({ own, ...x }) => x)
    .sort((a, b) => (a.placing ?? 1e9) - (b.placing ?? 1e9) || a.work_order - b.work_order);
  return { results, error: null };
};

/** Saved results back into the typing table. */
export const rowsFromResults = (results) => [...(results || [])]
  .sort((a, b) => (a.work_order || 0) - (b.work_order || 0))
  .map((x) => ({
    backNumber: String(x.back_number ?? ''),
    value: x.total === null || x.total === undefined ? '' : String(x.total),
    dq: x.status === 'dq',
    placing: x.placing_set && x.placing ? String(x.placing) : '',
    riderName: x.rider_name || '',
    horseName: x.horse_name || '',
  }));

export const isManualResult = (saved) => !!saved?.results?.[0]?.manual;

const norm = (v) => String(v || '').trim().toLowerCase();
const dayOf = (v) => {
  const t = String(v || '').trim();
  if (!t) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Scoring Portal lines that belong to a printed QR code. The date only narrows the list when
 * more than one line fits (for example Go 1 and Go 2 on different days).
 */
export const matchQrToRows = (record, rows) => {
  if (!record) return [];
  const fits = (rows || []).filter((r) => norm(r.disciplineName) === norm(record.class_name)
    && norm(r.divisionName) === norm(record.division)
    && (!record.judge_name || norm(r.judgeName) === norm(record.judge_name))
    && (!record.association || !r.associationId || norm(r.associationId) === norm(record.association)));
  if (fits.length < 2) return fits;
  const sameDay = fits.filter((r) => dayOf(r.date) && dayOf(r.date) === dayOf(record.show_date));
  return sameDay.length > 0 ? sameDay : fits;
};

/** The newest uploaded score sheet photo for each judge of a public class (null when none). */
export const photosForClass = (photos, info, judges) => (judges || []).map((j) => {
  const fits = (photos || []).filter((p) => norm(p.class_name) === norm(info.discipline)
    && norm(p.division) === norm(info.division)
    && norm(p.judge_name) === norm(j.judgeName)
    && (!dayOf(p.show_date) || !dayOf(info.date) || dayOf(p.show_date) === dayOf(info.date)));
  return fits.sort((a, b) => String(b.posted_at || '').localeCompare(String(a.posted_at || '')))[0] || null;
});

/**
 * The ids of the uploaded photos that belong to the judges of one class. A photo counts only
 * when it points at exactly one portal line, the same rule the Results Entry page uses to show it.
 */
export const photoIdsForJudges = (photos, rows, judges) => {
  const keys = new Set((judges || []).map((j) => j.key));
  return (photos || [])
    .filter((p) => { const found = matchQrToRows(p, rows); return found.length === 1 && keys.has(found[0].key); })
    .map((p) => p.id);
};

/**
 * The portal line of one Patterns & Scoresheets score sheet, or null when it is not exactly one line
 * (no judge assigned, or the same class and judge twice). The go number tells two goes apart.
 */
export const lineForScoresheet = (sheet, rows) => {
  const fits = matchQrToRows({
    class_name: sheet?.disciplineName,
    division: sheet?.divisionName,
    judge_name: sheet?.judgeName,
    association: sheet?.associationId,
    show_date: sheet?.classDate,
  }, rows);
  const byGo = sheet?.goNumber ? fits.filter((r) => (r.goNumber || 0) === Number(sheet.goNumber)) : fits;
  return byGo.length === 1 ? byGo[0] : null;
};
