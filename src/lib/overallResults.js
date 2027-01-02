// Overall class results from several judges. Pure helpers, tested in overallResults.test.js.
// It only READS each judge's saved results; a judge's scores are never changed.

export const RESULT_TYPES = { placing: 'Placings', scoring: 'Scores' };

export const JUDGE_USE = {
  all: 'Utilize All Judges',
  dropHigh: 'Drop Highest Result',
  dropLow: 'Drop Lowest Result',
  dropBoth: 'Drop Highest & Lowest Result',
  custom: 'Custom Judge Selection',
};

export const CALCULATIONS = {
  placing: {
    pointsSum: 'Add points',
    pointsAvg: 'Average points',
    placeSum: 'Add placing numbers',
    placeAvg: 'Average placing numbers',
  },
  scoring: {
    scoreSum: 'Add final scores',
    scoreAvg: 'Average final scores',
  },
};

// 1st = 10 ... 10th = 1, anything lower or not placed = 0.
export const DEFAULT_POINTS = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];

/** For placing numbers the smallest total wins; for points and scores the biggest. */
export const defaultOrder = (calc) => (calc === 'placeSum' || calc === 'placeAvg' ? 'low' : 'high');

export const DEFAULT_SETTINGS = {
  type: 'placing',
  judgeUse: 'all',
  chosen: null, // judge positions (0 = A) used by 'custom'; null = every judge
  calc: 'pointsSum',
  order: 'high',
  points: DEFAULT_POINTS,
  unplaced: 0,
  tieJudge: 'marked', // judge position, null, or 'marked' = the class's Tiebreaker judge (else A)
  tieJudge2: null,
};

const round = (n) => Math.round(n * 10000) / 10000; // removes 0.1 + 0.2 noise
const backKey = (v) => String(v ?? '').trim().toLowerCase();
const isTime = (x) => x.status === 'timed' || x.status === 'no_time';

const num = (v) => Number(v) || 0; // an empty or half-typed box counts as 0

/** The settings with the number boxes (kept as typed on screen) read as numbers. */
export const readSettings = (form) => ({ ...form, points: form.points.map(num), unplaced: num(form.unplaced) });

/**
 * A class's own settings are saved under its class key, so it does not need to be on the schedule.
 * Older saves used the schedule box id, so callers pass that as a second key.
 */
export const ownSettings = (projectData, ...keys) =>
  keys.map((k) => projectData?.overallResults?.[k]).find(Boolean) || null;

/**
 * The settings one class uses: its own, else the show's, else the starting ones.
 * source: 'class' | 'show' | 'start'.
 */
export const resolveSettings = (projectData, ...keys) => {
  const own = ownSettings(projectData, ...keys);
  const saved = own || projectData?.overallResultsDefault;
  const { judgeNames: _names, ...kept } = saved || {};
  return { settings: { ...DEFAULT_SETTINGS, ...kept }, source: own ? 'class' : saved ? 'show' : 'start' };
};

/**
 * Put the same settings on many classes: [{ classKey, itemId }]. null removes a class's own
 * settings. A schedule box's older entry is kept on save: other classes in the box may use it.
 */
export const saveClassSettings = (projectData, classes, own) => {
  const next = { ...(projectData?.overallResults || {}) };
  classes.forEach(({ classKey, itemId }) => {
    if (own) { next[classKey] = own; return; }
    delete next[classKey];
    if (itemId) delete next[itemId];
  });
  return { ...projectData, overallResults: next };
};

/** true for each judge whose results count in the total. */
export const includedJudges = (count, settings) => {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  return Array.from({ length: count }, (_, i) => s.judgeUse !== 'custom' || !s.chosen || s.chosen.includes(i));
};

/** How many of each horse's best and worst results are left out. */
export const dropCounts = (settings) => {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  return {
    high: s.judgeUse === 'dropHigh' || s.judgeUse === 'dropBoth' ? 1 : 0,
    low: s.judgeUse === 'dropLow' || s.judgeUse === 'dropBoth' ? 1 : 0,
  };
};

/** Why these settings cannot be used for these judges, or '' when they can. */
export const settingsProblem = (judges, settings) => {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const list = judges || [];
  const included = includedJudges(list.length, s);
  const count = included.filter(Boolean).length;
  if (list.length > 0 && count === 0) return 'Choose at least one judge.';
  const { high, low } = dropCounts(s);
  if (high + low > 0 && count <= high + low) {
    return `To drop ${high + low} result${high + low > 1 ? 's' : ''}, at least ${high + low + 1} judges are needed.`;
  }
  if (s.type !== 'scoring') return '';
  const all = list.filter((_, i) => included[i]).flatMap((j) => j.results || []);
  if (all.some(isTime)) return 'This is a timed class. Choose "Placings" for it.';
  if (all.length > 0 && all.every((x) => x.status === 'ok' && (x.total === null || x.total === undefined))) {
    return 'The judges sent placings only, with no scores. Choose "Placings".';
  }
  return '';
};

// The number one judge gives this horse; null = no number.
const valueOf = (x, s) => {
  if (s.calc === 'pointsSum' || s.calc === 'pointsAvg') return x.placing ? s.points[x.placing - 1] ?? s.unplaced : s.unplaced;
  if (s.calc === 'placeSum' || s.calc === 'placeAvg') return x.placing ?? null;
  if (x.status === 'zero') return 0;
  return x.total === null || x.total === undefined || x.total === '' ? null : Number(x.total);
};

/**
 * judges: [{ key, name, results }] in A, B, C order; results = the saved list of one judge, or null.
 *
 * Returns rows [{ backNumber, cells, total, placing, state, note }], ranked horses first.
 *   state 'ranked'  - every counted judge has a number; a tie goes to the tie judge's placing,
 *                     and shares the place when that does not settle it
 *         'pending' - a counted judge has not sent this horse yet (never counted as zero)
 *         'review'  - a counted judge disqualified or did not place the horse; no place is given
 * cells[i] matches judges[i]: null, or { value, placing, status, dropped }.
 */
export const buildOverallResults = (judges, settings) => {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const list = judges || [];
  if (settingsProblem(list, s)) return [];
  const included = includedJudges(list.length, s);
  const count = included.filter(Boolean).length;
  const { high, low } = dropCounts(s);
  const average = s.calc === 'pointsAvg' || s.calc === 'placeAvg' || s.calc === 'scoreAvg';
  // Bigger "goodness" = better result from one judge. Only placing numbers are better when small.
  const goodness = (c) => (s.calc === 'placeSum' || s.calc === 'placeAvg' ? -c.value : c.value);

  const horses = new Map();
  list.forEach((judge, i) => {
    (judge.results || []).forEach((x) => {
      const key = backKey(x.back_number);
      if (!key) return;
      if (!horses.has(key)) horses.set(key, { backNumber: String(x.back_number).trim(), cells: list.map(() => null) });
      horses.get(key).cells[i] = {
        value: x.status === 'dq' ? null : valueOf(x, s),
        placing: x.placing ?? null,
        status: x.status || 'ok',
        dropped: !included[i],
      };
    });
  });

  const rows = [...horses.values()].map((h) => {
    const row = { ...h, total: null, placing: null, state: 'ranked', note: '' };
    const counted = h.cells.filter((c, i) => c && included[i]);
    if (counted.some((c) => c.status === 'dq')) return { ...row, state: 'review', note: 'DQ by a judge' };
    const have = counted.filter((c) => c.value !== null);
    if (have.length < count) {
      const notPlaced = counted.length === count && goodness({ value: 1 }) < 0;
      return notPlaced
        ? { ...row, state: 'review', note: 'Not placed by a judge' }
        : { ...row, state: 'pending', note: `Pending: ${have.length} of ${count}` };
    }

    const bestFirst = [...have].sort((a, b) => goodness(b) - goodness(a));
    bestFirst.slice(0, high).forEach((c) => { c.dropped = true; });
    bestFirst.slice(bestFirst.length - low).forEach((c) => { c.dropped = true; });
    const used = have.filter((c) => !c.dropped);
    const sum = used.reduce((a, c) => a + c.value, 0);
    return { ...row, total: round(average ? sum / used.length : sum) };
  });

  const byBack = (a, b) => a.backNumber.localeCompare(b.backNumber, undefined, { numeric: true });
  const byTotal = (a, b) => (s.order === 'low' ? a.total - b.total : b.total - a.total);
  const marked = Math.max(list.findIndex((j) => j.tiebreaker), 0);
  const tieJudges = [s.tieJudge, s.tieJudge2]
    .map((i) => (i === 'marked' ? marked : i))
    .filter((i) => i !== null && i !== undefined && i < list.length);
  // The tie judge's own placing, even when that result is left out of the total.
  const tiePlace = (r, i) => r.cells[i]?.placing ?? Infinity;
  const byTieJudges = (a, b) => {
    for (const i of tieJudges) {
      const x = tiePlace(a, i);
      const y = tiePlace(b, i);
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  };

  const ranked = rows.filter((r) => r.state === 'ranked').sort((a, b) => byTotal(a, b) || byTieJudges(a, b) || byBack(a, b));
  ranked.forEach((r, i) => {
    const prev = ranked[i - 1];
    const shared = i > 0 && byTotal(prev, r) === 0 && byTieJudges(prev, r) === 0;
    r.placing = shared ? prev.placing : i + 1;
  });
  ranked.forEach((r) => {
    const tied = ranked.filter((o) => o !== r && o.total === r.total);
    if (!tied.length) return;
    if (tied.some((o) => o.placing === r.placing)) { r.note = 'Tie: decide by hand'; return; }
    const by = tieJudges.find((i) => tied.some((o) => tiePlace(o, i) !== tiePlace(r, i)));
    if (by !== undefined) r.note = `Tie decided by ${list[by].name || `judge ${by + 1}`}`;
  });
  const rest = (state) => rows.filter((r) => r.state === state).sort(byBack);
  return [...ranked, ...rest('review'), ...rest('pending')];
};
