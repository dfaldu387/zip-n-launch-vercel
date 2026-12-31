// The database the Scoring Portal screens talk to.
//
// For the show manager this is the normal signed-in Supabase client, nothing changes.
// On a judge's own page (opened from the private link, no login) the page switches it to a
// "judge database" (judgeDb.js) that sends every request through the judge-scoring function,
// which checks the link and only allows that judge's own score sheets.
//
// The score sheet screens import this as `supabase`, so their code did not have to change.
import { supabase } from '@/lib/supabaseClient';

let backend = null;

/** Switch to a judge database (or back to the normal one with null). `homePath` is where "back" goes. */
export const setScoringBackend = (next) => { backend = next || null; };

const current = () => backend || supabase;

export const db = {
  from: (...args) => current().from(...args),
  rpc: (...args) => current().rpc(...args),
};

/** The judge page's own maneuver call, or null for the manager. */
export const judgeManeuvers = () => backend?.maneuvers || null;

/** Where "back to the class list" goes: the manager's portal, or the judge's own page. */
export const scoringHome = (showId) => backend?.homePath || `/horse-show-manager/scoring-portal/${showId}`;
