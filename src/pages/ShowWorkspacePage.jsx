import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import Navigation from '@/components/Navigation';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  ArrowLeft, Loader2, Calendar, MapPin,
  CalendarDays, FileText, FileBarChart, DollarSign, LayoutGrid, Building2,
  Radio, Award, Edit, ChevronRight, Users, ClipboardList,
  BarChart3, Warehouse, Check, Lock, Circle, ChevronDown, BookOpen,
  Download, Unlock, ShieldAlert, Link2, Plus, Globe, MoreHorizontal, SlidersHorizontal, EyeOff, Star, ArrowUp, ArrowDown,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Checkbox } from '@/components/ui/checkbox';
import { emptyPrefs, toggleAdded, toggleFavorite, moveTool, moveBucket, orderTools, orderBuckets, loadDashboardPrefs, saveDashboardPrefs } from '@/lib/dashboardPrefs';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useToast } from '@/components/ui/use-toast';
import { generateShowPacketPdf } from '@/lib/showPacketPdfGenerator';
import { getAllClassItems } from '@/lib/showBillUtils';
import { useModuleStatus } from '@/hooks/useModuleStatus';
import { MODULE_STATUS, STATUS_META, migrateLegacyStatus, canGeneratePdf } from '@/lib/moduleStatusService';
import { syncShowAndBook, computeScheduleChanges } from '@/lib/showBookSync';
import { findScheduleMismatches, hasMismatch } from '@/lib/scheduleBookDiff';
import { NOT_ARCHIVED_FILTER } from '@/lib/archivedProjects';
import { fetchBooksLinkedToShows, getShowAccess } from '@/lib/showAccess';
import { SHOW_SECTIONS, SECTION_ALSO_OPENED_BY } from '@/lib/showSections';
import ManageAccessDialog from '@/components/show/ManageAccessDialog';
import { ModuleStatusBadge } from '@/components/show-builder/ModuleStatusBadge';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

/* ── Module card ── */

const ModuleCard = ({ icon: Icon, title, description, to, onClick, color = 'blue', status, statusReadOnly, statusReadOnlyReason, moduleKey, onStatusChange, comingSoon, isShowLocked, isSectionLocked, noStatus, needsReview, adminCount, onOpenAdmins, onRemoveFromDashboard, isFavorite, onToggleFavorite, onMoveUp, onMoveDown }) => {
  const { toast } = useToast();
  const colorMap = {
    blue: 'bg-blue-100 dark:bg-blue-950/40 text-blue-600',
    emerald: 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600',
    amber: 'bg-amber-100 dark:bg-amber-950/40 text-amber-600',
    violet: 'bg-violet-100 dark:bg-violet-950/40 text-violet-600',
    rose: 'bg-rose-100 dark:bg-rose-950/40 text-rose-600',
    sky: 'bg-sky-100 dark:bg-sky-950/40 text-sky-600',
    indigo: 'bg-indigo-100 dark:bg-indigo-950/40 text-indigo-600',
  };

  const meta = STATUS_META[status] || STATUS_META[MODULE_STATUS.NOT_STARTED];
  const borderClass = meta.borderColor || '';

  const handleClick = (e) => {
    if (comingSoon) {
      e.preventDefault();
      toast({ title: 'Coming Soon!', description: "This feature isn't implemented yet — stay tuned!" });
    } else if (isShowLocked) {
      e.preventDefault();
      toast({ title: 'Show Locked', description: 'Unlock the show to access this module.', variant: 'destructive' });
    } else if (isSectionLocked) {
      e.preventDefault();
      toast({ title: 'Not in your access', description: "You can see this section, but you haven't been granted access to it. Ask the show owner to add it in Manage Access.", variant: 'destructive' });
    }
  };

  const isClickable = !comingSoon && !isShowLocked && !isSectionLocked;
  // A module can either navigate (`to`) or run an action (`onClick`) —
  // the Pattern Book card uses the action form when no book is linked yet.
  let Wrapper = 'div';
  let wrapperProps = { onClick: handleClick };
  if (isClickable && onClick) {
    // A div, not a <button> — the status badge inside is itself a button and
    // nesting buttons is invalid HTML.
    Wrapper = 'div';
    wrapperProps = {
      role: 'button',
      tabIndex: 0,
      onClick,
      onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e); } },
    };
  } else if (isClickable) {
    Wrapper = Link;
    wrapperProps = { to };
  }

  return (
    <Wrapper {...wrapperProps} className="block">
      <div className={cn(
        'flex items-center gap-3 rounded-lg border bg-card px-3 py-2 transition-all',
        isClickable ? 'cursor-pointer hover:border-blue-300 hover:shadow-sm' : 'cursor-not-allowed',
        comingSoon && 'hover:border-amber-300 cursor-pointer',
        borderClass,
        isFavorite && 'border-green-500 ring-1 ring-green-500/40',
        isShowLocked && !comingSoon && 'opacity-75',
        isSectionLocked && !comingSoon && 'opacity-50 grayscale-[40%]',
      )}>
        <div className={cn('p-1.5 rounded-md shrink-0', colorMap[color] || colorMap.blue)}>
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1 flex items-center gap-x-3 gap-y-0.5 flex-wrap sm:flex-nowrap">
          <h3 className="font-semibold text-sm text-foreground shrink-0">{title}</h3>
          {isFavorite && <Star className="h-3.5 w-3.5 shrink-0 fill-green-500 text-green-500" aria-label="Favorite" />}
          <p className="hidden md:block min-w-0 flex-1 truncate text-xs text-muted-foreground" title={description}>{description}</p>
          {needsReview && (
            <Badge variant="outline" className="text-xs bg-amber-50 text-amber-800 border-amber-300 shrink-0">Needs review: does not match the Schedule</Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenAdmins && (
            <button
              type="button"
              title="Who can open this section — click to view or add admins"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onOpenAdmins(); }}
              className="flex items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground hover:text-blue-600 hover:border-blue-300 transition-colors"
            >
              <Users className="h-3 w-3" />
              <span>{adminCount}</span>
            </button>
          )}
          {!comingSoon && !noStatus && (
            <ModuleStatusBadge
              status={status}
              moduleKey={moduleKey}
              isShowLocked={isShowLocked || isSectionLocked}
              onStatusChange={onStatusChange}
              readOnly={statusReadOnly}
              readOnlyReason={statusReadOnlyReason}
            />
          )}
          {onRemoveFromDashboard && (
            // Personal view setting, so it stays usable on a locked show.
            // Menu events are stopped so they never open the card's link.
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={`Options for ${title}`}
                  title="Dashboard options"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onSelect={() => onToggleFavorite()}>
                  <Star className={cn('mr-2 h-4 w-4', isFavorite && 'fill-green-500 text-green-500')} />
                  {isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!onMoveUp} onSelect={() => onMoveUp?.()}>
                  <ArrowUp className="mr-2 h-4 w-4" />
                  Move up
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!onMoveDown} onSelect={() => onMoveDown?.()}>
                  <ArrowDown className="mr-2 h-4 w-4" />
                  Move down
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onRemoveFromDashboard()}>
                  <EyeOff className="mr-2 h-4 w-4" />
                  Remove from dashboard
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <ChevronRight className={cn('h-4 w-4', (isShowLocked || isSectionLocked) ? 'text-muted-foreground/30' : 'text-muted-foreground')} />
        </div>
      </div>
    </Wrapper>
  );
};

/* ── Pattern book linking ──
 * A show and its pattern book are two separate `projects` rows. The link is
 * stored on the BOOK (`project_data.linkedShowProjectId`) so there is a single
 * source of truth — the Pattern Book Builder's own "Link to Existing Show"
 * step writes `linkedProjectId`, which we also honour.
 */
const bookShowLink = (book) => {
  const bpd = book.project_data || {};
  return bpd.linkedShowProjectId || bpd.linkedProjectId || null;
};

const findLinkedPatternBook = (showId, books) =>
  books.find((b) => bookShowLink(b) === showId) || null;

/**
 * Pattern books carry their own status vocabulary (with legacy spellings).
 * Translate it into the workspace's 5-status system so the Pattern Book card
 * mirrors the real book instead of tracking a separate value.
 */
const bookStatusToModuleStatus = (raw) => {
  const s = (raw || '').toLowerCase();
  if (['final', 'publication', 'published'].includes(s)) return MODULE_STATUS.PUBLISHED;
  if (['locked', 'lock & approve mode'].includes(s)) return MODULE_STATUS.LOCKED;
  if (s === 'draft') return MODULE_STATUS.DRAFT;
  if (s === 'in progress') return MODULE_STATUS.IN_PROGRESS;
  return MODULE_STATUS.NOT_STARTED;
};

/** Name of the *other* show a book is already attached to, or null. */
const otherShowFor = (book, showId, shows) => {
  const linked = bookShowLink(book);
  if (!linked || linked === showId) return null;
  const owner = shows.find((s) => s.id === linked);
  return owner ? (owner.project_name || 'another show') : null;
};

/* ── Page ── */

const ShowWorkspacePage = () => {
  const { showId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();
  const [show, setShow] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [linkedContracts, setLinkedContracts] = useState([]);
  const [associationsData, setAssociationsData] = useState([]);
  const [isGeneratingPacket, setIsGeneratingPacket] = useState(false);
  const [patternBooks, setPatternBooks] = useState([]);
  const [myShows, setMyShows] = useState([]);
  const [isLinkDialogOpen, setIsLinkDialogOpen] = useState(false);
  const [linkingBookId, setLinkingBookId] = useState(null);
  // Admin pop-up: { sectionKey } for one tool card, { sectionKey: null } for the whole list.
  const [adminDialog, setAdminDialog] = useState(null);
  // The top-bar menu links here with ?access=1 to open Access Management directly.
  const [searchParams, setSearchParams] = useSearchParams();
  const wantsAccess = searchParams.get('access') === '1';

  useEffect(() => {
    const fetchShow = async () => {
      if (!user || !showId) { setIsLoading(false); return; }

      const [showRes, contractsRes, booksRes, showsRes, linkedBooks] = await Promise.all([
        // No user_id filter — RLS policy allows owner OR admin
        supabase
          .from('projects')
          .select('id, project_name, project_data, status, created_at, user_id, admins')
          .eq('id', showId)
          .single(),
        supabase
          .from('projects')
          .select('id, project_data, status')
          .eq('user_id', user.id)
          .eq('project_type', 'contract')
          .filter('project_data->>linkedProjectId', 'eq', showId),
        supabase
          .from('projects')
          .select('id, project_name, project_data, status')
          .eq('user_id', user.id)
          .eq('project_type', 'pattern_book')
          .or(NOT_ARCHIVED_FILTER)
          .order('created_at', { ascending: false }),
        supabase
          .from('projects')
          .select('id, project_name')
          .eq('user_id', user.id)
          .eq('project_type', 'show'),
        // The owner's book linked to this show, for an admin who does not own it.
        fetchBooksLinkedToShows(supabase, [showId]),
      ]);

      let showRow = !showRes.error ? showRes.data : null;
      const ownBooks = booksRes.data || [];
      let bookRows = [...ownBooks, ...linkedBooks.filter((b) => b.mode !== 'archived' && !ownBooks.some((o) => o.id === b.id))];

      // Show <-> linked pattern book: fill each side's EMPTY fields from the
      // other, so nothing is typed twice. Filled fields are never overwritten.
      const pairedBook = showRow ? findLinkedPatternBook(showId, bookRows) : null;
      if (showRow && pairedBook) {
        const synced = await syncShowAndBook(supabase, showRow, pairedBook, user.id);
        showRow = synced.show;
        bookRows = bookRows.map((b) => (b.id === synced.book.id ? synced.book : b));
      }

      if (showRow) {
        setShow(showRow);
      }
      setLinkedContracts(contractsRes.data || []);
      setPatternBooks(bookRows);
      setMyShows(showsRes.data || []);

      // Fetch associations for packet generator
      const { data: assocs } = await supabase.from('associations').select('*');
      if (assocs) setAssociationsData(assocs);

      setIsLoading(false);
    };
    fetchShow();
  }, [user, showId]);

  // ── Module status system (hooks must be before early returns) ──
  const handleProjectDataChange = useCallback((updatedProjectData) => {
    setShow(prev => ({ ...prev, project_data: updatedProjectData }));
  }, []);

  const {
    moduleStatuses,
    isShowLocked,
    isSaving: isStatusSaving,
    changeModuleStatus,
    lockShow,
    unlockShow,
    getModuleStatus: getStatus,
    getModulePdfAllowed,
  } = useModuleStatus({
    projectData: show?.project_data,
    showId,
    onProjectDataChange: handleProjectDataChange,
  });

  // Attach a pattern book to this show, then open it. Any book previously
  // pointing at this show is detached first so the link stays one-to-one.
  const handleLinkPatternBook = useCallback(async (book) => {
    setLinkingBookId(book.id);
    try {
      const stale = patternBooks.filter((b) => b.id !== book.id && bookShowLink(b) === showId);
      for (const b of stale) {
        const bpd = b.project_data || {};
        const cleared = { ...bpd, linkedShowProjectId: null };
        // linkedProjectId doubles as the auto-fill source — only clear it when
        // it is what was pointing at this show.
        if (bpd.linkedProjectId === showId) cleared.linkedProjectId = null;
        await supabase.from('projects').update({ project_data: cleared }).eq('id', b.id);
      }

      const { error } = await supabase
        .from('projects')
        .update({ project_data: { ...(book.project_data || {}), linkedShowProjectId: showId } })
        .eq('id', book.id);
      if (error) throw error;

      // First fill: whichever side is empty picks up the other's details.
      if (show) {
        await syncShowAndBook(
          supabase,
          show,
          { ...book, project_data: { ...(book.project_data || {}), linkedShowProjectId: showId } },
          user?.id,
        );
      }

      toast({
        title: 'Pattern book linked',
        description: `"${book.project_name || 'Untitled'}" now opens straight from this show.`,
      });
      setIsLinkDialogOpen(false);
      navigate(`/pattern-book-builder/${book.id}`);
    } catch (err) {
      console.error('Failed to link pattern book:', err);
      toast({ title: 'Could not link pattern book', description: err.message, variant: 'destructive' });
    } finally {
      setLinkingBookId(null);
    }
  }, [patternBooks, showId, navigate, toast, show, user?.id]);

  const handleGeneratePacket = useCallback(async () => {
    if (!show?.project_data) return;
    setIsGeneratingPacket(true);
    try {
      const pd = show.project_data;
      const allClassItems = getAllClassItems(pd);
      await generateShowPacketPdf(pd, { allClassItems, associationsData });
      toast({ title: 'Show Packet Generated', description: 'Your PDF has been downloaded.' });
    } catch (err) {
      console.error('Failed to generate show packet:', err);
      toast({ title: 'Generation Failed', description: err.message, variant: 'destructive' });
    } finally {
      setIsGeneratingPacket(false);
    }
  }, [show, associationsData, toast]);

  useEffect(() => {
    if (!wantsAccess || !show) return;
    setAdminDialog({ sectionKey: null });
    setSearchParams({}, { replace: true });
  }, [wantsAccess, show, setSearchParams]);

  // Personal dashboard setup. `null` = never customized, so every tool is shown as before.
  const [dashPrefs, setDashPrefs] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [showAllTools, setShowAllTools] = useState(false);
  const [bucketOpen, setBucketOpen] = useState({});
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  useEffect(() => {
    if (!user?.id) return undefined;
    let cancelled = false;
    loadDashboardPrefs(supabase, user.id)
      .then((p) => { if (!cancelled) setDashPrefs(p); })
      .catch((err) => console.error('Could not load dashboard setup:', err));
    return () => { cancelled = true; };
  }, [user?.id]);

  // Apply a change right away, save it, and put the old setup back if saving fails.
  const changeDashPrefs = (makeNext, allKeys) => {
    const before = dashPrefs;
    const base = before || { ...emptyPrefs(), added: allKeys };
    const next = makeNext(base);
    setDashPrefs(next);
    saveDashboardPrefs(supabase, user.id, next).catch((err) => {
      console.error('Could not save dashboard setup:', err);
      setDashPrefs(before);
      toast({ title: 'Could not save your dashboard', description: 'Please try again.', variant: 'destructive' });
    });
  };

  if (isLoading) {
    return (
      <>
        <Navigation />
        <div className="flex h-[60vh] items-center justify-center">
          <Loader2 className="h-10 w-10 animate-spin text-blue-500" />
        </div>
      </>
    );
  }

  if (!show) {
    return (
      <>
        <Navigation />
        <div className="flex h-[60vh] flex-col items-center justify-center gap-4">
          <p className="text-lg text-muted-foreground">Show not found.</p>
          <Button variant="outline" onClick={() => navigate('/horse-show-manager')}>
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Shows
          </Button>
        </div>
      </>
    );
  }

  const pd = show.project_data || {};
  const showName = show.project_name || 'Untitled Show';
  const showNumber = pd.showNumber;
  const displayName = `${showName}${showNumber ? ` #${showNumber}` : ''}`;
  const linkedBook = findLinkedPatternBook(showId, patternBooks);
  const bookNeedsReview = !!linkedBook && (
    !!linkedBook.project_data?.scheduleNotice
    || computeScheduleChanges(pd, linkedBook.project_data).length > 0
    || hasMismatch(findScheduleMismatches(pd, linkedBook.project_data))
  );

  const modules = [
    {
      section: 'Show Setup',
      items: [
        { key: 'editWizard', icon: Edit, title: 'Schedule & Arena Setup', description: 'Edit associations, disciplines, classes, details, arenas, schedule, and show bill.', to: `/horse-show-manager/edit/${showId}`, color: 'blue' },
        {
          key: 'patternBook',
          icon: BookOpen,
          title: 'Pattern Book',
          description: linkedBook
            ? `Opens "${linkedBook.project_name || 'Untitled'}" — pattern PDFs and score sheets.`
            : 'Choose which pattern book belongs to this show.',
          color: 'indigo',
          needsReview: bookNeedsReview,
          // Status is owned by the book itself — mirror it, don't edit it here.
          ...(linkedBook
            ? {
                to: `/pattern-book-builder/${linkedBook.id}`,
                status: bookStatusToModuleStatus(linkedBook.status),
                statusReadOnly: true,
                statusReadOnlyReason: `This status comes from the pattern book "${linkedBook.project_name || 'Untitled'}". Open the Pattern Book Builder to change it.`,
              }
            : { onClick: () => setIsLinkDialogOpen(true) }),
        },
        { key: 'feeStructure', icon: DollarSign, title: 'Fee Structure & Sponsors', description: 'Configure entry fees, stall fees, and sponsor levels.', to: `/horse-show-manager/fee-structure/${showId}`, color: 'blue' },
        { key: 'showStructure', icon: DollarSign, title: 'Show Structure & Expenses', description: 'Manage show expenses, fee structures, and sponsors.', to: `/horse-show-manager/show-structure-expenses/${showId}`, color: 'blue' },
      ],
    },
    {
      section: 'Employee Management',
      items: [
        { key: 'budgeting', icon: DollarSign, title: 'Employee Budgeting Tool', description: 'Plan and track employee budgets and compensation.', to: `/horse-show-manager/employee-budgeting/${showId}`, color: 'emerald' },
        { key: 'employeeScheduling', icon: LayoutGrid, title: 'Employee / Arena Scheduling', description: 'Assign employees to arenas and time slots.', to: `/horse-show-manager/employee-scheduling/${showId}`, color: 'emerald' },
        { key: 'contracts', icon: FileText, title: 'Contract Management', description: 'Create and manage employee contracts for this show.', to: `/horse-show-manager/employee-management/contracts?showId=${showId}`, color: 'emerald' },
        // Reports only read the show, so no status badge, and a locked show does not block it.
        { key: 'employeeReports', icon: FileBarChart, title: 'Reports Center', description: 'Budget, staffing, travel and contract reports to preview, print or export.', to: `/horse-show-manager/employee-reports/${showId}`, color: 'emerald', noStatus: true },
      ],
    },
    {
      section: 'Show Management',
      items: [
        {
          key: 'patternsScoresheets',
          icon: BookOpen,
          title: 'Patterns & Scoresheets',
          description: 'Pull pattern books and score sheets for the whole show.',
          color: 'indigo',
          // Opens the in-show page. With no book linked yet, ask which one first.
          ...(linkedBook
            ? { to: `/horse-show-manager/patterns-scoresheets/${showId}` }
            : { onClick: () => setIsLinkDialogOpen(true) }),
        },
        // accessKeys: a Section Admin who already has one of these sections may open it.
        { key: 'scoringPortal', icon: FileBarChart, title: 'Scoring Portal', description: 'Score classes live, run time sheets and print class sheets.', to: `/horse-show-manager/scoring-portal/${showId}?from=show`, color: 'indigo', noStatus: true, blockedByShowLock: true, accessKeys: ['patternsScoresheets', 'results'] },
        { key: 'results', icon: ClipboardList, title: 'Results Entry', description: 'Enter class results, placings, and scores from the schedule.', to: `/horse-show-manager/results-management/${showId}`, color: 'amber' },
        { key: 'awards', icon: Award, title: 'Awards Management', description: 'Configure awards, ribbons, and trophies.', to: `/horse-show-manager/awards-management/${showId}`, color: 'violet' },
        { key: 'equipment', icon: Radio, title: 'Equipment Management', description: 'Plan and track equipment needs across arenas.', to: `/horse-show-manager/equipment-planning/${showId}`, color: 'amber' },
        { key: 'financials', icon: BarChart3, title: 'Financials & Analytics', description: 'View financial projections, revenue, and analytics.', to: `/horse-show-manager/financials/${showId}`, color: 'rose' },
        // Same saved data as Housing and the Pattern Book; stays editable on a locked show, as Step 8 does.
        { key: 'publicBranding', icon: Globe, title: 'Event & Public Branding Links', description: 'Cover image, public page details, booking link and QR code.', to: `/horse-show-manager/public-branding/${showId}`, color: 'sky', noStatus: true, accessKeys: ['housing'] },
      ],
    },
    {
      section: 'Facility Management',
      items: [
        { key: 'housing', icon: Warehouse, title: 'Stalling & Grounds Manager', description: 'Manage stalls, pens, RV hookups, camping, and support spaces.', to: `/horse-show-manager/housing-grounds-manager/${showId}`, color: 'sky' },
      ],
    },
  ];

  // Compute status for each module (using new 5-status system with migration)
  const modulesWithStatus = modules.map(section => ({
    ...section,
    items: section.items.map(item => ({
      ...item,
      // A module may supply its own status (Pattern Book mirrors its book).
      status: item.status ?? getStatus(item.key),
    })),
  }));

  // A Section Admin sees every tool card, but only the ones they've been
  // scoped to in Manage Access are clickable — the rest render grayed out so
  // they know the tool exists without being able to open it. Matched by
  // user_id when available, falling back to email for someone invited by
  // address before they had an account (see Manage Access on the Horse Show
  // Manager list page). The owner and Full Admins are unaffected.
  const access = getShowAccess(show, user);
  const isSectionOnlyAdmin = access.role === 'section_admin';
  const mySections = access.sections;
  // Only the owner and Full Admins may change who has access; everyone else just views it.
  const canManageAccess = access.canManage;
  const allAdmins = Array.isArray(show?.admins) ? show.admins : [];
  const fullAdmins = allAdmins.filter(a => (a.role || 'full_admin') === 'full_admin');
  const adminCountFor = (key) => {
    const keys = [key, ...(SECTION_ALSO_OPENED_BY[key] || [])];
    return fullAdmins.length + allAdmins.filter(a => a.role === 'section_admin' && (a.sections || []).some((s) => keys.includes(s))).length;
  };
  // Tools this person can put on the dashboard. A Section Admin only gets the ones they can open.
  const canOpenTool = (mod) => !isSectionOnlyAdmin || [mod.key, ...(mod.accessKeys || [])].some((k) => mySections.includes(k));
  const pickableSections = modulesWithStatus
    .map((section) => ({ ...section, items: section.items.filter(canOpenTool) }))
    .filter((section) => section.items.length > 0);
  const allToolKeys = pickableSections.flatMap((s) => s.items.map((m) => m.key));
  const isCustomized = !!dashPrefs;
  const onDashboard = (key) => !isCustomized || dashPrefs.added.includes(key);
  const filterActive = isCustomized && !showAllTools;
  // Never customized (or "Show all tools" on) = every card, exactly as before.
  const favoriteKeys = dashPrefs?.favorites || [];
  const filteredModules = (filterActive
    ? modulesWithStatus.map((section) => ({ ...section, items: section.items.filter((m) => dashPrefs.added.includes(m.key)) }))
    : modulesWithStatus
  )
    .map((section) => (favoritesOnly && favoriteKeys.length > 0 ? { ...section, items: section.items.filter((m) => favoriteKeys.includes(m.key)) } : section))
    .filter((section) => section.items.length > 0);
  // Saved order: buckets in the user's order, favorites on top inside each bucket.
  const bucketNames = orderBuckets(filteredModules.map((s) => s.section), dashPrefs);
  const visibleModules = bucketNames.map((name) => {
    const section = filteredModules.find((s) => s.section === name);
    const keys = orderTools(section.items.map((m) => m.key), dashPrefs, name);
    return { ...section, items: keys.map((k) => section.items.find((m) => m.key === k)) };
  });
  const hiddenCount = isCustomized ? allToolKeys.filter((k) => !dashPrefs.added.includes(k)).length : 0;
  const addedCount = allToolKeys.length - hiddenCount;
  // A customized dashboard starts with its buckets closed; click a name to open it.
  const isBucketOpen = (name) => bucketOpen[name] ?? !filterActive;
  const toggleBucket = (name) => setBucketOpen((prev) => ({ ...prev, [name]: !isBucketOpen(name) }));

  return (
    <>
      <Helmet>
        <title>{displayName} - Show Workspace</title>
      </Helmet>
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="container mx-auto px-4 py-8 max-w-5xl">
          {/* Back + header */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8"
          >
            <Button
              variant="ghost"
              size="sm"
              className="mb-4 -ml-2 text-muted-foreground hover:text-foreground"
              onClick={() => navigate('/horse-show-manager')}
            >
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              All Shows
            </Button>

            {/* Stacks on tablet/phone — side by side the title + 3 action buttons
                overflowed the viewport and pushed the page sideways. */}
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
              <div className="min-w-0">
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground mb-2 break-words">
                  {displayName}
                </h1>
                <div className="flex items-center gap-3 text-sm text-muted-foreground flex-wrap">
                  {pd.startDate && (
                    <span className="flex items-center gap-1.5">
                      <Calendar className="h-4 w-4" />
                      {pd.startDate}{pd.endDate && pd.endDate !== pd.startDate ? ` — ${pd.endDate}` : ''}
                    </span>
                  )}
                  {pd.venueName && (
                    <span className="flex items-center gap-1.5">
                      <MapPin className="h-4 w-4" />
                      {pd.venueName}
                    </span>
                  )}
                  {isShowLocked && (
                    <Badge variant="outline" className="text-xs bg-red-50 text-red-700 border-red-300 flex items-center gap-1">
                      <ShieldAlert className="h-3 w-3" />
                      Show Locked
                    </Badge>
                  )}
                  {!isShowLocked && (
                    <Badge
                      variant="outline"
                      className={cn('text-xs',
                        show.status === 'published' && 'bg-emerald-50 text-emerald-700 border-emerald-300',
                        show.status === 'locked' && 'bg-amber-50 text-amber-700 border-amber-300',
                        (!show.status || show.status === 'draft') && 'bg-blue-50 text-blue-700 border-blue-300'
                      )}
                    >
                      {show.status || 'draft'}
                    </Badge>
                  )}
                </div>
              </div>
              {/* Whole-show controls (lock, packet PDF, edit wizard) — a Section
                  Admin only gets their scoped tool cards below, not these. */}
              {!isSectionOnlyAdmin && (
              <div className="flex items-center gap-2 flex-wrap lg:shrink-0">
                {/* Show Lock/Unlock Toggle */}
                {isShowLocked ? (
                  <Button
                    variant="outline"
                    onClick={unlockShow}
                    disabled={isStatusSaving}
                    className="border-red-300 text-red-600 hover:bg-red-50"
                  >
                    <Unlock className="mr-2 h-4 w-4" />
                    Unlock Show
                  </Button>
                ) : (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          onClick={lockShow}
                          disabled={isStatusSaving}
                          className="border-amber-300 text-amber-600 hover:bg-amber-50"
                        >
                          <Lock className="mr-2 h-4 w-4" />
                          Lock Show
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Lock all modules to prevent edits</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}

                {/* Access Management (owner + Full Admins): who can open what, and later the access emails */}
                {canManageAccess && (
                  <Button
                    variant="outline"
                    onClick={() => setAdminDialog({ sectionKey: null })}
                    className="border-violet-300 text-violet-600 hover:bg-violet-50"
                  >
                    <Users className="mr-2 h-4 w-4" />
                    Access Management
                  </Button>
                )}

                {/* Show Packet PDF */}
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        onClick={handleGeneratePacket}
                        disabled={isGeneratingPacket}
                        className="border-blue-300 text-blue-600 hover:bg-blue-50"
                      >
                        {isGeneratingPacket ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="mr-2 h-4 w-4" />
                        )}
                        {isGeneratingPacket ? 'Generating...' : 'Show Packet'}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Generate a comprehensive PDF of all show data</TooltipContent>
                  </Tooltip>
                </TooltipProvider>

                {/* Edit Show */}
                <Button
                  onClick={() => {
                    if (isShowLocked) {
                      toast({ title: 'Show Locked', description: 'Unlock the show to edit.', variant: 'destructive' });
                      return;
                    }
                    navigate(`/horse-show-manager/edit/${showId}`);
                  }}
                  disabled={isShowLocked}
                  className={cn('text-white', isShowLocked ? 'bg-gray-400' : 'bg-blue-500 hover:bg-blue-600')}
                >
                  <Edit className="mr-2 h-4 w-4" />
                  Edit Show
                </Button>
              </div>
              )}
            </div>
          </motion.div>

          {/* Show stats bar */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5"
          >
            {[
              { label: 'Disciplines', value: (pd.disciplines || []).length, icon: ClipboardList },
              { label: 'Arenas', value: (pd.arenas || []).length, icon: Building2 },
              { label: 'Officials', value: (pd.officials || []).length, icon: Users },
              { label: 'Staff', value: (pd.staff || []).length, icon: Users },
            ].map((stat) => {
              const StatIcon = stat.icon;
              return (
                <Card key={stat.label}>
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/30">
                      <StatIcon className="h-4 w-4 text-blue-600" />
                    </div>
                    <div>
                      <p className="text-xl font-bold text-foreground">{stat.value}</p>
                      <p className="text-xs text-muted-foreground">{stat.label}</p>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </motion.div>

          {/* Show-level lock banner */}
          {isShowLocked && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.09 }}
              className="mb-6"
            >
              <Card className="border-red-200 bg-red-50/50 dark:bg-red-950/20 dark:border-red-800">
                <CardContent className="p-4 flex items-center gap-3">
                  <ShieldAlert className="h-5 w-5 text-red-500 shrink-0" />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-red-700 dark:text-red-400">Show is Globally Locked</p>
                    <p className="text-xs text-red-600/80 dark:text-red-400/70 mt-0.5">All modules are read-only. No edits or status changes are allowed until the show is unlocked.</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={unlockShow} disabled={isStatusSaving} className="border-red-300 text-red-600 hover:bg-red-100 shrink-0">
                    <Unlock className="h-3.5 w-3.5 mr-1.5" />
                    Unlock
                  </Button>
                </CardContent>
              </Card>
            </motion.div>
          )}

          {/* Dashboard controls */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {isCustomized ? `${addedCount} of ${allToolKeys.length} tools on your dashboard` : `All ${allToolKeys.length} tools shown`}
            </p>
            <div className="flex items-center gap-2">
              {favoriteKeys.length > 0 && (
                <Button
                  variant={favoritesOnly ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setFavoritesOnly((v) => !v)}
                  className={favoritesOnly ? 'bg-green-600 hover:bg-green-700 text-white' : 'border-green-300 text-green-700 hover:bg-green-50'}
                >
                  <Star className={cn('mr-1.5 h-3.5 w-3.5', !favoritesOnly && 'fill-green-500 text-green-500')} />
                  Favorites ({favoriteKeys.length})
                </Button>
              )}
              {isCustomized && hiddenCount > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setShowAllTools((v) => !v)}>
                  {showAllTools ? 'Show my dashboard' : `Show all tools (${hiddenCount} hidden)`}
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setCustomizeOpen(true)}>
                <SlidersHorizontal className="mr-1.5 h-3.5 w-3.5" />
                Customize dashboard
              </Button>
            </div>
          </div>

          {visibleModules.length === 0 && (
            <Card className="mb-5 border-dashed">
              <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
                <p className="text-sm text-muted-foreground">Your dashboard is empty. Pick the tools you want to see here.</p>
                <Button size="sm" onClick={() => setCustomizeOpen(true)}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Add tools
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Module sections */}
          {visibleModules.map((section, sIdx) => (
            <motion.div
              key={section.section}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + sIdx * 0.05 }}
              className="mb-5"
            >
              <div className="mb-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleBucket(section.section)}
                  aria-expanded={isBucketOpen(section.section)}
                  className="flex flex-1 items-center gap-1.5 text-left"
                >
                  <ChevronDown className={cn('h-4 w-4 text-muted-foreground transition-transform', !isBucketOpen(section.section) && '-rotate-90')} />
                  <h2 className="text-base font-bold text-foreground">{section.section}</h2>
                  <span className="text-xs text-muted-foreground">({section.items.length})</span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Options for ${section.section}`}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      disabled={sIdx === 0}
                      onSelect={() => changeDashPrefs((p) => moveBucket(p, bucketNames, section.section, -1), allToolKeys)}
                    >
                      <ArrowUp className="mr-2 h-4 w-4" />
                      Move section up
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={sIdx === visibleModules.length - 1}
                      onSelect={() => changeDashPrefs((p) => moveBucket(p, bucketNames, section.section, 1), allToolKeys)}
                    >
                      <ArrowDown className="mr-2 h-4 w-4" />
                      Move section down
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {isBucketOpen(section.section) && (
              <div className="flex flex-col gap-1.5">
                {section.items.map((mod, mIdx) => {
                  const shownKeys = section.items.map((m) => m.key);
                  const isFav = favoriteKeys.includes(mod.key);
                  const prev = section.items[mIdx - 1];
                  const next = section.items[mIdx + 1];
                  // Favorites stay on top, so a move only works inside the same group.
                  const canUp = !!prev && favoriteKeys.includes(prev.key) === isFav;
                  const canDown = !!next && favoriteKeys.includes(next.key) === isFav;
                  return (
                  <ModuleCard
                    key={mod.title}
                    {...mod}
                    moduleKey={mod.key}
                    onStatusChange={changeModuleStatus}
                    isShowLocked={isShowLocked && (!mod.noStatus || mod.blockedByShowLock)}
                    isSectionLocked={isSectionOnlyAdmin && ![mod.key, ...(mod.accessKeys || [])].some((k) => mySections.includes(k))}
                    adminCount={adminCountFor(mod.key)}
                    onOpenAdmins={SHOW_SECTIONS.some((sec) => sec.key === mod.key) ? () => setAdminDialog({ sectionKey: mod.key }) : undefined}
                    onRemoveFromDashboard={canOpenTool(mod) ? () => changeDashPrefs((p) => (p.added.includes(mod.key) ? toggleAdded(p, mod.key) : p), allToolKeys) : undefined}
                    isFavorite={isFav}
                    onToggleFavorite={() => changeDashPrefs((p) => toggleFavorite(p.added.includes(mod.key) ? p : { ...p, added: [...p.added, mod.key] }, mod.key), allToolKeys)}
                    onMoveUp={canUp ? () => changeDashPrefs((p) => moveTool(p, section.section, shownKeys, mod.key, -1), allToolKeys) : undefined}
                    onMoveDown={canDown ? () => changeDashPrefs((p) => moveTool(p, section.section, shownKeys, mod.key, 1), allToolKeys) : undefined}
                  />
                  );
                })}
              </div>
              )}
            </motion.div>
          ))}

        </main>
      </div>

      {/* Pick which tools appear on your dashboard (saved for you, all shows) */}
      <Dialog open={customizeOpen} onOpenChange={setCustomizeOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] flex flex-col gap-4 overflow-hidden">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <SlidersHorizontal className="h-5 w-5 text-primary" />
              Customize your dashboard
            </DialogTitle>
            <DialogDescription>
              Tick the tools you want on your dashboard. Hidden tools are still reachable from the top menu.
            </DialogDescription>
          </DialogHeader>
          <div className="flex shrink-0 gap-2">
            <Button variant="outline" size="sm" onClick={() => changeDashPrefs((p) => ({ ...p, added: [...allToolKeys] }), allToolKeys)}>Select all</Button>
            <Button variant="outline" size="sm" onClick={() => changeDashPrefs((p) => ({ ...p, added: [], favorites: [] }), allToolKeys)}>Clear all</Button>
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            {pickableSections.map((section) => (
              <div key={section.section}>
                <p className="mb-1.5 text-sm font-bold text-foreground">{section.section}</p>
                <div className="space-y-1">
                  {section.items.map((mod) => (
                    <label key={mod.key} className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 text-sm hover:bg-accent/50">
                      <Checkbox
                        checked={onDashboard(mod.key)}
                        onCheckedChange={() => changeDashPrefs((p) => toggleAdded(p, mod.key), allToolKeys)}
                      />
                      <span>{mod.title}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <ManageAccessDialog
        show={show}
        open={!!adminDialog}
        focusSection={adminDialog?.sectionKey || null}
        readOnly={!canManageAccess}
        onClose={() => setAdminDialog(null)}
        onSaved={(admins) => setShow(prev => ({ ...prev, admins }))}
      />

      {/* Pick which pattern book belongs to this show (asked once, then remembered) */}
      <Dialog open={isLinkDialogOpen} onOpenChange={setIsLinkDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Link2 className="h-5 w-5 text-primary" />
              Which pattern book belongs to this show?
            </DialogTitle>
            <DialogDescription>
              Pick it once — after that the Pattern Book card opens it in one click.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            {patternBooks.length === 0 && (
              <p className="py-2 text-sm text-muted-foreground">
                You don't have any pattern books yet.
              </p>
            )}

            {patternBooks.map((b) => {
              const takenBy = otherShowFor(b, showId, myShows);
              return (
              <button
                key={b.id}
                type="button"
                disabled={!!linkingBookId || !!takenBy}
                title={takenBy ? `Already used by ${takenBy}` : undefined}
                onClick={() => handleLinkPatternBook(b)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-4 py-3 text-left transition-colors hover:border-primary hover:bg-accent/50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border disabled:hover:bg-transparent"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {b.project_name || 'Untitled pattern book'}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {takenBy ? `Already used by ${takenBy}` : b.status}
                  </span>
                </span>
                {linkingBookId === b.id ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                )}
              </button>
              );
            })}

            <Button
              variant="outline"
              className="w-full"
              onClick={() => { setIsLinkDialogOpen(false); navigate(`/pattern-book-builder?showId=${showId}`); }}
            >
              <Plus className="mr-2 h-4 w-4" />
              Create a new pattern book
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ShowWorkspacePage;
