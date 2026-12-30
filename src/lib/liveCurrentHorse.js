// Real-time judging: which horse is one judge on right now?
// It is the horse that judge scored (or changed) most recently. A horse that was only added to
// the list, with nothing entered yet, does not count.

const filled = (v) => v !== null && v !== undefined && v !== '';

const hasScoring = (e) => (e.maneuver_scores || []).some(filled)
  || (e.penalties || []).length > 0
  || !!e.is_done
  || filled(e.time_seconds)
  || !!e.no_time;

/** entries = scoring_entries rows of the whole class. Returns this judge's current row, or null. */
export const currentHorse = (entries, sheetKey) => (entries || [])
  .filter((e) => e.sheet_key === sheetKey && hasScoring(e))
  .reduce((latest, e) => (!latest || new Date(e.updated_at || 0) > new Date(latest.updated_at || 0) ? e : latest), null);
