import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useParams, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { judgeLinesByClass, classKeyOf, lineSource } from '@/lib/resultsJudges';
import { getScheduledClasses } from '@/lib/resultsUtils';
import { formatScore } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { cn } from '@/lib/utils';
import { OVERALL_METHODS, DEFAULT_POINTS, buildOverallResults, methodProblem, parsePoints } from '@/lib/overallResults';

const SOURCE_TEXT = { tablet: 'Received', typed: 'Received', scoring: 'Still scoring', waiting: 'Nothing yet' };
const show2 = (n) => formatScore(Math.round(n * 100) / 100);

// Preview only: this page reads the judges' results and saves nothing.
const OverallTable = ({ lines, saved, liveKeys, method, points, dropRest }) => {
  const judges = lines.map((l) => ({ key: l.key, results: saved[l.key]?.results || null }));
  const problem = methodProblem(judges, method);
  const rows = buildOverallResults(judges, { method, points, dropRest });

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
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Place</th>
                <th className="px-3 py-2 text-left font-medium">Back #</th>
                {lines.map((l) => <th key={l.key} className="px-3 py-2 text-right font-medium">{l.title}</th>)}
                <th className="px-3 py-2 text-right font-medium">{method === 'points' ? 'Points' : 'Result'}</th>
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
                        : c.status === 'dq' ? <span className="font-medium text-destructive">DQ</span>
                          : c.value === null ? <span className="text-muted-foreground">—</span>
                            : (
                              <>
                                <span className={cn(c.dropped && 'text-muted-foreground line-through')}>{show2(c.value)}</span>
                                {method === 'points' && c.placing && <span className="ml-1 text-xs text-muted-foreground">({ordinal(c.placing)})</span>}
                              </>
                            )}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">
                    {r.total !== null ? show2(r.total) : <span className="text-xs font-normal text-muted-foreground">{r.note}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const OverallResultsPage = () => {
  const { showId } = useParams();
  const [searchParams] = useSearchParams();
  const itemId = searchParams.get('key') || '';
  const { isLoading, show, rows, canPost } = useShowScoringClasses(showId);

  const [saved, setSaved] = useState(null);
  const [liveKeys, setLiveKeys] = useState(() => new Set());
  const [error, setError] = useState('');
  const [method, setMethod] = useState('sum');
  const [dropRest, setDropRest] = useState('sum');
  const [pointsText, setPointsText] = useState(DEFAULT_POINTS.join(', '));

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
    (judgeLinesByClass(rows)[itemId] || []).forEach((l) => {
      const ck = classKeyOf(l.row);
      if (!byClass.has(ck)) byClass.set(ck, []);
      byClass.get(ck).push(l);
    });
    return [...byClass.entries()];
  }, [rows, itemId]);
  const scheduled = useMemo(() => getScheduledClasses(show?.project_data || {}).find((sc) => sc.itemId === itemId), [show, itemId]);

  if (isLoading || (!saved && !error)) {
    return <div className="flex h-screen items-center justify-center"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div>;
  }
  if (show && !canPost) return <NoResultsAccess />;

  const points = parsePoints(pointsText);
  const selectClass = 'mt-1 h-9 rounded-lg border bg-background px-2 text-sm text-foreground';

  return (
    <>
      <Helmet><title>Overall Results - Horse Show Manager</title></Helmet>
      <div className="min-h-screen bg-background">
        <Navigation />
        <main className="mx-auto max-w-7xl space-y-5 px-4 py-12 sm:px-6 lg:px-8">
          <PageHeader title="Overall Results" backTo={`/horse-show-manager/results-management/${showId}`} />
          {scheduled && (
            <h2 className="text-lg font-semibold">
              {scheduled.classNumber != null && <span className="mr-2 font-mono text-muted-foreground">#{scheduled.classNumber}</span>}
              {scheduled.className}
            </h2>
          )}
          <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
            Preview only. Nothing is saved, the public does not see this, and the judges&apos; scores are not changed.
          </p>

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col text-xs font-medium text-muted-foreground">
              Method
              <select className={selectClass} value={method} onChange={(e) => setMethod(e.target.value)}>
                {Object.entries(OVERALL_METHODS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {method === 'drop' && (
              <label className="flex flex-col text-xs font-medium text-muted-foreground">
                Remaining scores
                <select className={selectClass} value={dropRest} onChange={(e) => setDropRest(e.target.value)}>
                  <option value="sum">Add</option>
                  <option value="average">Average</option>
                </select>
              </label>
            )}
            {method === 'points' && (
              <label className="flex w-full max-w-sm flex-col text-xs font-medium text-muted-foreground">
                Points for 1st, 2nd, 3rd…
                <Input className="mt-1 h-9" value={pointsText} onChange={(e) => setPointsText(e.target.value)} />
              </label>
            )}
          </div>
          {method === 'points' && !points && <p className="text-sm text-destructive">Type numbers separated by commas, for example 10, 9, 8.</p>}

          {error && <p className="text-sm text-destructive">Could not load the judges&apos; results: {error}</p>}
          {!error && groups.length === 0 && <p className="text-sm text-muted-foreground">No judges were found for this class.</p>}
          {!error && groups.map(([ck, lines]) => (
            <section key={ck} className="space-y-2">
              {groups.length > 1 && <h3 className="text-sm font-semibold">{lines[0].group}</h3>}
              <OverallTable lines={lines} saved={saved} liveKeys={liveKeys} method={method} points={points || DEFAULT_POINTS} dropRest={dropRest} />
            </section>
          ))}
        </main>
      </div>
    </>
  );
};

export default OverallResultsPage;
