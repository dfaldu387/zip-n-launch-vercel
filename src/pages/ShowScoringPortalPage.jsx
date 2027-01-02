import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, ClipboardList, ChevronRight, ChevronDown, Gavel, UserCheck, Trophy, CheckCircle2, XCircle, Filter, FileText, Globe } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import Navigation from '@/components/Navigation';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import SectionAdminButton from '@/components/show/SectionAdminButton';
import JudgeAccessPanel from '@/components/scoring/JudgeAccessPanel';
import JudgeBar from '@/components/scoring/JudgeBar';
import OverallSetupPanel from '@/components/scoring/OverallSetupPanel';
import OverallConfigDialog from '@/components/scoring/OverallConfigDialog';
import { overallClasses, overallProgress, tiebreakerFirst } from '@/lib/overallStatus';
import { assignmentProgress, judgeNeed, judgesByClass, needText } from '@/lib/scoringJudgeNeed';
import { setSilenced } from '@/lib/scoringSilence';
import { saveJudgeChoices } from '@/lib/scoringJudgeSave';
import { judgeNamesOf } from '@/lib/scoringJudgeLinks';
import { buildShowScoringRows } from '@/hooks/useShowScoringClasses';
import { formatSheetDate, formatScore, workOrderLabel } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { supabase } from '@/lib/supabaseClient';
import { SHEET_TYPES, DEFAULT_SHEET_TYPE } from '@/lib/scoringSheetTypes';
import { isCustomPatternRow } from '@/lib/scoringPatternManeuvers';
import { classKeysOf, postState, setClassPosted, loadAutoPost, saveAutoPost, autoPostIfReady, classesToAutoPost } from '@/lib/scoringPosting';
import { useToast } from '@/components/ui/use-toast';
import { isManualResult, matchQrToRows } from '@/lib/manualResults';
import { isRowFinal } from '@/lib/resultsJudges';
import { classIdOf, compareSubTypes } from '@/lib/scoringSubTypes';

/**
 * Scoring Portal: one row per class + judge. Click a row to open that judge's
 * score sheet.
 */
const NO_FILTERS = { association: '', discipline: '', division: '', go: '', judge: '', date: '', type: '', status: '' };

// Where the judge was in the list, kept for this browser tab so coming back lands on the same class.
const readSaved = (key) => {
  try { return JSON.parse(sessionStorage.getItem(key)) || null; } catch { return null; }
};

const ShowScoringPortalPage = () => {
  const { showId } = useParams();
  const navigate = useNavigate();
  const { isLoading, show, setShow, setScoredKeys, book, rows, canPost, viewOnly } = useShowScoringClasses(showId);
  const { toast } = useToast();
  const [completed, setCompleted] = useState({});
  // "Choose 2 more judges" on a row opens the assignment window on that class.
  const [focusKey, setFocusKey] = useState(null);
  const clearFocus = useCallback(() => setFocusKey(null), []);
  // Which setup panel the top buttons have open: 'judging', 'access', 'overall' or none.
  const [panel, setPanel] = useState(null);
  // "Result config" column: the class whose popup is open, and the class to edit in the panel.
  const [configKey, setConfigKey] = useState(null);
  const [editKey, setEditKey] = useState(null);
  const clearEdit = useCallback(() => setEditKey(null), []);
  // Posting to the public Results page. postingReady stays false until the posting SQL has been run.
  const [postingReady, setPostingReady] = useState(false);
  const [autoPost, setAutoPost] = useState(false);
  const [autoPostSince, setAutoPostSince] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [openKey, setOpenKey] = useState(null);
  const [completedLoaded, setCompletedLoaded] = useState(false);
  // Judges who only sent a photo of the score sheet (QR code) still count as having sent something.
  const [photoKeys, setPhotoKeys] = useState([]);
  useEffect(() => {
    if (!showId || rows.length === 0) return;
    supabase.rpc('list_posted_score_sheets', { p_project_id: showId }).then(({ data }) => {
      const keys = (data?.sheets || []).flatMap((p) => { const f = matchQrToRows(p, rows); return f.length === 1 ? [f[0].key] : []; });
      setPhotoKeys([...new Set(keys)]);
    });
  }, [showId, rows]);
  // Live progress: look again every 15 seconds (and when the tab is shown again), so a class a judge
  // completes on their own tablet appears here without reloading.
  useEffect(() => {
    if (!completedLoaded || !showId) return undefined;
    let cancelled = false;
    const tick = async () => {
      if (document.hidden) return;
      const [done, posted] = await Promise.all([
        supabase.from('scoring_class_results').select('sheet_key, results, completed_at').eq('show_id', showId),
        supabase.from('scoring_class_results').select('sheet_key, posted_at').eq('show_id', showId),
      ]);
      if (cancelled || done.error || posted.error || !done.data) return;
      const postedBy = Object.fromEntries((posted.data || []).map((d) => [d.sheet_key, d.posted_at]));
      const next = Object.fromEntries(done.data.map((d) => [d.sheet_key, { ...d, posted_at: postedBy[d.sheet_key] || null }]));
      setCompleted((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    const id = setInterval(tick, 15000);
    document.addEventListener('visibilitychange', tick);
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [completedLoaded, showId]);
  // Live horse counts per score sheet: how many horses were added and how many are marked Done.
  const [progress, setProgress] = useState({});
  useEffect(() => {
    if (!showId) return undefined;
    let cancelled = false;
    const load = async () => {
      if (document.hidden) return;
      const { data, error } = await supabase.from('scoring_entries').select('sheet_key, is_done').eq('show_id', String(showId));
      if (cancelled || error || !data) return;
      const next = {};
      data.forEach((e) => {
        const p = next[e.sheet_key] || (next[e.sheet_key] = { total: 0, done: 0 });
        p.total += 1;
        if (e.is_done) p.done += 1;
      });
      setProgress((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    load();
    const id = setInterval(load, 5000);
    document.addEventListener('visibilitychange', load);
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', load); };
  }, [showId]);
  // Placing status: Not started / In progress / Completed. Judging: what the judge is doing right now.
  const placingOf = (r) => (completed[r.key] ? 'completed' : (progress[r.key]?.total || 0) > 0 ? 'inprogress' : 'notstarted');
  const [typesLoaded, setTypesLoaded] = useState(false);
  const filterRef = useRef(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('scoring_class_results').select('sheet_key, results, completed_at').eq('show_id', showId);
      // Read on its own, so the list still loads if the posting column is not there yet.
      const posted = await supabase.from('scoring_class_results').select('sheet_key, posted_at').eq('show_id', showId);
      const auto = await loadAutoPost(showId);
      if (cancelled) return;
      const postedBy = Object.fromEntries((posted.data || []).map((d) => [d.sheet_key, d.posted_at]));
      setCompleted(Object.fromEntries((data || []).map((d) => [d.sheet_key, { ...d, posted_at: postedBy[d.sheet_key] || null }])));
      setPostingReady(!posted.error && auto.ok);
      setAutoPost(auto.on);
      setAutoPostSince(auto.since);
      setCompletedLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [showId]);
  // Sheet type per class (set in Scoring Manager). Same lookup as the sheet page: the show's
  // discipline id first, then association + discipline name. No rule = General.
  const [typeByKey, setTypeByKey] = useState({});
  const nameKey = (assoc, name) => `${String(assoc || '').toUpperCase()}|${String(name || '').trim().toLowerCase()}`;
  const pairsKey = [...new Set(rows.map((r) => `${r.disciplineId ?? ''}~${r.associationId || ''}~${r.disciplineName || ''}~${r.subType || ''}`))].sort().join('^');
  useEffect(() => {
    if (!pairsKey) return undefined; // no rows, nothing to restore
    let cancelled = false;
    (async () => {
      const [{ data: assocs }, { data: rules }] = await Promise.all([
        supabase.from('associations').select('id, abbreviation'),
        supabase.from('scoring_rules').select('discipline_id, sheet_type'),
      ]);
      const ruleById = Object.fromEntries((rules || []).map((r) => [String(r.discipline_id), r.sheet_type]));
      const abbrById = Object.fromEntries((assocs || []).map((a) => [String(a.id), String(a.abbreviation || '').toUpperCase()]));
      const ruleIds = Object.keys(ruleById);
      const { data: discs } = ruleIds.length
        ? await supabase.from('disciplines').select('id, name, association_id, sub_association_type').in('id', ruleIds)
        : { data: [] };
      const map = {};
      // By name + sub-type; the plain name goes to the no sub-type / Pure Bred rules.
      [...(discs || [])].sort((a, b) => compareSubTypes(a.sub_association_type, b.sub_association_type)).forEach((d) => {
        const key = nameKey(abbrById[String(d.association_id)], d.name);
        map[`${key}|${d.sub_association_type || ''}`] = ruleById[String(d.id)];
        if (!map[key]) map[key] = ruleById[String(d.id)];
      });
      Object.keys(ruleById).forEach((id) => { map[`id:${id}`] = ruleById[id]; });
      if (!cancelled) { setTypeByKey(map); setTypesLoaded(true); }
    })();
    return () => { cancelled = true; };
  }, [pairsKey]);
  const typeOf = (r) => {
    const key = nameKey(r.associationId, r.disciplineName);
    const t = typeByKey[`id:${r.disciplineId}`]
      || (r.subType ? typeByKey[`${key}|${r.subType}`] || typeByKey[`${key}|`] : typeByKey[key]);
    return SHEET_TYPES[t] ? t : DEFAULT_SHEET_TYPE;
  };
  const typeLabel = (r) => SHEET_TYPES[typeOf(r)].label;
  const isCustom = (r) => typeOf(r) === 'general' && !!book?.project_data && isCustomPatternRow(book.project_data, r);
  const filtersKey = `scoringPortalFilters:${showId}`;
  const placeKey = `scoringPortalPlace:${showId}`;
  const [filters, setFilters] = useState(() => ({ ...NO_FILTERS, ...readSaved(filtersKey) }));
  useEffect(() => { sessionStorage.setItem(filtersKey, JSON.stringify(filters)); }, [filtersKey, filters]);
  const [lastKey] = useState(() => readSaved(placeKey)?.key || null);
  const scrollRef = useRef(null);
  const restoredRef = useRef(false);
  const rememberPlace = (r) => sessionStorage.setItem(placeKey, JSON.stringify({ key: r.key, top: scrollRef.current?.scrollTop || 0 }));
  const ready = !isLoading && rows.length > 0 && completedLoaded && typesLoaded;
  // Once the list is on screen, go back to the class that was opened last.
  useEffect(() => {
    if (!ready || restoredRef.current) return;
    restoredRef.current = true;
    const saved = readSaved(placeKey);
    if (!saved || !scrollRef.current) return;
    const row = [...scrollRef.current.querySelectorAll('tr[data-key]')].find((el) => el.dataset.key === saved.key);
    if (row) row.scrollIntoView({ block: 'center' });
    // A filter can hide that class now (for example "Not completed"): use the old position.
    else scrollRef.current.scrollTop = saved.top || 0;
  }, [ready, placeKey]);
  const setFilter = (k, v) => setFilters((f) => ({ ...f, [k]: v }));
  const goText = (r) => (r.goNumber ? `Go ${r.goNumber}` : '—');
  const FILTER_FIELDS = [
    { k: 'association', label: 'Association', get: (r) => r.associationId || '—' },
    { k: 'discipline', label: 'Discipline', get: (r) => r.disciplineName || '—' },
    { k: 'division', label: 'Division', get: (r) => r.divisionName || '—' },
    { k: 'go', label: 'Go', get: goText },
    { k: 'judge', label: 'Judge', get: (r) => r.judgeName || '—' },
    { k: 'type', label: 'Type', get: typeLabel },
    { k: 'date', label: 'Date', get: (r) => (r.date ? formatSheetDate(r.date) : '—'), sortBy: (r) => r.date || '' },
  ];
  const optionsFor = (f) => {
    const seen = new Map();
    rows.forEach((r) => { const v = f.get(r); if (!seen.has(v)) seen.set(v, f.sortBy ? f.sortBy(r) : v); });
    return [...seen.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true })).map(([v]) => v);
  };
  // Same class = same association, discipline, division and go. Every judge of that class is one sheet.
  const classKey = classIdOf;
  const classJudges = useMemo(() => {
    const m = new Map();
    rows.filter((r) => !r.isSilenced).forEach((r) => {
      const k = classKey(r);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push({ name: r.judgeName || 'Judge', done: !!completed[r.key] });
    });
    return m;
  }, [rows, completed]);
  const allDone = (r) => { const j = classJudges.get(classKey(r)) || []; return j.length > 0 && j.every((x) => x.done); };
  const postOf = (r) => postState(classKeysOf(rows, r), completed, photoKeys);
  const doPost = async (r, on) => {
    const keys = classKeysOf(rows, r);
    setBusyKey(r.key);
    const { error } = await setClassPosted(showId, { rows, row: r, book, show }, on);
    setBusyKey(null);
    if (error) { toast({ title: on ? 'Could not post the results' : 'Could not unpost the results', description: error.message, variant: 'destructive' }); return; }
    const stamp = on ? new Date().toISOString() : null;
    setCompleted((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, keys.includes(k) ? { ...v, posted_at: stamp } : v])));
    toast({ title: on ? 'Results posted' : 'Results unposted', description: `${r.disciplineName} · ${r.divisionName}` });
  };
  const toggleAutoPost = async (on) => {
    setAutoPost(on);
    if (on) setAutoPostSince(new Date().toISOString());
    const { error } = await saveAutoPost(showId, on);
    if (error) { setAutoPost(!on); toast({ title: 'Could not save the Auto-post setting', description: error.message, variant: 'destructive' }); return; }
    toast({
      title: on ? 'Auto-post is on' : 'Auto-post is off',
      description: on ? 'Classes post by themselves when every judge is done. Classes already finished need Mark Final in Results Entry.' : 'Approve each class in Results Entry.',
    });
  };
  // Auto-post for classes judges finish on their own tablets (or anywhere): when every judge of a class
  // is done and Auto-post is on, post it from here. Only people who may post do this, never a view-only person.
  const triedRef = useRef(new Set());
  useEffect(() => {
    if (!ready || !postingReady || !autoPost || viewOnly || !canPost) return;
    const todo = classesToAutoPost(rows, completed, photoKeys, autoPostSince, triedRef.current);
    if (todo.length === 0) return;
    todo.forEach((t) => triedRef.current.add(t.tryKey));
    (async () => {
      for (const t of todo) {
        const ok = await autoPostIfReady(showId, t.row.key, { rows, book, show });
        if (!ok) continue;
        const stamp = new Date().toISOString();
        setCompleted((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, t.keys.includes(k) ? { ...v, posted_at: stamp } : v])));
        toast({ title: 'Results posted automatically', description: `${t.row.disciplineName} · ${t.row.divisionName}` });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, postingReady, autoPost, autoPostSince, viewOnly, canPost, completed, rows, book, show, photoKeys]);

  const overall = useMemo(() => overallClasses(show?.project_data, rows), [show, rows]);
  const overallByKey = useMemo(() => new Map(overall.map((c) => [c.classKey, c])), [overall]);
  const filteredRows = tiebreakerFirst(rows.filter((r) => {
    if (filters.status === 'alldone' && !allDone(r)) return false;
    if (filters.status === 'ready' && postOf(r).state !== 'ready') return false;
    if (filters.status === 'posted' && postOf(r).state !== 'posted') return false;
    if (!FILTER_FIELDS.every((f) => !filters[f.k] || f.get(r) === filters[f.k])) return false;
    if (filters.status === 'completed' && !completed[r.key]) return false;
    if (filters.status === 'open' && completed[r.key]) return false;
    if (filters.status === 'notstarted' && placingOf(r) !== 'notstarted') return false;
    if (filters.status === 'inprogress' && placingOf(r) !== 'inprogress') return false;
    return true;
  }));
  const anyFilter = Object.values(filters).some(Boolean);
  // Back goes where the portal was opened from. Remembered, because coming back from a
  // score sheet arrives here without the ?from= part.
  const fromKey = `scoringPortalFrom:${showId}`;
  const from = new URLSearchParams(window.location.search).get('from');
  if (from) sessionStorage.setItem(fromKey, from);
  const back = () => navigate((from || sessionStorage.getItem(fromKey)) === 'show'
    ? `/horse-show-manager/show/${showId}`
    : `/horse-show-manager/patterns-scoresheets/${showId}`);
  const open = (r) => {
    rememberPlace(r);
    // A view-only person opens the read-only class sheet, never the one that changes scores.
    navigate(`/horse-show-manager/scoring-portal/${showId}/${viewOnly ? 'class-sheet' : 'sheet'}?key=${encodeURIComponent(r.key)}`);
  };

  const onJudgesSaved = (next, scored) => { setScoredKeys(scored); setShow(next); };
  // Silence a judge (kept, but not counted) or turn them on again.
  const toggleSilence = async (r, on) => {
    setBusyKey(r.key);
    try {
      let after = null;
      await saveJudgeChoices({
        show,
        book,
        onSaved: (next, scored) => { after = { next, scored }; onJudgesSaved(next, scored); },
        change: (data) => setSilenced(data, r.classKey, r.judgeName, on),
      });
      // Already on the public page: refresh it so it shows only the counted judges.
      const nextRows = buildShowScoringRows(after.next, book, after.scored);
      const classRows = nextRows.filter((x) => x.classKey === r.classKey);
      if (classRows.some((x) => completed[x.key]?.posted_at)) {
        const only = classRows.filter((x) => !x.isSilenced && completed[x.key]).map((x) => x.key);
        const { error } = await setClassPosted(showId, { rows: nextRows, row: classRows[0], book, show: after.next, only }, true);
        if (error) throw new Error(`Saved, but the public results were not updated: ${error.message}`);
        const stamp = new Date().toISOString();
        setCompleted((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => {
          const line = classRows.find((x) => x.key === k);
          return [k, line ? { ...v, posted_at: line.isSilenced ? null : stamp } : v];
        })));
      }
      toast({
        title: on ? `${r.judgeName} is silenced` : `${r.judgeName} is counted again`,
        description: on ? 'The scores are kept but not counted for this class.' : 'The scores count again for this class.',
      });
    } catch (err) {
      toast({ title: 'Could not change the judge', description: err.message, variant: 'destructive' });
    } finally { setBusyKey(null); }
  };
  // Classes whose judges do not match the number set in step 1.
  const haveByClass = judgesByClass(rows);
  const judgeProblem = (r) => needText(haveByClass[r.classKey] || 0, judgeNeed(show?.project_data, r.classKey));

  // A setup button flashes red until every class is ready, then turns green.
  const lookOf = ({ total, ready: n }) => (!total ? '' : n === total
    ? 'border-emerald-600 bg-emerald-100 text-emerald-900 hover:bg-emerald-200 hover:text-emerald-900'
    : 'animate-pulse motion-reduce:animate-none border-red-600 bg-red-100 text-red-900 hover:bg-red-200 hover:text-red-900');
  const judging = assignmentProgress(show?.project_data, rows);
  const results = overallProgress(overall);
  const readyText = ({ total, ready: n }, what) => (total ? `${n} of ${total} classes ${what}` : undefined);
  const configItem = configKey ? overallByKey.get(configKey) : null;
  const editConfig = () => {
    setEditKey(configKey);
    setConfigKey(null);
    setPanel('overall');
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const previewConfig = () => window.open(`/horse-show-manager/results-management/${showId}/overall?key=${encodeURIComponent(configItem.itemId || configItem.classKey)}`, '_blank', 'noopener');

  if (!isLoading && show && !canPost) return <NoResultsAccess />;

  const showSetup = !isLoading && !viewOnly && rows.length > 0;
  const panelButton = (key, Icon, label, look = '', title = undefined) => (
    <Button type="button" variant={panel === key ? 'secondary' : 'outline'} size="sm" aria-expanded={panel === key} className={look} title={title}
      onClick={() => setPanel((p) => (p === key ? null : key))}>
      <Icon className="mr-1.5 h-4 w-4" /> {label}
      <ChevronDown className={`ml-1.5 h-4 w-4 transition-transform ${panel === key ? 'rotate-180' : ''}`} />
    </Button>
  );

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Scoring Portal</title></Helmet>
      <div ref={scrollRef} className="h-[100dvh] overflow-y-auto bg-background">
        <Navigation />
        <div className="mx-auto max-w-[1600px] px-4 py-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={back}>
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back
            </Button>
            <div className="flex items-center gap-2">
              <SectionAdminButton showId={showId} sectionKey="scoringPortal" />
            </div>
          </div>
          <div className="mb-1 flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="flex items-center gap-2 text-2xl font-semibold">
              <ClipboardList className="h-6 w-6" />
              Scoring Portal
            </h1>
            {showSetup && (
              <div className="flex flex-wrap items-center gap-2 border-l pl-4">
                {show && panelButton('judging', Gavel, 'Judging Configuration', lookOf(judging), readyText(judging, 'have their judges'))}
                {judgeNamesOf(rows).length > 0 && panelButton('access', UserCheck, 'Judge Access')}
                {show && panelButton('overall', Trophy, 'Configuring Overall Results', lookOf(results), readyText(results, 'ready'))}
              </div>
            )}
            {showSetup && postingReady && (
              <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm font-medium"
                title={autoPost ? 'On: classes post by themselves when all judges are done' : 'Off: approve each class in Results Entry'}>
                <Switch checked={autoPost} onCheckedChange={toggleAutoPost} />
                Auto Post Results
              </label>
            )}
          </div>
          <p className="mb-4 text-sm text-muted-foreground">
            {show?.project_name} · {rows.length} score sheet{rows.length === 1 ? '' : 's'} (one per class and judge). Click a row to open it.
          </p>

          {viewOnly && (
            <p className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100">
              <b>View only.</b> You can see every class and score. You cannot change anything.
            </p>
          )}

          {showSetup && <JudgeAccessPanel showId={showId} rows={rows} show={show} book={book} open={panel === 'access'} />}
          {showSetup && show && <OverallSetupPanel showId={showId} show={show} setShow={setShow} rows={rows} open={panel === 'overall'} editKey={editKey} onEditDone={clearEdit} />}
          {/* Stays mounted while closed: "Choose 1 more judge" on a row opens its window from here. */}
          {showSetup && show && (
            <div className={panel === 'judging' ? '' : 'hidden'}>
              <JudgeBar show={show} book={book} rows={rows} onSaved={onJudgesSaved} onJudgeAdded={setShow} focusKey={focusKey} onFocusDone={clearFocus} />
            </div>
          )}

          {isLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : !book && rows.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">No pattern book is linked to this show yet.</p>
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-muted-foreground">No classes with a pattern, score sheet, timed class or additional performance class were found.</p>
          ) : (
            <>
            <div ref={filterRef} className="sticky top-0 z-30 mb-3 flex flex-wrap items-end gap-3 rounded-xl border bg-muted p-3 shadow-sm">
              <span className="flex items-center gap-1.5 pb-2 text-sm font-semibold"><Filter className="h-4 w-4" /> Filters</span>
              {FILTER_FIELDS.map((f) => (
                <label key={f.k} className="flex flex-col text-xs font-medium text-muted-foreground">
                  {f.label}
                  <select
                    className={`mt-1 h-9 rounded-lg border px-2 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40 ${filters[f.k] ? 'border-primary bg-primary/10 font-medium' : 'bg-background'}`}
                    value={filters[f.k]}
                    onChange={(e) => setFilter(f.k, e.target.value)}
                  >
                    <option value="">All</option>
                    {optionsFor(f).map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </label>
              ))}
              <label className="flex flex-col text-xs font-medium text-muted-foreground">
                Placing status
                <select
                  className={`mt-1 h-9 rounded-lg border px-2 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40 ${filters.status ? 'border-primary bg-primary/10 font-medium' : 'bg-background'}`}
                  value={filters.status}
                  onChange={(e) => setFilter('status', e.target.value)}
                >
                  <option value="">All</option>
                  <option value="notstarted">Not started</option>
                  <option value="inprogress">In progress</option>
                  <option value="completed">Completed placing</option>
                  <option value="open">Not completed</option>
                  <option value="alldone">All judges done</option>
                  {postingReady && <option value="ready">Ready to post</option>}
                  {postingReady && <option value="posted">Posted</option>}
                </select>
              </label>
              {anyFilter && (
                <Button variant="outline" size="sm" className="h-9" onClick={() => setFilters(NO_FILTERS)}>
                  Clear
                </Button>
              )}
              <span className="ml-auto rounded-full bg-background px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">Showing {filteredRows.length} of {rows.length}</span>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left">
                  <tr>
                    <th className="px-2 py-2" title="Class number from the Schedule Layout">Class #</th>
                    <th className="px-2 py-2">Association</th>
                    <th className="px-2 py-2">Discipline</th>
                    <th className="px-2 py-2">Division</th>
                    <th className="px-2 py-2">Go</th>
                    <th className="px-2 py-2">Judge</th>
                    <th className="px-2 py-2">Type</th>
                    <th className="px-2 py-2">Date</th>
                    <th className="px-2 py-2" title="Where the placings are: not started, in progress, completed">Placing status</th>
                    <th className="px-2 py-2" title="Horses marked Done out of the horses in the class, for this judge">Judging progress</th>
                    <th className="px-2 py-2" title="What the judge is doing right now">Judging</th>
                    <th className="px-2 py-2">Judges done</th>
                    <th className="px-2 py-2">Score sheet</th>
                    <th className="px-2 py-2" />
                    <th className="px-2 py-2" title="How the overall result of the class is calculated">Result config</th>
                    {postingReady && <th className="px-2 py-2" title="Shown on the public Results page once posted">Public results</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.length === 0 && (
                    <tr><td colSpan={postingReady ? 16 : 15} className="px-3 py-8 text-center text-muted-foreground">No score sheets match these filters.</td></tr>
                  )}
                  {filteredRows.map((r, i) => {
                    const done = completed[r.key];
                    // Each class is one box: its details are written once, then one line per judge.
                    const newClass = i === 0 || r.classKey !== filteredRows[i - 1].classKey;
                    const shared = newClass ? '' : ' !text-transparent select-none [&>*]:invisible';
                    return (
                      <React.Fragment key={r.key}>
                        {newClass && i > 0 && (
                          <tr aria-hidden="true"><td colSpan={postingReady ? 16 : 15} className="h-3 border-y border-slate-300 bg-slate-100 p-0 dark:border-slate-700 dark:bg-slate-900" /></tr>
                        )}
                        <tr data-key={r.key} className={`cursor-pointer hover:bg-muted/60 ${newClass ? '' : 'border-t border-dashed'} ${r.key === lastKey ? 'bg-primary/5' : 'bg-background'}`} onClick={() => open(r)}>
                          <td className="border-l-4 border-l-primary px-2 py-2.5 font-semibold"><span className={newClass ? '' : 'invisible'}>{r.classNumber != null ? r.classNumber : '—'}</span></td>
                          <td className={`px-2 py-2.5${shared}`}>{r.associationId || '—'}</td>
                          <td className={`px-2 py-2.5 font-medium${shared}`}>
                            {r.disciplineName}
                            {r.subLabel && <span className="block text-xs text-muted-foreground">{r.subLabel}</span>}
                          </td>
                          <td className={`px-2 py-2.5${shared}`}>{r.divisionName}</td>
                          <td className={`px-2 py-2.5${shared}`}>{goText(r)}</td>
                          <td className="px-2 py-2.5">
                            {r.judgeName || '—'}
                            {newClass && judgeProblem(r) && (viewOnly
                              ? <span className="block text-xs text-amber-700">{judgeProblem(r)}</span>
                              : <button type="button" className="block text-left text-xs font-semibold text-amber-700 underline" onClick={(e) => { e.stopPropagation(); setFocusKey(r.classKey); }}>{judgeProblem(r)}</button>)}
                            {r.isSilenced && <span className="ml-1.5 whitespace-nowrap rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-800">Not counted</span>}
                            {!viewOnly && r.judgeName && !isRowFinal(show?.project_data, r) && (r.isSilenced || (haveByClass[r.classKey] || 0) > 1) && (
                              <button type="button" disabled={busyKey === r.key} className="mt-0.5 block text-xs text-muted-foreground underline hover:text-foreground"
                                title={r.isSilenced ? 'Count this judge again' : 'Keep the scores but do not count them'}
                                onClick={(e) => { e.stopPropagation(); toggleSilence(r, !r.isSilenced); }}>
                                {r.isSilenced ? 'Turn on again' : 'Silence'}
                              </button>
                            )}
                            {r.isTiebreaker && <span className="ml-1.5 whitespace-nowrap rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">Tiebreaker</span>}
                          </td>
                          <td className={`px-2 py-2.5${shared}`}>
                            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">{typeLabel(r)}</span>
                            {isCustom(r) && <span className="ml-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-900">Custom</span>}
                            {r.classGroup && <span className="ml-1 text-[10px] uppercase text-muted-foreground">{r.classGroup === 'timed' ? 'Timed class' : 'Additional'}</span>}
                          </td>
                          <td className={`px-2 py-2.5${shared}`}>{formatSheetDate(r.date)}</td>
                          <td className="px-2 py-2.5">
                            {done ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100"
                                onClick={(e) => { e.stopPropagation(); setOpenKey(openKey === r.key ? null : r.key); }}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Completed · {openKey === r.key ? 'Hide' : 'Placings'}
                              </button>
                            ) : placingOf(r) === 'inprogress'
                              ? <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">In progress</span>
                              : <span className="text-xs text-muted-foreground">Not started</span>}
                            {/* Typed from the paper sheet. Live-scored lines are changed on their own sheet. */}
                            {isRowFinal(show?.project_data, r) ? <span className="mt-1 block text-xs font-semibold text-emerald-700">Final</span> : (!done || isManualResult(done)) && !viewOnly && (
                              <button
                                type="button"
                                className="mt-1 block text-xs font-medium text-primary underline"
                                onClick={(e) => { e.stopPropagation(); rememberPlace(r); navigate(`/horse-show-manager/scoring-portal/${showId}/enter?key=${encodeURIComponent(r.key)}`); }}
                              >
                                {done ? 'Edit results' : 'Enter results'}
                              </button>
                            )}
                          </td>
                          <td className="px-2 py-2.5">
                            {(() => {
                              const p = progress[r.key] || { total: 0, done: 0 };
                              const doneN = done ? p.total : p.done;
                              const pct = p.total ? Math.round((doneN / p.total) * 100) : 0;
                              if (!p.total) return <span className="text-xs text-muted-foreground">{done ? '—' : '0 of 0'}</span>;
                              return (
                                <span className="block min-w-[90px]">
                                  <span className="text-xs font-medium">{doneN} of {p.total}</span>
                                  <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                    <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                                  </span>
                                </span>
                              );
                            })()}
                          </td>
                          <td className="px-2 py-2.5">
                            {done
                              ? <span className="text-xs font-medium text-emerald-700">Judged</span>
                              : (progress[r.key]?.total || 0) > 0
                                ? <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-900"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-600" /> Being judged</span>
                                : <span className="text-xs text-muted-foreground">Waiting for judges</span>}
                            <button
                              type="button"
                              className="mt-1 block text-xs font-medium text-primary underline"
                              title="Watch every judge of this class score, live"
                              onClick={(e) => { e.stopPropagation(); rememberPlace(r); navigate(`/horse-show-manager/scoring-portal/${showId}/live?key=${encodeURIComponent(r.key)}`); }}
                            >
                              Real-time judging
                            </button>
                          </td>
                          <td className="px-2 py-2.5">
                            {(() => {
                              const js = classJudges.get(classKey(r)) || [];
                              const n = js.filter((x) => x.done).length;
                              const every = js.length > 0 && n === js.length;
                              return (
                                <span
                                  title={js.map((x) => `${x.done ? '✔' : '○'} ${x.name}`).join('\n')}
                                  className={every
                                    ? 'inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-100'
                                    : 'text-xs text-muted-foreground'}
                                >
                                  {every ? <><CheckCircle2 className="h-3.5 w-3.5" /> All judges done</> : `${n} of ${js.length}`}
                                  {js.length > 1 && <span className="ml-1 whitespace-nowrap tracking-wide">{js.map((x) => (x.done ? '✔' : '○')).join(' ')}</span>}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="px-2 py-2.5">
                            {done ? (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium hover:bg-muted"
                                title="Whole class on one printable sheet"
                                onClick={(e) => { e.stopPropagation(); rememberPlace(r); navigate(`/horse-show-manager/scoring-portal/${showId}/class-sheet?key=${encodeURIComponent(r.key)}`); }}
                              >
                                <FileText className="h-3.5 w-3.5" /> Score sheet
                              </button>
                            ) : <span className="text-xs text-muted-foreground">—</span>}
                          </td>
                          <td className="px-2 py-2.5 text-muted-foreground"><ChevronRight className="h-4 w-4" /></td>
                          <td className="px-2 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                            {newClass && (() => {
                              const c = overallByKey.get(r.classKey);
                              if (!c || c.state === 'single') return <span className="text-xs text-muted-foreground">—</span>;
                              const ok = c.state === 'ready';
                              const text = ok ? 'Configured' : c.state === 'none' ? 'Not configured' : 'No tiebreaker judge';
                              return (
                                <button type="button" className="rounded-full p-1 hover:bg-muted" title={`${text}. Click to see.`} aria-label={`Result configuration: ${text}`} onClick={() => setConfigKey(r.classKey)}>
                                  {ok ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <XCircle className="h-5 w-5 text-red-600" />}
                                </button>
                              );
                            })()}
                          </td>
                          {postingReady && (
                            <td className="px-2 py-2.5" onClick={(e) => e.stopPropagation()}>
                              {(() => {
                                if (r.isSilenced) return <span className="text-xs text-muted-foreground">Not counted</span>;
                                const ps = postOf(r);
                                if (viewOnly) {
                                  return ps.state === 'posted'
                                    ? <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-100"><Globe className="h-3.5 w-3.5" /> Posted</span>
                                    : <span className="text-xs text-muted-foreground">{ps.state === 'ready' ? 'Ready to post' : 'Waiting for judges'}</span>;
                                }
                                if (r.scheduleItemId) {
                                  if (ps.state === 'posted') {
                                    return <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-100"><Globe className="h-3.5 w-3.5" /> Posted</span>;
                                  }
                                  if (ps.state === 'ready') {
                                    return <button type="button" className="text-xs font-medium text-primary underline" onClick={() => navigate(`/horse-show-manager/results-management/${showId}`)}>Approve in Results</button>;
                                  }
                                }
                                if (ps.state === 'posted') {
                                  return (
                                    <span className="inline-flex items-center gap-1.5">
                                      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-100"><Globe className="h-3.5 w-3.5" /> Posted</span>
                                      <button type="button" disabled={busyKey === r.key} className="text-xs text-muted-foreground underline hover:text-foreground" onClick={() => doPost(r, false)}>Unpost</button>
                                    </span>
                                  );
                                }
                                if (ps.state === 'ready') {
                                  return <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={busyKey === r.key} onClick={() => doPost(r, true)}>Post results</Button>;
                                }
                                return <span className="text-xs text-muted-foreground">Waiting for judges</span>;
                              })()}
                            </td>
                          )}
                        </tr>
                        {done && openKey === r.key && (
                          <tr className="border-t bg-emerald-50/60 dark:bg-emerald-950/20">
                            <td colSpan={postingReady ? 16 : 15} className="px-3 py-3">
                              <p className="mb-2 text-xs font-medium text-muted-foreground">
                                Placings for {r.judgeName || 'this judge'} · {r.divisionName}
                              </p>
                              {(done.results || []).length === 0 ? (
                                <p className="text-sm text-muted-foreground">No horses were scored.</p>
                              ) : (
                                <ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
                                  {done.results.map((x) => (
                                    <li key={`${x.work_order}-${x.back_number}`} className="flex items-center gap-2 rounded-md border bg-background px-2 py-1.5 text-xs">
                                      <span className="w-9 text-sm font-bold">{x.placing ? ordinal(x.placing) : x.status === 'no_time' ? 'NT' : 'DQ'}</span>
                                      <span className="flex-1">
                                        <span className="block font-medium">#{x.back_number}</span>
                                        <span className="block text-[10px] text-muted-foreground">{workOrderLabel(x.work_order)}</span>
                                      </span>
                                      <span className="font-semibold">{x.status === 'dq' || x.total == null ? '—' : x.status === 'timed' ? `${Number(x.total).toFixed(3)}s` : formatScore(x.total)}</span>
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
          <OverallConfigDialog
            item={configItem}
            onClose={() => setConfigKey(null)}
            onPreview={previewConfig}
            onEdit={showSetup ? editConfig : null}
            onJudging={showSetup ? () => { setConfigKey(null); setPanel('judging'); scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }); } : null}
          />
        </div>
      </div>
    </>
  );
};

export default ShowScoringPortalPage;
