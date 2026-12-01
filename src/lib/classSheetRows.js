// Rows for the printable "whole class" score sheet. Pure helpers, tested in classSheetRows.test.js.
import { scorecardOf } from '@/lib/scoringLive';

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
      workOrder: r.work_order,
      total: r.total ?? null,
      scores: hasScores ? card.scores : null,
      penaltyByManeuver: hasScores ? card.penaltyByManeuver : null,
      penaltyTotal: hasScores ? card.penaltyTotal : null,
      flags: card?.flags || [],
      notes: (r.notes ?? entry?.notes ?? '') || '',
      maneuverNotes: Array.isArray(r.maneuver_notes) ? r.maneuver_notes : [],
    };
  });
};
