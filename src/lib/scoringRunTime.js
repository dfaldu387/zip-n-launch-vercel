// Run timing for the score sheet (admin reference only, never on the public Results page).
// started_at = first score or penalty entered for the horse, finished_at = Done pressed.

const hasValue = (v) => v !== null && v !== undefined && v !== '';

/** Does this change put a real score or penalty on the horse? */
export const patchStartsRun = (patch) => (
  (Array.isArray(patch?.maneuver_scores) && patch.maneuver_scores.some(hasValue))
  || (Array.isArray(patch?.penalties) && patch.penalties.length > 0)
);

/**
 * Extra columns to save with a change: the start time on the first score, the end time on Done.
 * Pressing Edit on a finished horse clears the end time (the run is open again).
 */
export const runTimePatch = (entry, patch, now = new Date().toISOString()) => {
  const extra = {};
  if (!entry?.started_at && (patchStartsRun(patch) || patch?.is_done === true)) extra.started_at = now;
  if (patch?.is_done === true) extra.finished_at = now;
  if (patch?.is_done === false) extra.finished_at = null;
  return extra;
};

/** Seconds a finished run took, or null when it has no start and end. */
export const runSeconds = (entry) => {
  if (!entry?.started_at || !entry?.finished_at) return null;
  const s = (new Date(entry.finished_at) - new Date(entry.started_at)) / 1000;
  return Number.isFinite(s) && s >= 0 ? Math.round(s) : null;
};

/** 75 -> "1:15", 3700 -> "1:01:40". */
export const formatDuration = (sec) => {
  if (sec === null || sec === undefined) return '—';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};

/** Average and count of the finished runs in a list of entries (null average when none). */
export const averageRun = (entries) => {
  const secs = (entries || []).map(runSeconds).filter((x) => x !== null);
  if (secs.length === 0) return { avg: null, count: 0 };
  return { avg: Math.round(secs.reduce((a, b) => a + b, 0) / secs.length), count: secs.length };
};
