import { useState, useEffect, useMemo } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { buildScoringClasses, buildShowExtraScoringClasses } from '@/lib/scoringClasses';
import { orderBySchedule } from '@/lib/resultsFromScoring';
import { fetchBookForShow, canPostResults, isViewOnlyScoring } from '@/lib/showAccess';

// Same link the Patterns & Scoresheets page uses: the book that belongs to this show.
const bookShowLink = (book) => {
  const bpd = book.project_data || {};
  return bpd.linkedShowProjectId || bpd.linkedProjectId || null;
};

/** Loads a show, its linked pattern book, and the class + judge rows for scoring. */
export function useShowScoringClasses(showId) {
  const { user, isAdmin } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [show, setShow] = useState(null);
  const [book, setBook] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user || !showId) { setIsLoading(false); return; }
      // The book is found by its link to the show, not by owner: a show's admin
      // does not own the book but must see the same classes as the owner.
      const [showRes, linkedBook] = await Promise.all([
        supabase.from('projects').select('id, project_name, project_data, user_id, admins').eq('id', showId).single(),
        fetchBookForShow(supabase, showId, user.id),
      ]);
      if (cancelled) return;
      setShow(showRes.data || null);
      setBook(linkedBook && bookShowLink(linkedBook) === showId ? linkedBook : null);
      setIsLoading(false);
    })();
    return () => { cancelled = true; };
    // user?.id, not `user`: the user object is replaced whenever the browser tab is focused
    // again, but the person is the same, so there is nothing to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, showId]);

  // Pattern-book classes first, then the show's timed / additional performance classes.
  const rows = useMemo(() => {
    const fromBook = book ? buildScoringClasses(book.project_data) : [];
    const seen = new Set(fromBook.map((r) => r.key));
    const extra = buildShowExtraScoringClasses(show?.project_data).filter((r) => !seen.has(r.key));
    // Class number + order come only from the Schedule Layout.
    return orderBySchedule(show?.project_data, [...fromBook, ...extra]);
  }, [book, show]);
  // Only the owner and admins post results; everyone else gets a notice instead of the page.
  const canPost = canPostResults(show, user, isAdmin);
  // View-only: may look at everything but change nothing.
  const viewOnly = isViewOnlyScoring(show, user, isAdmin);
  return { isLoading, show, book, rows, canPost, viewOnly };
}
