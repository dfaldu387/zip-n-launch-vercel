import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useParams, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { updateProjectData } from '@/lib/updateProjectData';
import { isWizardReadOnly } from '@/lib/moduleStatusService';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { judgeLinesByClass, classKeyOf, lineSource } from '@/lib/resultsJudges';
import { getScheduledClasses } from '@/lib/resultsUtils';
import { formatScore } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { cn } from '@/lib/utils';
import { buildOverallResults, settingsProblem, resolveSettings, readSettings, ownSettings, saveClassSettings } from '@/lib/overallResults';
import { classLabel } from '@/lib/scoringJudgeSets';
import OverallSettingsCard from '@/components/results/OverallSettingsCard';

const SOURCE_TEXT = { tablet: 'Received', typed: 'Received', scoring: 'Still scoring', waiting: 'Nothing yet' };
const show2 = (n) => formatScore(Math.round(n * 100) / 100);

// Preview only: this page reads the judges' results and saves nothing.
const OverallTable = ({ lines, saved, liveKeys, settings }) => {
  const judges = lines.map((l) => ({ key: l.key, name: l.title, tiebreaker: l.row.isTiebreaker, results: saved[l.key]?.results || null }));
  const problem = settingsProblem(judges, settings);
  const rows = buildOverallResults(judges, settings);
  const placingType = settings.type === 'placing';
  const usesPoints = settings.calc === 'pointsSum' || settings.calc === 'pointsAvg';

  const cellText = (c) => {
    if (c.status === 'dq') return <span className="font-medium text-destructive">DQ</span>;
    if (!placingType) return c.value === null ? '—' : show2(c.value);
    return (
      <>
        {c.placing ? ordinal(c.placing) : '—'}
        {usesPoints && c.value !== null && <span className="ml-1 text-xs text-muted-foreground">({show2(c.value)})</span>}
      </>
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {lines.map((l) => {
          const source = lineSource(saved[l.key], liveKeys.has(l.key));
          return (
            <Badge key={l.key} variant="secondary" className="text-xs font-normal">
              <span className="font-semibold">{l.title}</span>
              <span className="ml-1 text-muted-foreground">· {SOURCE_TEXT[source]}</span>
            </Badge>
          );
        })}
      </div>

      {lines.length < 2 && <p className="text-sm text-muted-foreground">This class has one judge. Overall results need two or more.</p>}

      {problem ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{problem}</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No judge has sent results for this class yet.</p>
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Place</th>
                  <th className="px-3 py-2 text-left font-medium">Back #</th>
                  {lines.map((l) => <th key={l.key} className="px-3 py-2 text-right font-medium">{l.title}</th>)}
                  <th className="px-3 py-2 text-right font-medium">{settings.calc.endsWith('Avg') ? 'Average' : 'Total'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.backNumber} className={cn('border-t', r.state !== 'ranked' && 'bg-muted/30')}>
                    <td className="px-3 py-1.5 font-semibold">{r.placing ? ordinal(r.placing) : '—'}</td>
                    <td className="px-3 py-1.5 font-mono">{r.backNumber}</td>
                    {r.cells.map((c, i) => (
                      <td key={lines[i].key} className="px-3 py-1.5 text-right tabular-nums">
                        {!c ? <span className="text-muted-foreground">—</span>
                          : <span className={cn(c.dropped && 'text-muted-foreground line-through')}>{cellText(c)}</span>}
                      </td>
                    ))}
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {r.total !== null && <span className="font-semibold">{show2(r.total)}</span>}
                      {r.note && <span className="block text-xs text-muted-foreground">{r.note}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">A crossed-out result is not counted in the total.</p>
        </>
      )}
    </div>
  );
};

const OverallResultsPage = () => {
  const { showId } = useParams();
  const [searchParams] = useSearchParams();
  const itemId = searchParams.get('key') || '';
  const { isLoading, show, setShow, rows, canPost, viewOnly } = useShowScoringClasses(showId);

  const [saved, setSaved] = useState(null);
  const [liveKeys, setLiveKeys] = useState(() => new Set());
  const [error, setError] = useState('');
  // `draft` holds changes not saved yet.
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  const load = useCallback(async () => {
    const id = String(showId);
    const [results, entries] = await Promise.all([
      supabase.from('scoring_class_results').select('sheet_key, results').eq('show_id', id),
      supabase.from('scoring_entries').select('sheet_key').eq('show_id', id),
    ]);
    if (results.error) { setError(results.error.message); return; }
    setError('');
    setSaved(Object.fromEntries((results.data || []).map((d) => [d.sheet_key, d])));
    setLiveKeys(new Set((entries.data || []).map((e) => e.sheet_key)));
  }, [showId]);
  useEffect(() => {
    load();
    // Judges score on other devices, so refresh when this tab is opened again.
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);

  // One schedule box can hold more than one scoring class; each gets its own table.
  const groups = useMemo(() => {
    const byClass = new Map();
    // A class that is not on the schedule is opened by its class key instead.
    const placed = rows.map((r) => (r.scheduleItemId ? r : { ...r, scheduleItemId: r.classKey }));
    (judgeLinesByClass(placed)[itemId] || []).forEach((l) => {
      const ck = classKeyOf(l.row);
      if (!byClass.has(ck)) byClass.set(ck, []);
      byClass.get(ck).push(l);
    });
    return [...byClass.entries()];
  }, [rows, itemId]);
  // Judges are chosen by position (A, B, C), so use the class with the most judges.
  const judgeLines = useMemo(() => groups.reduce((most, [, lines]) => (lines.length > most.length ? lines : most), []), [groups]);
  const classes = useMemo(() => groups.map(([classKey]) => ({ classKey, itemId })), [groups, itemId]);
  // What was saved for this class.
  const firstKey = classes[0]?.classKey;
  const stored = ownSettings(show?.project_data, firstKey, itemId);
  const resolved = useMemo(() => resolveSettings(show?.project_data, firstKey, itemId), [show, firstKey, itemId]);
  const base = resolved.settings;
  // Number boxes are kept as typed; the numbers are read from them below.
  const form = draft || base;
  const change = useCallback((patch) => setDraft((d) => ({ ...(d || base), ...patch })), [base]);
  const scheduled = useMemo(() => getScheduledClasses(show?.project_data || {}).find((sc) => sc.itemId === itemId), [show, itemId]);

  if (isLoading || (!saved && !error)) {
    return <div className="flex h-screen items-center justify-center"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div>;
  }
  if (show && !canPost) return <NoResultsAccess />;

  const settings = readSettings(form);
  const judgeNames = judgeLines.map((l) => l.title);
  const changed = draft !== null && JSON.stringify(draft) !== JSON.stringify(base);
  const judgesChanged = !!stored?.judgeNames && judgeNames.length > 0 && stored.judgeNames.join('|') !== judgeNames.join('|');
  const locked = isWizardReadOnly(show?.project_data, 'results');
  const cannotSave = settingsProblem(judgeNames.map(() => ({ results: [] })), settings);

  // own = the settings to keep for this class; null = go back to the show's settings.
  const save = async (own) => {
    setSaving(true);
    try {
      const next = await updateProjectData(supabase, showId, (latest) => {
        if (isWizardReadOnly(latest, 'results')) throw new Error('Results Entry has been locked. Refresh the page.');
        return saveClassSettings(latest, classes, own);
      });
      setShow((s) => ({ ...s, project_data: next }));
      setDraft(null);
      toast({ title: own ? 'Settings saved' : 'Settings of this class removed' });
    } catch (e) {
      toast({ title: 'Could not save the settings', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const status = locked ? 'Results Entry is locked.'
    : viewOnly ? 'You have view-only access.'
      : changed ? 'Changes are not saved yet.'
        : stored ? 'This class has its own settings.'
          : resolved.source === 'show' ? 'Using the show setting from the Scoring Portal.' : 'Not saved yet. These are the starting settings.';
  const blocked = saving || locked || viewOnly;
  const nothingNew = !changed && !judgesChanged && resolved.source !== 'start';
  const footer = (
    <div className="space-y-2">
      <Button type="button" className="w-full" onClick={() => save({ ...settings, judgeNames })} disabled={blocked || !!cannotSave || nothingNew}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Save for this class
      </Button>
      {stored && (
        <Button type="button" variant="outline" className="w-full" onClick={() => save(null)} disabled={blocked}>
          {show?.project_data?.overallResultsDefault ? 'Use the show setting' : 'Remove these settings'}
        </Button>
      )}
      <p className="text-xs text-muted-foreground">{status}</p>
    </div>
  );

  return (
    <>
      <Helmet><title>Overall Results - Horse Show Manager</title></Helmet>
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="mx-auto max-w-7xl space-y-5 px-4 py-12 sm:px-6 lg:px-8">
          <PageHeader title="Overall Results" backTo={`/horse-show-manager/results-management/${showId}`} />
          {!scheduled && groups.length > 0 && <h2 className="text-lg font-semibold">{classLabel(groups[0][1][0].row)}</h2>}
          {scheduled && (
            <h2 className="text-lg font-semibold">
              {scheduled.classNumber != null && <span className="mr-2 font-mono text-muted-foreground">#{scheduled.classNumber}</span>}
              {scheduled.className}
            </h2>
          )}
          <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
            The result below is a preview: the public does not see it, and the judges&apos; scores are not changed.
          </p>

          {error && <p className="text-sm text-destructive">Could not load the judges&apos; results: {error}</p>}
          {!error && groups.length === 0 && <p className="text-sm text-muted-foreground">No judges were found for this class.</p>}

          {judgesChanged && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              The judges of this class changed after these settings were saved. Check the judge choices, then save again.
            </p>
          )}

          {!error && groups.length > 0 && (
            <div className="grid items-start gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
              <OverallSettingsCard settings={form} judgeNames={judgeNames} onChange={change} footer={footer} />
              <div className="space-y-5">
                {groups.map(([ck, lines]) => (
                  <section key={ck} className="space-y-2">
                    {groups.length > 1 && <h3 className="text-sm font-semibold">{lines[0].group}</h3>}
                    <OverallTable lines={lines} saved={saved} liveKeys={liveKeys} settings={settings} />
                  </section>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </>
  );
};

export default OverallResultsPage;
