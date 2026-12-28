// Rows for the printable "whole class" score sheet. Pure helpers, tested in classSheetRows.test.js.
import { scorecardOf } from '@/lib/scoringLive';
import { formatScore } from '@/lib/scoringSheetInfo';
import { runSeconds } from '@/lib/scoringRunTime';
import { compareClassNumbers } from '@/lib/showBillUtils';

// "Judge A – Brian": the letter follows the judge's position in the class (A, B, C...).
export const judgeTitle = (index, name) => {
  const letter = `Judge ${String.fromCharCode(65 + (index % 26))}`;
  const n = String(name || '').trim();
  return n ? `${letter} – ${n}` : letter;
};

/**
 * One line per horse, in the order saved when the class was completed (results = the saved placings).
 * Scores, penalties and notes come from the live entries, matched by back number.
 */
export const buildClassSheetRows = (results, entries, startingScore, maneuverCount) => {
  const byBack = new Map((entries || []).map((e) => [String(e.back_number).toLowerCase(), e]));
  return (results || []).map((r) => {
    const entry = byBack.get(String(r.back_number).toLowerCase()) || null;
    const card = entry && maneuverCount > 0 ? scorecardOf(entry, Number(startingScore) || 0, maneuverCount) : null;
    const hasScores = !!card && card.scores.some((v) => v !== null && v !== undefined);
    return {
      placing: r.placing || null,
      status: r.status || 'ok',
      backNumber: r.back_number,
      ...(r.rider_name ? { riderName: r.rider_name } : {}),
      ...(r.horse_name ? { horseName: r.horse_name } : {}),
      workOrder: r.work_order,
      total: r.total ?? null,
      scores: hasScores ? card.scores : null,
      penaltyByManeuver: hasScores ? card.penaltyByManeuver : null,
      penaltyTotal: hasScores ? card.penaltyTotal : null,
      flags: card?.flags || [],
      // Admin only. publicSheetOf picks fields one by one, so these never reach the public page.
      runSec: entry ? runSeconds(entry) : null,
      running: !!entry && !!entry.started_at && !entry.finished_at && !entry.is_done,
      notes: (r.notes ?? entry?.notes ?? '') || '',
      maneuverNotes: Array.isArray(r.maneuver_notes) ? r.maneuver_notes : [],
    };
  });
};

/**
 * Class summary for one judge: entries, how many were scored, high / low / average total, average penalty.
 * Only normal scored horses count toward the numbers. Timed classes have no score average (totals are seconds).
 */
export const summarizeClass = (lines) => {
  const list = lines || [];
  const scored = list.filter((l) => l.status === 'ok' && l.total !== null && l.total !== undefined && !Number.isNaN(Number(l.total)));
  const totals = scored.map((l) => Number(l.total));
  const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
  return {
    entries: list.length,
    scored: scored.length,
    dq: list.filter((l) => l.status === 'dq').length,
    noTime: list.filter((l) => l.status === 'no_time').length,
    high: totals.length ? Math.max(...totals) : null,
    low: totals.length ? Math.min(...totals) : null,
    average: avg(totals),
    avgPenalty: avg(scored.map((l) => Number(l.penaltyTotal || 0))),
    avgRun: avg(list.map((l) => l.runSec).filter((x) => x !== null && x !== undefined)),
  };
};

// Placing sort keeps horses without a placing (NT / DQ) at the bottom. 'order' = work order.
export const sortLines = (lines, sortBy) => {
  const copy = [...(lines || [])];
  if (sortBy === 'order') return copy.sort((a, b) => (Number(a.workOrder) || 9999) - (Number(b.workOrder) || 9999));
  return copy.sort((a, b) => (a.placing ? Number(a.placing) : 9999) - (b.placing ? Number(b.placing) : 9999));
};

// Raw score = final total plus the penalties that were taken off. Timed classes have no raw score.
export const rawOf = (l) => (!l.manual && l.status === 'ok' && l.total != null ? Number(l.total) + Number(l.penaltyTotal || 0) : null);

export const totalText = (l) => (l.status === 'dq' || l.total == null ? '—' : l.status === 'timed' ? `${Number(l.total).toFixed(3)}s` : formatScore(l.total));

export const backNumbersOf = (sheets) => [...new Set((sheets || []).flatMap((s) => s.lines.map((l) => String(l.backNumber))))]
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/**
 * The copy of one judge's sheet that the public may see. Fields are picked one by one on
 * purpose: judge notes (and anything added to a line later) never reach the public page.
 */
export const publicSheetOf = (sheet, info) => ({
  ...info,
  maneuvers: sheet.maneuvers,
  ownNumbers: !!sheet.ownNumbers,
  showTotals: !!sheet.showTotals,
  lines: sheet.lines.map((l) => ({
    placing: l.placing,
    status: l.status,
    backNumber: l.backNumber,
    riderName: l.riderName,
    horseName: l.horseName,
    workOrder: l.workOrder,
    total: l.total,
    scores: l.scores,
    penaltyByManeuver: l.penaltyByManeuver,
    penaltyTotal: l.penaltyTotal,
    manual: l.manual,
  })),
});

/** Public copies grouped back into classes: [{ classKey, info, judges, sheets }], in class order. */
export const groupPublicClasses = (publicSheets) => {
  const byClass = new Map();
  (publicSheets || []).forEach((p) => {
    if (!p?.classKey) return;
    if (!byClass.has(p.classKey)) byClass.set(p.classKey, []);
    byClass.get(p.classKey).push(p);
  });
  return [...byClass.entries()].map(([classKey, list]) => {
    const ordered = [...list].sort((a, b) => (a.judgeIndex || 0) - (b.judgeIndex || 0));
    return {
      classKey,
      info: ordered[0],
      judges: ordered.map((p) => ({ key: `${classKey}#${p.judgeIndex}`, judgeName: p.judgeName })),
      sheets: ordered.map((p) => ({ maneuvers: p.maneuvers || [], ownNumbers: p.ownNumbers, showTotals: p.showTotals, lines: p.lines || [], done: true })),
    };
  }).sort((a, b) => compareClassNumbers(a.info.classNumber, b.info.classNumber)
    || `${a.info.discipline} ${a.info.division} ${a.info.go || ''}`.localeCompare(`${b.info.discipline} ${b.info.division} ${b.info.go || ''}`, undefined, { numeric: true }));
};
