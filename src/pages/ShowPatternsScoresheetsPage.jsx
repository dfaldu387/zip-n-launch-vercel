import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen, ClipboardList, Loader2, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import PatternBookDialogContent from '@/components/customer-portal/PatternBookDialogContent';
import { supabase } from '@/lib/supabaseClient';
import { syncShowAndBook } from '@/lib/showBookSync';
import { fetchBookForShow } from '@/lib/showAccess';
import SectionAdminButton from '@/components/show/SectionAdminButton';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { lineForScoresheet } from '@/lib/manualResults';
import ShowJudgesPanel from '@/components/scoring/ShowJudgesPanel';

// The link is stored on the BOOK (see ShowWorkspacePage): linkedShowProjectId is
// the workspace's own link, linkedProjectId is what the Pattern Book Builder's
// "Link to Existing Show" step writes. Both mean "this book belongs to that show".
const bookShowLink = (book) => {
  const bpd = book.project_data || {};
  return bpd.linkedShowProjectId || bpd.linkedProjectId || null;
};

/**
 * Patterns & Scoresheets inside a horse show: the same view the Customer Portal
 * opens for a pattern book (Patterns / Score Sheets / Accessory Documents /
 * Complete Pattern Books), reached from the show instead of the portal. It reads
 * the show's linked book directly — nothing is copied.
 */
const ShowPatternsScoresheetsPage = () => {
  const { showId } = useParams();
  const navigate = useNavigate();
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const { rows } = useShowScoringClasses(showId);
  const [isLoading, setIsLoading] = useState(true);
  const [show, setShow] = useState(null);
  const [book, setBook] = useState(null);
  const [associationsData, setAssociationsData] = useState([]);

  const backToShow = useCallback(() => navigate(`/horse-show-manager/show/${showId}`), [navigate, showId]);

  const load = useCallback(async () => {
    if (!user || !showId) { setIsLoading(false); return; }
    const [showRes, linkedBook, assocRes] = await Promise.all([
      supabase.from('projects').select('id, project_name, project_data, user_id').eq('id', showId).single(),
      // By link to the show, not by owner: a show admin must see the owner's book too.
      fetchBookForShow(supabase, showId, user.id),
      supabase.from('associations').select('id, abbreviation, name, logo').order('name'),
    ]);
    let showRow = showRes.data || null;
    let bookRow = linkedBook && bookShowLink(linkedBook) === showId ? linkedBook : null;
    // Same two-way sync as the show workspace, so opening this page directly
    // (a bookmark, a shared link) still shows the book up to date with the show.
    if (showRow && bookRow) {
      const synced = await syncShowAndBook(supabase, showRow, bookRow, user.id);
      showRow = synced.show;
      bookRow = synced.book;
    }
    setShow(showRow);
    setBook(bookRow);
    setAssociationsData(
      (assocRes.data || []).map((a) => ({
        ...a,
        logo_url: a.logo && typeof a.logo === 'string' && a.logo.startsWith('http') ? a.logo : null,
      }))
    );
    setIsLoading(false);
  }, [user, showId]);

  useEffect(() => { load(); }, [load]);

  // Opens the judge line of this score sheet in Results Entry, where the sheet is uploaded and placings are typed.
  const openResults = useCallback((sheet) => {
    const line = lineForScoresheet(sheet, rows);
    if (!line) {
      toast({ title: 'No judge line found for this score sheet', description: 'Assign a judge to the class in the Schedule, then try again.', variant: 'destructive' });
      return;
    }
    navigate(`/horse-show-manager/results-management/${showId}?key=${encodeURIComponent(line.key)}`);
  }, [rows, navigate, showId, toast]);

  const showName = show?.project_name || 'Show';

  return (
    <>
      <Helmet><title>{showName} - Patterns & Scoresheets</title></Helmet>
      {/* 100dvh, not 100vh: iPad Safari's 100vh ignores the browser chrome. */}
      {/* The whole page scrolls when the window is short (a laptop with the dock up,
          a small browser window). Without this the filters + tabs + toolbar ate the
          screen and only two score sheets were reachable. */}
      <div className="h-[100dvh] overflow-y-auto bg-background">
        <Navigation />
        <div className="flex items-center gap-3 border-b px-4 py-2">
          <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground hover:text-foreground" onClick={backToShow}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            Back to show
          </Button>
          <span className="truncate text-sm text-muted-foreground">{showName} · Patterns &amp; Scoresheets</span>
          <div className="ml-auto"><SectionAdminButton showId={showId} sectionKey="patternsScoresheets" /></div>
          <Button variant="outline" size="sm" onClick={() => navigate(`/horse-show-manager/scoring-portal/${showId}?from=patterns`)}>
            <ClipboardList className="mr-1.5 h-4 w-4" />
            Scoring Portal
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate(`/horse-show-manager/results-management/${showId}`)}>
            <Trophy className="mr-1.5 h-4 w-4" />
            Results Entry
          </Button>
        </div>

        {/* Fills the screen under the header, but never shorter than 720px. */}
        <div style={{ height: 'max(720px, calc(100dvh - 7rem))' }}>
          {isLoading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : !book ? (
            <div className="flex h-full flex-col items-center gap-4 overflow-y-auto px-4 py-6 text-center">
              <BookOpen className="h-10 w-10 text-muted-foreground" />
              <p className="text-lg font-medium">No pattern book is linked to this show yet.</p>
              <p className="max-w-md text-sm text-muted-foreground">
                Pick the book once on the show page. After that, Patterns &amp; Scoresheets opens it here.
                You can set the judges below without a pattern book.
              </p>
              <Button onClick={backToShow}>Back to show</Button>
              <ShowJudgesPanel showId={showId} />
            </div>
          ) : (
            <PatternBookDialogContent
              project={book}
              profile={profile}
              user={user}
              associationsData={associationsData}
              onClose={backToShow}
              onRefresh={load}
              onOpenResults={openResults}
            />
          )}
        </div>
      </div>
    </>
  );
};

export default ShowPatternsScoresheetsPage;
