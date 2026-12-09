import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Wand2, Save, Search, ClipboardList, Check, Clock, BarChart3 } from 'lucide-react';
import { ClassResultsCard } from './ClassResultsCard';
import { getScheduledClasses, initializeResults, getResultsStats, hasEntryData } from '@/lib/resultsUtils';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { useToast } from '@/components/ui/use-toast';
import { judgeLinesByClass, classKeyOf, unfinishedJudges } from '@/lib/resultsJudges';
import { matchQrToRows } from '@/lib/manualResults';
import { setClassPosted, setClassPhotosPublic, loadAutoPost, saveAutoPost, addMissingDayArena, lockSheets, unlockSheets, loadLockedKeys, missingLocks } from '@/lib/scoringPosting';

export const ResultsDashboard = ({ show, onSave, isSaving }) => {
  const pd = show?.project_data || {};
  const [classResults, setClassResults] = useState(() => pd.results?.classResults || {});
  const [settings, setSettings] = useState(() => pd.results?.settings || { defaultPlacings: 6, defaultScoringType: 'placed' });
  const [searchTerm, setSearchTerm] = useState('');
  const [dirty, setDirty] = useState(false);
  const { toast } = useToast();
  // ?key= comes from Patterns & Scoresheets: open that judge line.
  const [searchParams] = useSearchParams();
  const focusKey = searchParams.get('key') || '';

  // Judges and what each one has sent: tablet or typed placings, and photos from the QR code.
  const { rows, book, show: scoringShow } = useShowScoringClasses(show?.id);
  const [saved, setSaved] = useState({});
  const [liveKeys, setLiveKeys] = useState(() => new Set());
  const [sheetPhotos, setSheetPhotos] = useState([]);
  const [autoPost, setAutoPost] = useState(null); // null = not available
  const [busyId, setBusyId] = useState(null);
  const [lockedKeys, setLockedKeys] = useState(null); // judge lines locked in the database; null = not known

  const loadSaved = useCallback(async () => {
    if (!show?.id) return;
    const id = String(show.id);
    const [results, posted, entries, photos, auto] = await Promise.all([
      supabase.from('scoring_class_results').select('sheet_key, results, completed_at').eq('show_id', id),
      // Read on its own, so the list still loads if the posting column is not there yet.
      supabase.from('scoring_class_results').select('sheet_key, posted_at').eq('show_id', id),
      supabase.from('scoring_entries').select('sheet_key').eq('show_id', id),
      supabase.rpc('list_posted_score_sheets', { p_project_id: show.id }),
      loadAutoPost(id),
    ]);
    if (results.error) { toast({ title: 'Could not load the judges\u2019 results', description: results.error.message, variant: 'destructive' }); return; }
    const postedBy = Object.fromEntries((posted.data || []).map((d) => [d.sheet_key, d.posted_at]));
    setSaved(Object.fromEntries((results.data || []).map((d) => [d.sheet_key, { ...d, posted_at: postedBy[d.sheet_key] || null }])));
    setLiveKeys(new Set((entries.data || []).map((e) => e.sheet_key)));
    setSheetPhotos(photos.data?.sheets || []);
    setAutoPost(auto.ok ? auto.on : null);
    setLockedKeys(await loadLockedKeys(id));
  }, [show?.id, toast]);
  useEffect(() => {
    loadSaved();
    // Judges score on other devices, so refresh when this tab is opened again.
    window.addEventListener('focus', loadSaved);
    return () => window.removeEventListener('focus', loadSaved);
  }, [loadSaved]);

  useEffect(() => {
    if (show?.id && rows.length > 0) addMissingDayArena(show.id, { rows, projectData: scoringShow?.project_data });
  }, [show?.id, rows, scoringShow]);

  const lineMap = useMemo(() => judgeLinesByClass(rows), [rows]);
  // The newest photo wins when a judge's sheet was uploaded twice.
  const photoByKey = useMemo(() => {
    const out = {};
    [...sheetPhotos].sort((a, b) => String(a.posted_at || '').localeCompare(String(b.posted_at || '')))
      .forEach((p) => { const found = matchQrToRows(p, rows); if (found.length === 1) out[found[0].key] = p; });
    return out;
  }, [sheetPhotos, rows]);

  const scheduledClasses = useMemo(() => getScheduledClasses(pd), [pd]);
  const stats = useMemo(() => {
    const base = getResultsStats(classResults, scheduledClasses);
    const withData = scheduledClasses.filter((sc) => classResults[sc.itemId]?.entries?.some(hasEntryData)
      || (lineMap[sc.itemId] || []).some((l) => saved[l.key])).length;
    return { ...base, withData };
  }, [classResults, scheduledClasses, lineMap, saved]);

  const handleChange = useCallback((classId, newResult) => {
    setClassResults(prev => ({ ...prev, [classId]: newResult }));
    setDirty(true);
  }, []);

  const handleAutoGenerate = () => {
    const initialized = initializeResults(pd, settings);
    // Merge: keep existing entries, add missing classes
    const merged = { ...initialized.classResults };
    for (const [key, existing] of Object.entries(classResults)) {
      if (existing.status === 'final' || existing.scoreSheets?.length || existing.entries?.some(hasEntryData)) {
        merged[key] = existing; // preserve user data
      }
    }
    setClassResults(merged);
    setDirty(true);
  };

  const blankResult = (sc) => classResults[sc.itemId]
    || { classNumber: sc.classNumber, className: sc.className, status: 'pending', scoringType: 'placed', entries: [] };

  // Mark Final = approve: saved at once, frozen, and sent to the public Results page.
  // Reopen takes it off the public page again.
  const setFinal = async (sc, on) => {
    const files = classResults[sc.itemId]?.scoreSheets || [];
    const missing = on ? unfinishedJudges(lineMap[sc.itemId] || [], { saved, liveKeys, files, photos: photoByKey }) : [];
    if (missing.length > 0 && !window.confirm(`Not finished yet:\n\n${missing.join('\n')}\n\nMark Final anyway? It locks the class, and only what has arrived becomes public.`)) return;
    const next = {
      ...classResults,
      [sc.itemId]: { ...blankResult(sc), status: on ? 'final' : 'in-progress', updatedAt: new Date().toISOString() },
    };
    setBusyId(sc.itemId);
    const ok = await onSave({ ...pd, results: { classResults: next, settings } });
    if (!ok) { setBusyId(null); return; }
    setClassResults(next);
    setDirty(false);
    const lines = lineMap[sc.itemId] || [];
    const lineKeys = lines.map((l) => l.key);
    // Reopen first lets the judges change the class again; Mark Final locks it after posting (below).
    if (!on) {
      const unlocked = await unlockSheets(show.id, lineKeys);
      if (unlocked.error) toast({ title: 'Reopened, but the database lock is still on', description: unlocked.error.message, variant: 'destructive' });
      else setLockedKeys((k) => (k ? new Set([...k].filter((x) => !lineKeys.includes(x))) : k));
    }
    const only = lines.filter((l) => saved[l.key]).map((l) => l.key);
    const classes = new Map(lines.map((l) => [classKeyOf(l.row), l.row]));
    for (const row of classes.values()) {
      if (on && !lines.some((l) => saved[l.key] && classKeyOf(l.row) === classKeyOf(row))) {
        // No judge sent placings, but a photo may have arrived: it still becomes public.
        await setClassPhotosPublic(show.id, { rows, row }, true);
        continue;
      }
      const { error } = await setClassPosted(show.id, { rows, row, book, show: scoringShow, only: on ? only : undefined }, on);
      if (error) {
        toast({ title: on ? 'Saved as Final, but not published' : 'Reopened, but still public', description: error.message, variant: 'destructive' });
        break;
      }
    }
    if (on) {
      const locked = await lockSheets(show.id, lineKeys);
      if (locked.error) toast({ title: 'Saved as Final, but the database lock failed', description: locked.error.message, variant: 'destructive' });
    }
    await loadSaved();
    setBusyId(null);
  };

  // Classes that were Final before the database lock existed get locked the first time this page opens.
  useEffect(() => {
    if (lockedKeys === null || busyId || rows.length === 0) return;
    const finalKeys = scheduledClasses.filter((sc) => classResults[sc.itemId]?.status === 'final').flatMap((sc) => (lineMap[sc.itemId] || []).map((l) => l.key));
    const todo = missingLocks(finalKeys, lockedKeys);
    if (todo.length === 0) return;
    lockSheets(show.id, todo).then(({ error }) => { if (!error) setLockedKeys((k) => new Set([...(k || []), ...todo])); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedKeys, rows.length, classResults, busyId]);

  const toggleAutoPost = async (on) => {
    setAutoPost(on);
    const { error } = await saveAutoPost(show.id, on);
    if (error) { setAutoPost(!on); toast({ title: 'Could not save the Auto-post setting', description: error.message, variant: 'destructive' }); }
  };

  const handleSave = () => {
    onSave({
      ...pd,
      results: { classResults, settings },
    });
    setDirty(false);
  };

  // Same filters as the Scoring Portal list.
  const [filters, setFilters] = useState({ discipline: '', division: '', judge: '', day: '', arena: '', status: '' });
  const setFilter = (name, value) => setFilters((f) => ({ ...f, [name]: value }));
  // Public is its own filter: a class can be Final and Public at the same time.
  const matchesStatus = (sc, wanted) => (wanted === 'public'
    ? (lineMap[sc.itemId] || []).some((l) => saved[l.key]?.posted_at)
    : blankResult(sc).status === wanted);
  const filterClasses = (classes) => classes.filter((sc) => {
    const lines = lineMap[sc.itemId] || [];
    if (filters.discipline && !lines.some((l) => l.row.disciplineName === filters.discipline)) return false;
    if (filters.division && !lines.some((l) => l.row.divisionName === filters.division)) return false;
    if (filters.judge && !lines.some((l) => l.row.judgeName === filters.judge)) return false;
    if (filters.day && sc.dayLabel !== filters.day) return false;
    if (filters.arena && sc.arenaName !== filters.arena) return false;
    if (filters.status && !matchesStatus(sc, filters.status)) return false;
    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return sc.className.toLowerCase().includes(q) || String(sc.classNumber ?? '').includes(q) || sc.arenaName?.toLowerCase().includes(q);
  });
  const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  const anyFilter = Object.values(filters).some(Boolean);

  const renderClassCards = (classes) => {
    const filtered = classes;
    if (filtered.length === 0) return <p className="text-sm text-muted-foreground py-4 text-center">No matching classes.</p>;
    return filtered.map(sc => (
      <ClassResultsCard
        key={sc.itemId}
        classId={sc.itemId}
        // The number always comes from today's Schedule, not from the saved result.
        result={{ ...blankResult(sc), classNumber: sc.classNumber }}
        onChange={handleChange}
        showId={show?.id}
        lines={lineMap[sc.itemId] || []}
        saved={saved}
        liveKeys={liveKeys}
        photos={photoByKey}
        rows={rows}
        book={book}
        show={scoringShow}
        onSaved={loadSaved}
        onFinal={() => setFinal(sc, true)}
        onReopen={() => setFinal(sc, false)}
        busy={busyId === sc.itemId || isSaving}
        focusKey={(lineMap[sc.itemId] || []).some((l) => l.key === focusKey) ? focusKey : ''}
        arenaName={sc.arenaName}
        dayLabel={sc.dayLabel}
      />
    ));
  };

  if (scheduledClasses.length === 0) {
    return (
      <div className="text-center py-16 border-2 border-dashed rounded-lg">
        <ClipboardList className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
        <p className="text-muted-foreground font-medium">No scheduled classes found.</p>
        <p className="text-sm text-muted-foreground mt-1">Build your schedule in the Schedule Builder first, then come back to enter results.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="rounded-lg border p-3 text-center">
          <ClipboardList className="h-5 w-5 mx-auto text-muted-foreground mb-1" />
          <div className="text-2xl font-bold">{stats.total}</div>
          <div className="text-xs text-muted-foreground">Total Classes</div>
        </div>
        <div className="rounded-lg border p-3 text-center">
          <Clock className="h-5 w-5 mx-auto text-blue-500 mb-1" />
          <div className="text-2xl font-bold">{stats.withData}</div>
          <div className="text-xs text-muted-foreground">Results Entered</div>
        </div>
        <div className="rounded-lg border p-3 text-center">
          <Check className="h-5 w-5 mx-auto text-emerald-500 mb-1" />
          <div className="text-2xl font-bold">{stats.finalized}</div>
          <div className="text-xs text-muted-foreground">Finalized</div>
        </div>
        <div className="rounded-lg border p-3 text-center">
          <BarChart3 className="h-5 w-5 mx-auto text-amber-500 mb-1" />
          <div className="text-2xl font-bold">{stats.percentComplete}%</div>
          <div className="text-xs text-muted-foreground">Complete</div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 flex-wrap">
        {scheduledClasses.some((sc) => !lineMap[sc.itemId]) && (
          <Button variant="outline" size="sm" onClick={handleAutoGenerate} title="Blank rows for classes that have no judge">
            <Wand2 className="h-4 w-4 mr-1.5" /> Auto-Generate Entries
          </Button>
        )}
        {autoPost !== null && (
          <label className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs">
            <input type="checkbox" className="h-4 w-4" checked={autoPost} onChange={(e) => toggleAutoPost(e.target.checked)} />
            <span className="font-medium">Auto-post when all judges are done</span>
          </label>
        )}
        <div className="flex-1" />
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search classes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-8 h-8 text-sm"
          />
        </div>
        <Button onClick={handleSave} disabled={!dirty || isSaving} size="sm">
          <Save className="h-4 w-4 mr-1.5" /> {isSaving ? 'Saving...' : 'Save Results'}
          {dirty && <Badge variant="destructive" className="ml-2 text-[10px] px-1">unsaved</Badge>}
        </Button>
      </div>

      {/* Filters, like the Scoring Portal list */}
      {(() => {
        const allRows = Object.values(lineMap).flat().map((l) => l.row);
        const visible = filterClasses(scheduledClasses);
        const selectClass = (on) => `mt-1 h-9 rounded-lg border px-2 text-sm text-foreground shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/40 ${on ? 'border-primary bg-primary/10 font-medium' : 'bg-background'}`;
        const pick = (name, label, options) => (
          <label key={name} className="flex flex-col text-xs font-medium text-muted-foreground">
            {label}
            <select className={selectClass(filters[name])} value={filters[name]} onChange={(e) => setFilter(name, e.target.value)}>
              <option value="">All</option>
              {options.map((o) => (Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>))}
            </select>
          </label>
        );
        return (
          <>
            <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-muted/30 p-3">
              {pick('discipline', 'Discipline', uniq(allRows.map((r) => r.disciplineName)))}
              {pick('division', 'Division', uniq(allRows.map((r) => r.divisionName)))}
              {pick('judge', 'Judge', uniq(allRows.map((r) => r.judgeName)))}
              {pick('day', 'Day', uniq(scheduledClasses.map((c) => c.dayLabel)))}
              {pick('arena', 'Arena', uniq(scheduledClasses.map((c) => c.arenaName)))}
              {pick('status', 'Status', [['pending', 'Pending'], ['in-progress', 'In Progress'], ['final', 'Final'], ['public', 'Public']])}
              {anyFilter && <button type="button" className="pb-2 text-xs text-primary underline" onClick={() => setFilters({ discipline: '', division: '', judge: '', day: '', arena: '', status: '' })}>Clear filters</button>}
              <span className="ml-auto pb-2 text-xs text-muted-foreground">Showing {visible.length} of {scheduledClasses.length}</span>
            </div>
            <div className="hidden items-center gap-3 px-4 text-xs font-semibold text-muted-foreground md:flex">
              <span className="w-4" /><span className="w-10">Class #</span><span className="flex-1">Class</span>
              <span className="w-28">Day</span><span className="w-24">Arena</span><span className="w-28">Judges done</span><span className="w-16">Public</span><span className="w-20">Status</span>
            </div>
            <div className="space-y-2">{renderClassCards(visible)}</div>
          </>
        );
      })()}
    </div>
  );
};
