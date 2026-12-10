import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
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
  Download, Unlock, ShieldAlert, Link2, Plus, Globe,
} from 'lucide-react';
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

const ModuleCard = ({ icon: Icon, title, description, to, onClick, color = 'blue', status, statusReadOnly, statusReadOnlyReason, moduleKey, onStatusChange, comingSoon, isShowLocked, isSectionLocked, noStatus, needsReview, adminCount, onOpenAdmins }) => {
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
    <Wrapper {...wrapperProps}>
      <motion.div whileHover={{ y: isClickable ? -2 : 0 }} className="h-full">
        <Card className={cn(
          'h-full transition-all',
          isClickable ? 'cursor-pointer hover:border-blue-300 hover:shadow-md' : 'cursor-not-allowed',
          comingSoon && 'hover:border-amber-300 hover:shadow-md cursor-pointer',
          borderClass,
          isShowLocked && !comingSoon && 'opacity-75',
          isSectionLocked && !comingSoon && 'opacity-50 grayscale-[40%]',
        )}>
          <CardContent className="p-5">
            <div className="flex items-start gap-4">
              <div className={cn('p-2.5 rounded-lg shrink-0', colorMap[color] || colorMap.blue)}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h3 className="font-semibold text-sm text-foreground">{title}</h3>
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
                  </div>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
                {needsReview && (
                  <Badge variant="outline" className="mt-2 text-xs bg-amber-50 text-amber-800 border-amber-300">Needs review: does not match the Schedule</Badge>
                )}
              </div>
              <ChevronRight className={cn('h-4 w-4 shrink-0 mt-1', (isShowLocked || isSectionLocked) ? 'text-muted-foreground/30' : 'text-muted-foreground')} />
            </div>
          </CardContent>
        </Card>
      </motion.div>
    </Wrapper>
  );
};

/* ── Overall progress bar ── */

const OverallProgress = ({ modules }) => {
  // Read-only tools such as Reports have no status, so they are not counted as unfinished work.
  const allItems = modules.flatMap(s => s.items).filter(m => !m.noStatus);
  const total = allItems.length;
  const published = allItems.filter(m => m.status === MODULE_STATUS.PUBLISHED).length;
  const locked = allItems.filter(m => m.status === MODULE_STATUS.LOCKED).length;
  const draft = allItems.filter(m => m.status === MODULE_STATUS.DRAFT).length;
  const inProgress = allItems.filter(m => m.status === MODULE_STATUS.IN_PROGRESS).length;
  const pct = total > 0 ? Math.round(((published + locked) / total) * 100) : 0;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-foreground">Show Progress</span>
        <span className="text-muted-foreground text-xs">
          {published} published
          {locked > 0 && ` · ${locked} locked`}
          {draft > 0 && ` · ${draft} draft`}
          {inProgress > 0 && ` · ${inProgress} in progress`}
        </span>
      </div>
      <div className="h-2.5 bg-muted rounded-full overflow-hidden flex">
        {published > 0 && (
          <div
            className="h-full bg-emerald-500 transition-all duration-500"
            style={{ width: `${(published / total) * 100}%` }}
          />
        )}
        {locked > 0 && (
          <div
            className="h-full bg-amber-400 transition-all duration-500"
            style={{ width: `${(locked / total) * 100}%` }}
          />
        )}
        {draft > 0 && (
          <div
            className="h-full bg-orange-300 transition-all duration-500"
            style={{ width: `${(draft / total) * 100}%` }}
          />
        )}
        {inProgress > 0 && (
          <div
            className="h-full bg-blue-300 transition-all duration-500"
            style={{ width: `${(inProgress / total) * 100}%` }}
          />
        )}
      </div>
      <p className="text-xs text-muted-foreground">{pct}% finalized ({published + locked}/{total})</p>
    </div>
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

  // The account that owns the show, for the "Who has access" panel (only needed when it is not me).
  const [ownerLookup, setOwnerLookup] = useState(null);
  useEffect(() => {
    if (!show?.user_id || !user || show.user_id === user.id) { setOwnerLookup(null); return undefined; }
    let cancelled = false;
    supabase.rpc('get_shareable_users').then(({ data }) => {
      if (cancelled) return;
      setOwnerLookup((data || []).find((u) => u.user_id === show.user_id) || null);
    });
    return () => { cancelled = true; };
  }, [show?.user_id, user?.id]);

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
        { key: 'housing', icon: Warehouse, title: 'Housing & Grounds Manager', description: 'Manage stalls, pens, RV hookups, camping, and support spaces.', to: `/horse-show-manager/housing-grounds-manager/${showId}`, color: 'sky' },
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
  const adminOwnerInfo = show?.project_data?.adminOwner && typeof show.project_data.adminOwner === 'object' ? show.project_data.adminOwner : {};
  const allAdmins = Array.isArray(show?.admins) ? show.admins : [];
  // Step 8 Admin / Second Admin typed in but not (yet) a member with access.
  const step8NotMembers = [
    ['Admin', adminOwnerInfo.adminName, adminOwnerInfo.adminEmail],
    ['Second Admin', adminOwnerInfo.secondAdminName, adminOwnerInfo.secondAdminEmail],
  ].filter(([, name, email]) => name && !(email && allAdmins.some((a) => (a.email || '').toLowerCase() === String(email).trim().toLowerCase())
    || email && user?.email && String(email).trim().toLowerCase() === user.email.toLowerCase() && access.role === 'owner'))
    .map(([label, name]) => ({ label, name }));
  const ownerLabel = access.role === 'owner'
    ? (user?.user_metadata?.full_name || user?.email || 'Owner')
    : (ownerLookup ? `${ownerLookup.full_name || ownerLookup.email}${ownerLookup.full_name ? ` · ${ownerLookup.email}` : ''}` : (adminOwnerInfo.ownerName || 'Show owner'));
  const fullAdmins = allAdmins.filter(a => (a.role || 'full_admin') === 'full_admin');
  const adminCountFor = (key) => {
    const keys = [key, ...(SECTION_ALSO_OPENED_BY[key] || [])];
    return fullAdmins.length + allAdmins.filter(a => a.role === 'section_admin' && (a.sections || []).some((s) => keys.includes(s))).length;
  };
  const visibleModules = modulesWithStatus;

  // "Who manages what" — Robert's ask: note at the bottom which section, if
  // any, has been handed off to a Section Admin (see Manage Access on the
  // Horse Show Manager list page). Only lists sections that actually have
  // someone assigned, so an unused show doesn't show a wall of "nobody."
  const sectionAdmins = Array.isArray(show?.admins) ? show.admins.filter(a => a.role === 'section_admin') : [];
  const sectionAssignments = modules
    .flatMap(s => s.items)
    .map(item => ({
      key: item.key,
      title: item.title,
      people: sectionAdmins.filter(a => (a.sections || []).some((s) => [item.key, ...(SECTION_ALSO_OPENED_BY[item.key] || [])].includes(s))),
    }))
    .filter(entry => entry.people.length > 0);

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
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6"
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

          {/* Overall progress */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 }}
            className="mb-10"
          >
            <Card>
              <CardContent className="p-4">
                <OverallProgress modules={modulesWithStatus} />
              </CardContent>
            </Card>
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

          {/* Module sections */}
          {visibleModules.map((section, sIdx) => (
            <motion.div
              key={section.section}
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 + sIdx * 0.08 }}
              className="mb-8"
            >
              <h2 className="text-lg font-bold text-foreground mb-4">{section.section}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {section.items.map((mod) => (
                  <ModuleCard
                    key={mod.title}
                    {...mod}
                    moduleKey={mod.key}
                    onStatusChange={changeModuleStatus}
                    isShowLocked={isShowLocked && (!mod.noStatus || mod.blockedByShowLock)}
                    isSectionLocked={isSectionOnlyAdmin && ![mod.key, ...(mod.accessKeys || [])].some((k) => mySections.includes(k))}
                    adminCount={adminCountFor(mod.key)}
                    onOpenAdmins={SHOW_SECTIONS.some((sec) => sec.key === mod.key) ? () => setAdminDialog({ sectionKey: mod.key }) : undefined}
                  />
                ))}
              </div>
            </motion.div>
          ))}

          {/* Who has access — owner, Admin, Second Admin (Step 8), Full Admins and
              Section Admins per section, always shown. */}
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 + visibleModules.length * 0.08 }}
            className="mb-8"
          >
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                <Users className="h-5 w-5 text-muted-foreground" />
                Who has access
              </h2>
              <Button variant="outline" size="sm" onClick={() => setAdminDialog({ sectionKey: null })}>
                <Users className="h-3.5 w-3.5 mr-1.5" />
                {canManageAccess ? 'Manage access' : 'View access'}
              </Button>
            </div>
            <Card>
              <CardContent className="p-4 space-y-4">
                {/* Whole-show access: Owner + Full Admins (Admin and Second Admin from Step 8 appear here too) */}
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Full access — every section, settings and admin functions</p>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm text-foreground min-w-0 truncate">{ownerLabel}</span>
                      <Badge variant="outline" className="shrink-0 bg-amber-50 text-amber-700 border-amber-300 text-xs">Owner</Badge>
                    </div>
                    {fullAdmins.map((p) => (
                      <div key={p.email} className="flex items-center justify-between gap-3">
                        <span className="text-sm text-foreground min-w-0 truncate">
                          {p.full_name || p.email}
                          {p.full_name && <span className="text-xs text-muted-foreground"> · {p.email}</span>}
                        </span>
                        <Badge variant="outline" className="shrink-0 bg-blue-50 text-blue-700 border-blue-300 text-xs">
                          {p.source === 'step8' ? 'Admin (Step 8)' : 'Full Admin'}
                        </Badge>
                      </div>
                    ))}
                    {step8NotMembers.map((n) => (
                      <p key={n.label} className="text-xs text-amber-700">
                        {n.name} ({n.label}) has no access yet: add the email of their EquiPatterns account in Step 8.
                      </p>
                    ))}
                  </div>
                </div>

                {/* Every section and who administers it */}
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Section Admins — only the sections they were given</p>
                  <div className="divide-y divide-border/60">
                    {SHOW_SECTIONS.map((sec) => {
                      const keys = [sec.key, ...(SECTION_ALSO_OPENED_BY[sec.key] || [])];
                      const people = sectionAdmins.filter((a) => (a.sections || []).some((k) => keys.includes(k)));
                      return (
                        <div key={sec.key} className="flex items-center justify-between gap-3 py-1.5">
                          <span className="text-sm font-medium text-foreground">{sec.title}</span>
                          <span className="text-sm text-muted-foreground text-right">
                            {people.length === 0
                              ? <span className="text-xs italic">No Section Admin</span>
                              : people.map((p) => p.full_name || p.email).join(', ')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </main>
      </div>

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
