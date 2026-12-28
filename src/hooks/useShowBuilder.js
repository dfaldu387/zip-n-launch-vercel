import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { v4 as uuidv4 } from 'uuid';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { MODULE_STATUS, migrateLegacyStatus, migrateAllModuleStatuses, stampModuleStatusOnSave } from '@/lib/moduleStatusService';
import { mergeLatestShowData } from '@/lib/mergeLatestShowData';
import { pushDatesToLinked } from '@/lib/linkedDatePush';

// Auto-heal: keep divisionDates in sync with each division's Go 1 date.
// Older shows (and shows edited with the per-division date picker before the
// sync fix) can have a stale divisionDates while divisionGos.go1Date holds the
// newer, correct date. Consumers (Step 6 Organize Schedule, pattern book,
// scoresheets) read divisionDates, so we normalize it from go1Date on load.
// go1Date is the source of truth — it is never staler than divisionDates.
const syncDivisionDatesFromGos = (disciplines) => {
  if (!Array.isArray(disciplines)) return disciplines;
  return disciplines.map(disc => {
    const gos = disc?.divisionGos;
    if (!gos || typeof gos !== 'object') return disc;
    const newDivisionDates = { ...(disc.divisionDates || {}) };
    let changed = false;
    Object.keys(gos).forEach(divId => {
      const go1Date = gos[divId]?.go1Date;
      if (go1Date) {
        if (newDivisionDates[divId] !== go1Date) {
          newDivisionDates[divId] = go1Date;
          changed = true;
        }
      } else if (divId in newDivisionDates) {
        // Go 1 date was cleared — drop the stale divisionDates entry so the
        // division no longer appears on a day it was removed from.
        delete newDivisionDates[divId];
        changed = true;
      }
    });
    return changed ? { ...disc, divisionDates: newDivisionDates } : disc;
  });
};

const initialFormData = {
  showName: '',
  showNumber: null,
  showType: 'multi-day',
  associations: {},
  customAssociations: [],
  primaryAffiliates: [],
  subAssociationSelections: {},
  selected4HCity: '',
  nsbaApprovalType: '',
  nsbaCategory: '',
  nsbaDualApprovedWith: [],
  phbaHorseType: 'stock',
  pthaHorseType: 'stock',
  disciplines: [],
  customDisciplines: [],
  startDate: null,
  endDate: null,
  venueName: '',
  venueAddress: '',
  arenas: [],
  officials: [],
  staff: [],
  schedule: [],
  showBill: null,
  layoutSettings: null,
  goNaming: 'go',
  showStatus: 'draft',
  isShowLocked: false,
  moduleStatuses: {},
  sponsorLevels: [
    { id: 'platinum', name: 'Platinum', amount: 5000, color: '#E5E4E2', benefits: 'Main arena banner, program cover logo, PA announcements, VIP passes' },
    { id: 'gold', name: 'Gold', amount: 2500, color: '#FFD700', benefits: 'Class sponsorship, program logo, banner placement' },
    { id: 'silver', name: 'Silver', amount: 1000, color: '#C0C0C0', benefits: 'Program listing, shared banner space' },
  ],
  sponsors: [],
};

export const useShowBuilder = (showId) => {
  const [formData, setFormData] = useState(initialFormData);
  const [step, setStep] = useState(1);
  const [completedSteps, setCompletedSteps] = useState(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [disciplineLibrary, setDisciplineLibrary] = useState([]);
  const [associationsData, setAssociationsData] = useState([]);
  const [divisionsData, setDivisionsData] = useState({});
  const [existingProjects, setExistingProjects] = useState([]);
  const { toast } = useToast();
  const { user } = useAuth();

  // The very first save of a new show. Several autosaves can fire before the insert
  // comes back, and without a guard each one would create its own project — so the
  // first create wins and any save that overlaps it waits for the same id.
  //
  // This used to be handled by searching for an existing show with the SAME NAME and
  // saving into it. Horse shows reuse their name every year, so creating "Summer
  // Classic" a second time silently wrote over last year's show — divisions,
  // schedule, officials and fees included, with no warning.
  const pendingCreateRef = useRef(null);
  const createdIdRef = useRef(null);
  // Which show this builder has already set itself up for. The loader re-runs when
  // the signed-in user arrives, and without this the "brand-new show" branch below
  // fired a second time mid-session: it forgot the row just created and wiped the
  // form, so the next save inserted a SECOND show.
  // undefined = nothing set up yet; null = set up for a new, unsaved show.
  const initialisedForRef = useRef(undefined);

  // The discipline, association and division lists are the same for every show, so they
  // are fetched once per page visit. Without this the whole loader (and the full-page
  // spinner) ran again when the sign-in finished and again after the first save moved
  // the URL from /create to /edit/ID.
  const referenceLoadedRef = useRef(false);

  const fetchInitialData = useCallback(async () => {
    // A show this session just created is already in memory and was saved from that
    // same memory, so it does not need to be read back.
    if (showId && createdIdRef.current === showId) {
      initialisedForRef.current = showId;
    }
    const needsReference = !referenceLoadedRef.current;
    const needsShowWork = showId
      ? initialisedForRef.current !== showId
      : initialisedForRef.current !== null;

    // Only the first real load covers the form with the spinner. A re-run for a new
    // sign-in or a new URL just refreshes the "existing shows" list in the background.
    if (needsReference || needsShowWork) setIsLoading(true);
    try {
      const projectsQuery = user
        ? supabase.from('projects').select('id, project_name, project_type, project_data, status').eq('user_id', user.id).not('project_type', 'in', '("pattern_folder","pattern_hub","pattern_upload","contract")').in('status', ['Draft', 'draft', 'In progress', 'in progress', 'Locked', 'locked', 'Final', 'final', 'published', 'Lock & Approve Mode', 'Publication']).order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null });

      const referenceQueries = needsReference
        ? [
            supabase.from('disciplines').select('*').order('sort_order'),
            supabase.from('associations').select('*').order('position').order('name'),
            supabase.from('divisions').select('*, division_levels(*)').order('sort_order'),
          ]
        : [];

      const [projectsRes, disciplinesRes, associationsRes, divisionsRes] = await Promise.all([
        projectsQuery,
        ...referenceQueries,
      ]);

      if (projectsRes.error) throw projectsRes.error;
      setExistingProjects(projectsRes.data || []);

      if (needsReference) {
        if (disciplinesRes.error) throw disciplinesRes.error;
        if (associationsRes.error) throw associationsRes.error;
        if (divisionsRes.error) throw divisionsRes.error;

        const formattedDisciplines = disciplinesRes.data.filter(d => d.is_live !== false).map(d => ({
          ...d,
          associations: d.association_id ? [{ association_id: d.association_id, sub_association_type: d.sub_association_type }] : []
        }));
        setDisciplineLibrary(formattedDisciplines);
        setAssociationsData(associationsRes.data);

        const divisionsByAssoc = (divisionsRes.data || []).reduce((acc, div) => {
            const key = div.association_id;

            if (!acc[key]) acc[key] = [];

            div.division_levels.sort((a, b) => a.sort_order - b.sort_order);

            acc[key].push({
                group: div.name,
                levels: div.division_levels.map(l => l.name),
                sub_association_type: div.sub_association_type
            });
            return acc;
        }, {});
        setDivisionsData(divisionsByAssoc);
        referenceLoadedRef.current = true;
      }

      if (showId && needsShowWork) {
        if (initialisedForRef.current !== showId) {
          // A different show — drop any id this session created for the previous one.
          createdIdRef.current = null;
          pendingCreateRef.current = null;
        }
        const { data: showData, error: showError } = await supabase
          .from('projects')
          .select('project_data')
          .eq('id', showId)
          .single();

        if (showError) throw showError;
        if (showData && showData.project_data) {
          // Migrate legacy statuses on load
          const migratedModuleStatuses = migrateAllModuleStatuses(showData.project_data.moduleStatuses);
          const migratedShowStatus = migrateLegacyStatus(showData.project_data.showStatus || 'draft');
          setFormData(prev => ({
            ...initialFormData,
            ...showData.project_data,
            disciplines: syncDivisionDatesFromGos(showData.project_data.disciplines ?? []),
            moduleStatuses: migratedModuleStatuses,
            showStatus: migratedShowStatus,
            id: showId,
          }));
          const savedStep = Math.min(showData.project_data.currentStep || 1, 8);
          const savedCompleted = showData.project_data.completedSteps || [];
          setStep(savedStep);
          setCompletedSteps(new Set(savedCompleted));
        }
      } else if (!showId && needsShowWork) {
        // Brand-new builder session. Only reset when this really is a fresh start
        // (first run, or arriving from a saved show), never on a re-run for the
        // same empty builder — that would unbind the row already created.
        createdIdRef.current = null;
        pendingCreateRef.current = null;
        setFormData(initialFormData);
        setStep(1);
        setCompletedSteps(new Set());
      }

      initialisedForRef.current = showId ?? null;
    } catch (error) {
      toast({
        title: 'Error fetching data',
        description: error.message,
        variant: 'destructive',
      });
    } finally {
      setIsLoading(false);
    }
    // `user` belongs here: the projects query is skipped when nobody is signed in
    // yet, and on a fresh page load the session almost always arrives after the
    // first run. Without it the loader never re-ran, so "Link to Existing Show" and
    // the duplicate-name notice stayed empty until the page was reloaded by hand.
  }, [showId, toast, user]);

  useEffect(() => {
    fetchInitialData();
  }, [fetchInitialData]);

  const resetDisciplines = () => {
    setFormData(prev => ({ ...prev, disciplines: [] }));
  };

  const refreshDisciplineLibrary = useCallback(async () => {
    try {
      const { data, error } = await supabase.from('disciplines').select('*').order('sort_order');
      if (error) throw error;
      const formatted = data.filter(d => d.is_live !== false).map(d => ({
        ...d,
        associations: d.association_id ? [{ association_id: d.association_id, sub_association_type: d.sub_association_type }] : []
      }));
      setDisciplineLibrary(formatted);
    } catch (error) {
      toast({ title: 'Error refreshing disciplines', description: error.message, variant: 'destructive' });
    }
  }, [toast]);

  const createOrUpdateShow = useCallback(async (statusOverride, moduleKey, moduleStatus) => {
    if (!user) {
      toast({ title: 'Authentication Error', description: 'You must be logged in to save a project.', variant: 'destructive' });
      return null;
    }

    // Block saves when show is globally locked (except for explicit unlock operations)
    if (formData.isShowLocked && statusOverride !== 'force_unlock') {
      toast({ title: 'Show Locked', description: 'Unlock the show to make changes.', variant: 'destructive' });
      return null;
    }

    // Validate: show name is required
    const trimmedName = (formData.showName || '').trim();
    if (!trimmedName) {
      toast({ title: 'Show Name Required', description: 'Please enter a show name before saving.', variant: 'destructive' });
      return null;
    }

    // Never use linkedProjectId as save target — it's a read-only reference to another project
    let currentShowId = showId || formData.id || createdIdRef.current;

    // A save that starts while the first create is still running joins it instead of
    // inserting a second project.
    if (!currentShowId && pendingCreateRef.current) {
      try {
        const created = await pendingCreateRef.current;
        currentShowId = created?.id || null;
      } catch {
        // The create that owns this promise reports its own error.
      }
    }

    // Mark current step as completed on save
    const updatedCompletedSteps = new Set(completedSteps);
    updatedCompletedSteps.add(step);
    setCompletedSteps(updatedCompletedSteps);

    // Unlock is a deliberate downgrade from a frozen (locked/published) state back to
    // draft. It must force the module AND the top-level status to draft and clear the
    // global lock, otherwise a stale 'locked' showStatus keeps the wizard read-only.
    const isUnlock = statusOverride === 'force_unlock';

    // Auto-advance module status when moduleKey is provided.
    // Uses stampModuleStatusOnSave: NOT_STARTED→IN_PROGRESS→DRAFT (auto).
    // Explicit locked/published (e.g. from Step 8 "Save & Manage") is respected.
    let updatedModuleStatuses = formData.moduleStatuses || {};
    if (moduleKey) {
      if (isUnlock) {
        updatedModuleStatuses = { ...updatedModuleStatuses, [moduleKey]: MODULE_STATUS.DRAFT };
      } else if (moduleStatus && [MODULE_STATUS.LOCKED, MODULE_STATUS.PUBLISHED].includes(moduleStatus)) {
        updatedModuleStatuses = { ...updatedModuleStatuses, [moduleKey]: moduleStatus };
      } else {
        // Otherwise, auto-advance: NOT_STARTED→IN_PROGRESS, IN_PROGRESS→DRAFT
        const stamped = stampModuleStatusOnSave({ moduleStatuses: updatedModuleStatuses }, moduleKey);
        updatedModuleStatuses = stamped.moduleStatuses;
      }
    }

    // Resolve the top-level `status` column. The editWizard module is the main
    // show wizard, so when it is locked/published the show's overall status must
    // reflect that — otherwise the Horse Show Manager list (which reads the
    // top-level `status`) shows "draft" while the editor shows "Locked".
    const editWizardStatus = moduleKey === 'editWizard' ? updatedModuleStatuses.editWizard : null;
    const promotedStatus = (editWizardStatus === MODULE_STATUS.LOCKED || editWizardStatus === MODULE_STATUS.PUBLISHED)
      ? editWizardStatus
      : null;
    const effectiveStatus = isUnlock
      ? MODULE_STATUS.DRAFT
      : (statusOverride || promotedStatus || formData.showStatus || MODULE_STATUS.DRAFT);

    if (isUnlock) {
      setFormData(prev => ({
        ...prev,
        isShowLocked: false,
        showStatus: MODULE_STATUS.DRAFT,
        moduleStatuses: updatedModuleStatuses,
      }));
    } else if (effectiveStatus !== formData.showStatus) {
      setFormData(prev => ({ ...prev, showStatus: effectiveStatus }));
    }

    const showDataToSave = {
      ...formData,
      showName: trimmedName,
      showStatus: effectiveStatus,
      moduleStatuses: updatedModuleStatuses,
      isShowLocked: isUnlock ? false : formData.isShowLocked,
      currentStep: step,
      completedSteps: Array.from(updatedCompletedSteps),
    };

    const showPayload = {
      project_name: trimmedName,
      project_type: 'show',
      project_data: showDataToSave,
      status: effectiveStatus,
      user_id: user.id,
    };

    if (currentShowId) {
      // Re-read the newest saved copy right before writing, so a booking, result or
      // status another module saved while this page was open is kept instead of being
      // replaced by the copy loaded earlier. If the read fails, save as before.
      const { data: latestRow } = await supabase
        .from('projects')
        .select('project_data')
        .eq('id', currentShowId)
        .maybeSingle();
      if (latestRow?.project_data) {
        showPayload.project_data = mergeLatestShowData(latestRow.project_data, showDataToSave, {
          snapshotModuleStatuses: formData.moduleStatuses || {},
          isUnlock,
        });
      }

      const { data, error } = await supabase
        .from('projects')
        .update(showPayload)
        .eq('id', currentShowId)
        .select('id')
        .single();

      if (error) {
        toast({ title: 'Error saving show', description: error.message, variant: 'destructive' });
        return null;
      }
      // Push a changed show date to the linked pattern book (only if it still holds the old date).
      await pushDatesToLinked(supabase, {
        id: currentShowId,
        type: 'show',
        oldDates: { startDate: latestRow?.project_data?.startDate || '', endDate: latestRow?.project_data?.endDate || '' },
        newDates: { startDate: showPayload.project_data?.startDate || '', endDate: showPayload.project_data?.endDate || '' },
      });
      // Silent save — no popup during normal editing
      return data;
    } else {
      // Claim the "creating" lock NOW, before any await. It used to be set only after the
      // show-number look-up below, so two saves fired together (autosave + click, or a
      // double-click) both passed the check above and both inserted a show.
      let resolveCreate;
      let rejectCreate;
      const lock = new Promise((res, rej) => { resolveCreate = res; rejectCreate = rej; });
      lock.catch(() => {});
      pendingCreateRef.current = lock;

      // Same name and same dates as a show you already have is the same show. Linking an
      // existing show in a new one copies its name, number and dates, and saving then
      // inserted a second identical show. Open the existing one instead of copying it
      // (the Horse Show Manager's "Get Started" does the same).
      const normName = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (formData.startDate && formData.endDate) {
        const sameShow = (existingProjects || []).find(p =>
          p.project_type === 'show'
          && normName(p.project_name) === normName(trimmedName)
          && (p.project_data?.startDate || '') === formData.startDate
          && (p.project_data?.endDate || '') === formData.endDate
        );
        if (sameShow) {
          resolveCreate({ id: sameShow.id });
          pendingCreateRef.current = null;
          toast({
            title: 'This show already exists',
            description: `"${sameShow.project_name}" has the same name and dates, so it was opened instead of saving a copy.`,
          });
          return { id: sameShow.id, alreadyExisted: true };
        }
      }

      // Preserve a user-entered show number; only auto-generate a sequential
      // one when the field was left blank.
      let showNumber = formData.showNumber != null && String(formData.showNumber).trim() !== ''
        ? formData.showNumber
        : null;
      if (!showNumber) {
        // One past the organizer's highest number so far.
        //
        // This used to be "how many shows exist, plus one", counted across every
        // organizer. Deleting a show made the next one reuse its number, two people
        // saving at the same moment both got the same number, and one organizer's
        // numbering moved whenever somebody else created a show. Contract Management
        // links projects BY show number, so a repeat links the wrong show.
        const { data: mine } = await supabase
          .from('projects')
          .select('project_data')
          .eq('project_type', 'show')
          .eq('user_id', user.id);

        const highest = (mine || []).reduce((max, row) => {
          // Numbers are free text ("2024-001"), so only plain numeric ones count
          // toward the sequence; anything else is left to the organizer.
          const raw = String(row?.project_data?.showNumber ?? '').trim();
          if (!/^\d+$/.test(raw)) return max;
          return Math.max(max, parseInt(raw, 10));
        }, 0);

        showNumber = highest + 1;
      }

      const newId = uuidv4();
      const payloadWithNumber = {
        ...showPayload,
        id: newId,
        project_data: { ...showPayload.project_data, showNumber },
      };

      let data;
      try {
        const res = await supabase
          .from('projects')
          .insert([payloadWithNumber])
          .select('id')
          .single();
        if (res.error) throw res.error;
        data = res.data;
      } catch (error) {
        rejectCreate(error);
        pendingCreateRef.current = null;
        toast({ title: 'Error creating show', description: error.message, variant: 'destructive' });
        return null;
      }
      createdIdRef.current = data.id;
      resolveCreate(data);
      pendingCreateRef.current = null;

      const newShowId = data.id;
      createdIdRef.current = newShowId;
      setFormData(prev => ({ ...prev, id: newShowId, showNumber }));

      // A repeated name is normal — the same show runs every year — so this only
      // points it out. The new show is its own project and nothing is overwritten.
      const duplicateName = (existingProjects || []).some(
        p => p.project_type === 'show'
          && p.id !== newShowId
          && (p.project_name || '').trim().toLowerCase() === trimmedName.toLowerCase()
      );
      if (duplicateName) {
        toast({
          title: 'Another show has this name',
          description: `"${trimmedName}" already exists. This is a separate show — rename it if that was not intended.`,
        });
      }

      return data;
    }
  }, [formData, step, completedSteps, showId, toast, user, existingProjects]);

  const nextStep = () => setStep(prev => Math.min(prev + 1, 8));
  const prevStep = () => setStep(prev => Math.max(prev - 1, 1));
  const setCurrentStep = (newStep) => setStep(newStep);

  return {
    step,
    setCurrentStep,
    nextStep,
    prevStep,
    formData,
    setFormData,
    completedSteps,
    setCompletedSteps,
    createOrUpdateShow,
    isLoading,
    disciplineLibrary,
    associationsData,
    divisionsData,
    resetDisciplines,
    refreshDisciplineLibrary,
    existingProjects,
  };
};