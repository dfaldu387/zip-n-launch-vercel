// "Live Scoring by Time": pure helpers. Fastest (lowest) time places first.

// "17.342" -> 17.342. Empty, text or a time of 0 or less -> null (no valid time).
export const parseTime = (v) => {
  const s = String(v ?? '').trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// 17.3 -> "17.300". Three decimals, like a timer shows.
export const formatTime = (n) => (Number.isFinite(Number(n)) && n !== null && n !== '' ? Number(n).toFixed(3) : '');

// Seconds added by penalties. entry.time_penalties = { [penaltyId]: howManyTimes }.
export const penaltySeconds = (entry, rules) => {
  const counts = entry?.time_penalties || {};
  return (rules?.penalties || []).reduce((sum, p) => {
    if (p.kind && p.kind !== 'normal') return sum;
    const n = Number(counts[p.id]) || 0;
    return sum + n * (Number(p.points) || 0);
  }, 0);
};

// Starting time + typed time + penalty seconds. null when no valid time is typed.
// Rounded to 3 decimals so 17.1 + 5 does not show as 22.099999.
export const finalTime = (entry, rules) => {
  const t = parseTime(entry?.time_seconds);
  if (t === null) return null;
  const start = Number(rules?.starting_score) || 0;
  return Math.round((start + t + penaltySeconds(entry, rules)) * 1000) / 1000;
};

// Ranks the horses by time. Equal times share a placing (1, 1, 3). Horses with no time typed yet, or
// marked "No time", get placing null. Returns { ranked, waiting, noTime }.
//   ranked: timed horses first (fastest first), then horses with no time yet, then "No time" horses.
// Runoff (second ride): only used to break a tie on the first-run time. No runoff time = still tied.
// Runoff (second ride) = typed runoff time + runoff penalties. Runoff penalty counts are kept in the same
// time_penalties object under the key "ro_<penaltyId>", and "ro_done" = 1 when the judge pressed Done.
export const runoffPenaltySeconds = (entry, rules) => {
  const counts = entry?.time_penalties || {};
  return (rules?.penalties || []).reduce((sum, p) => {
    if (p.kind && p.kind !== 'normal') return sum;
    return sum + (Number(counts[`ro_${p.id}`]) || 0) * (Number(p.points) || 0);
  }, 0);
};
export const runoffTotal = (e, rules) => {
  const t = parseTime(e?.runoff_seconds);
  return t === null ? null : Math.round((t + runoffPenaltySeconds(e, rules)) * 1000) / 1000;
};
// "tb_manual" = 1: the judge pressed "Tie broken" after setting the order by hand.
export const tieBrokenByHand = (e) => Number(e?.time_penalties?.tb_manual) === 1;
export const runoffDone = (e) => Number(e?.time_penalties?.ro_done) === 1;
export const runoffOf = (e, rules) => runoffTotal(e, rules) ?? Infinity;

export const rankByTime = (entries, rules, manualOrder = [], { useRunoff = true } = {}) => {
  const list = entries || [];
  // Hand-set order for equal times: lower position first; horses not in the list stay tied.
  const pos = (e) => { const i = manualOrder.indexOf(e.id); return i < 0 ? Infinity : i; };
  const ro = (e) => (useRunoff ? runoffOf(e, rules) : Infinity);
  const timed = list
    .filter((e) => !e.no_time && parseTime(e.time_seconds) !== null)
    .map((e) => ({ ...e, time: finalTime(e, rules) }))
    .sort((a, b) => a.time - b.time
      || (ro(a) === ro(b) ? 0 : ro(a) < ro(b) ? -1 : 1)
      || (pos(a) === pos(b) ? 0 : pos(a) < pos(b) ? -1 : 1)
      || (Number(a.work_order) || 0) - (Number(b.work_order) || 0));
  let lastTime = null;
  let lastPos = null;
  let lastRo = null;
  let lastPlace = 0;
  const placed = timed.map((e, i) => {
    const placing = e.time === lastTime && ro(e) === lastRo && pos(e) === lastPos ? lastPlace : i + 1;
    lastTime = e.time;
    lastRo = ro(e);
    lastPos = pos(e);
    lastPlace = placing;
    return { ...e, placing };
  });
  const byWork = (a, b) => (Number(a.work_order) || 0) - (Number(b.work_order) || 0);
  const waiting = list.filter((e) => !e.no_time && parseTime(e.time_seconds) === null).sort(byWork).map((e) => ({ ...e, time: null, placing: null }));
  const noTime = list.filter((e) => e.no_time).sort(byWork).map((e) => ({ ...e, time: null, placing: null }));
  return { ranked: [...placed, ...waiting, ...noTime], waiting: waiting.length, noTime: noTime.length };
};
