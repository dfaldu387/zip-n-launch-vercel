import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { buildScoringClasses, buildShowExtraScoringClasses, markTiebreakers } from '@/lib/scoringClasses';
import { orderBySchedule } from '@/lib/resultsFromScoring';
import { fetchBookForShow, canPostResults, isViewOnlyScoring } from '@/lib/showAccess';

// Same link the Patterns & Scoresheets page uses: the book that belongs to this show.
const bookShowLink = (book) => {
  const bpd = book.project_data || {};
  return bpd.linkedShowProjectId || bpd.linkedProjectId || null;
};

// Reads every sheet key of one table; the database returns at most 1000 rows at a time.
async function sheetKeys(table, showId, blankOnly) {
  const keys = [];
  for (let from = 0; ; from += 1000) {
    let query = supabase.from(table).select('sheet_key').eq('show_id', String(showId));
    // Sheets with no judge have a key ending in "-".
    if (blankOnly) query = query.like('sheet_key', '%-');
    const { data, error } = await query.order('sheet_key').range(from, from + 999);
    if (error) throw error;
    keys.push(...data.map((d) => d.sheet_key));
    if (data.length < 1000) return keys;
  }
}

/**
 * Sheet keys that hold saved work: horses or results, plus the settings of no-judge sheets.
 * Settings alone do not tie a named judge to a class (they can be copied to every sheet).
 * null = could not be read.
 */
export async function loadScoredKeys(showId) {
  try {
    const found = await Promise.all([
      sheetKeys('scoring_entries', showId),
      sheetKeys('scoring_class_results', showId),
      sheetKeys('scoring_class_settings', showId, true),
    ]);
    return new Set(found.flat());
  } catch (error) {
    console.error('Could not read saved scoring work:', error);
    return null;
  }
}

// Used when saved work cannot be read: treat every no-judge sheet as used.
const EVERY_BLANK_KEY = { has: (key) => key.endsWith('-') };

/** The class + judge rows of a show: pattern book classes first, then timed / additional ones. */
export function buildShowScoringRows(show, book, scoredKeys) {
  const fromBook = book
    ? buildScoringClasses(book.project_data, { showData: show?.project_data, scoredKeys })
    : [];
  const seen = new Set(fromBook.map((r) => r.key));
  const extra = buildShowExtraScoringClasses(show?.project_data, { bookData: book?.project_data, scoredKeys })
    .filter((r) => !seen.has(r.key));
  // Class number + order come only from the Schedule Layout.
  return orderBySchedule(show?.project_data, markTiebreakers([...fromBook, ...extra], show?.project_data));
}

/** Loads a show, its linked pattern book, and the class + judge rows for scoring. */
export function useShowScoringClasses(showId) {
  const { user, isAdmin } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [show, setShow] = useState(null);
  const [book, setBook] = useState(null);
  const [scoredKeys, setScoredKeys] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user || !showId) { setIsLoading(false); return; }
      // The book is found by its link to the show, not by owner: a show's admin
      // does not own the book but must see the same classes as the owner.
      const [showRes, linkedBook, saved] = await Promise.all([
        supabase.from('projects').select('id, project_name, project_data, user_id, admins').eq('id', showId).single(),
        fetchBookForShow(supabase, showId, user.id),
        loadScoredKeys(showId),
      ]);
      if (cancelled) return;
      setScoredKeys(saved || EVERY_BLANK_KEY);
      setShow(showRes.data || null);
      setBook(linkedBook && bookShowLink(linkedBook) === showId ? linkedBook : null);
      setIsLoading(false);
    })();
    return () => { cancelled = true; };
    // user?.id, not `user`: the user object is replaced whenever the browser tab is focused
    // again, but the person is the same, so there is nothing to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, showId]);

  const rows = useMemo(() => buildShowScoringRows(show, book, scoredKeys), [book, show, scoredKeys]);
  // Only the owner and admins post results; everyone else gets a notice instead of the page.
  const canPost = canPostResults(show, user, isAdmin);
  // View-only: may look at everything but change nothing.
  const viewOnly = isViewOnlyScoring(show, user, isAdmin);
  return { isLoading, show, setShow, setScoredKeys, book, rows, canPost, viewOnly };
}
