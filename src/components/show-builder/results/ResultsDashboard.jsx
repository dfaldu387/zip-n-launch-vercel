import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Wand2, Save, Search, ClipboardList, Check, Clock, BarChart3 } from 'lucide-react';
import { ClassResultsCard } from './ClassResultsCard';
import { getScheduledClasses, initializeResults, getResultsStats, hasEntryData } from '@/lib/resultsUtils';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { useToast } from '@/components/ui/use-toast';
import { judgeLinesByClass, classKeyOf, unfinishedJudges } from '@/lib/resultsJudges';
import { matchQrToRows } from '@/lib/manualResults';
import { setClassPosted, setClassPhotosPublic, loadAutoPost, saveAutoPost, addMissingDayArena } from '@/lib/scoringPosting';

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

  // Group by day and arena
  const byDay = useMemo(() => {
    const map = {};
    for (const sc of scheduledClasses) {
      if (!map[sc.dayId]) map[sc.dayId] = { label: sc.dayLabel, classes: [] };
      map[sc.dayId].classes.push(sc);
    }
    return Object.values(map);
  }, [scheduledClasses]);

  const byArena = useMemo(() => {
    const map = {};
    for (const sc of scheduledClasses) {
      const key = `${sc.dayId}::${sc.arenaId}`;
      if (!map[key]) map[key] = { label: `${sc.arenaName} — ${sc.dayLabel}`, classes: [] };
      map[key].classes.push(sc);
    }
    return Object.values(map);
  }, [scheduledClasses]);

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
    await loadSaved();
    setBusyId(null);
  };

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

  const filterClasses = (classes) => {
    if (!searchTerm) return classes;
    const q = searchTerm.toLowerCase();
    return classes.filter(sc =>
      sc.className.toLowerCase().includes(q) ||
      String(sc.classNumber ?? '').includes(q) ||
      sc.arenaName?.toLowerCase().includes(q)
    );
  };

  const renderClassCards = (classes) => {
    const filtered = filterClasses(classes);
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

      {/* Tabs */}
      <Tabs defaultValue="all">
        <TabsList>
          <TabsTrigger value="all">All Classes</TabsTrigger>
          <TabsTrigger value="byDay">By Day</TabsTrigger>
          <TabsTrigger value="byArena">By Arena</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="space-y-2 mt-4">
          {renderClassCards(scheduledClasses)}
        </TabsContent>

        <TabsContent value="byDay" className="space-y-6 mt-4">
          {byDay.map((group, i) => (
            <div key={i}>
              <h3 className="font-semibold text-sm mb-2 text-muted-foreground">{group.label}</h3>
              <div className="space-y-2">
                {renderClassCards(group.classes)}
              </div>
            </div>
          ))}
        </TabsContent>

        <TabsContent value="byArena" className="space-y-6 mt-4">
          {byArena.map((group, i) => (
            <div key={i}>
              <h3 className="font-semibold text-sm mb-2 text-muted-foreground">{group.label}</h3>
              <div className="space-y-2">
                {renderClassCards(group.classes)}
              </div>
            </div>
          ))}
        </TabsContent>
      </Tabs>
    </div>
  );
};
