// Real-time judging (admin only): spot horses where judges are far apart.
// Gap = highest minus lowest value among the judges who scored the horse. Flagged when gap >= the limit.

export const DEFAULT_LIMITS = { total: 5, maneuver: 2, penalty: 2 };

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const spread = (values) => (values.length < 2 ? 0 : Math.max(...values) - Math.min(...values));

/**
 * sheets = one per judge ({ lines: [{ backNumber, status, total, scores, penaltyByManeuver }] }).
 * Returns Map(backNumber -> { totalGap, flagTotal, maneuvers: Set, penalties: Set }) for flagged horses only.
 */
export const findDifferences = (sheets, limits = DEFAULT_LIMITS) => {
  const byBack = new Map();
  (sheets || []).forEach((s) => (s?.lines || []).forEach((l) => {
    if (l.status !== 'ok' || !l.scores) return;
    const k = String(l.backNumber).toLowerCase();
    if (!byBack.has(k)) byBack.set(k, { back: l.backNumber, lines: [] });
    byBack.get(k).lines.push(l);
  }));
  const out = new Map();
  byBack.forEach(({ lines }, k) => {
    if (lines.length < 2) return;
    const totalGap = spread(lines.map((l) => num(l.total)).filter((v) => v !== null));
    const flagTotal = totalGap >= limits.total;
    const count = Math.min(...lines.map((l) => l.scores.length));
    const maneuvers = new Set();
    const penalties = new Set();
    for (let n = 0; n < count; n += 1) {
      if (spread(lines.map((l) => num(l.scores[n])).filter((v) => v !== null)) >= limits.maneuver) maneuvers.add(n);
      if (spread(lines.map((l) => num(l.penaltyByManeuver?.[n]) ?? 0)) >= limits.penalty) penalties.add(n);
    }
    if (flagTotal || maneuvers.size || penalties.size) out.set(k, { totalGap, flagTotal, maneuvers, penalties });
  });
  return out;
};
