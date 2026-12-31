import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useParams, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import Navigation from '@/components/Navigation';
import { PageHeader } from '@/components/shared/PageHeader';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { judgeLinesByClass, classKeyOf, lineSource } from '@/lib/resultsJudges';
import { getScheduledClasses } from '@/lib/resultsUtils';
import { formatScore } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { cn } from '@/lib/utils';
import {
  RESULT_TYPES, JUDGE_USE, CALCULATIONS, DEFAULT_POINTS, DEFAULT_SETTINGS,
  buildOverallResults, settingsProblem, includedJudges, defaultOrder,
} from '@/lib/overallResults';

const SOURCE_TEXT = { tablet: 'Received', typed: 'Received', scoring: 'Still scoring', waiting: 'Nothing yet' };
const show2 = (n) => formatScore(Math.round(n * 100) / 100);

// Preview only: this page reads the judges' results and saves nothing.
const OverallTable = ({ lines, saved, liveKeys, settings }) => {
  const judges = lines.map((l) => ({ key: l.key, name: l.title, results: saved[l.key]?.results || null }));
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

const selectClass = 'h-9 w-full rounded-lg border bg-background px-2 text-sm text-foreground';

const Section = ({ title, children }) => (
  <div className="space-y-2 border-t pt-4 first:border-t-0 first:pt-0">
    <h3 className="text-sm font-semibold">{title}</h3>
    {children}
  </div>
);

const Choices = ({ name, value, options, onChange }) => (
  <RadioGroup value={value} onValueChange={onChange} className="flex flex-wrap gap-6">
    {Object.entries(options).map(([key, label]) => (
      <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
        <RadioGroupItem value={key} id={`${name}-${key}`} />
        {label}
      </label>
    ))}
  </RadioGroup>
);

// The five questions, in the order Robert asked for them.
const SettingsCard = ({ settings, judgeNames, onChange }) => {
  const { type, judgeUse, calc, points } = settings;
  const chosen = includedJudges(judgeNames.length, settings);
  const usesPoints = calc === 'pointsSum' || calc === 'pointsAvg';
  const setCalc = (next) => onChange({ calc: next, order: defaultOrder(next) });
  const setType = (next) => {
    const first = Object.keys(CALCULATIONS[next])[0];
    onChange({ type: next, calc: first, order: defaultOrder(first) });
  };
  const setPoint = (i, value) => onChange({ points: points.map((p, j) => (j === i ? value : p)) });
  const toggleJudge = (i, on) => onChange({ chosen: chosen.flatMap((c, j) => ((j === i ? on : c) ? [j] : [])) });
  const tieSelect = (field, label) => (
    <label className="block space-y-1 text-xs text-muted-foreground">
      {label}
      <select
        className={selectClass}
        value={settings[field] ?? ''}
        onChange={(e) => onChange({ [field]: e.target.value === '' ? null : Number(e.target.value) })}
      >
        <option value="">None</option>
        {judgeNames.map((n, i) => <option key={n + i} value={i}>{n}</option>)}
      </select>
    </label>
  );

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <Section title="1. Results type">
          <Choices name="type" value={type} options={RESULT_TYPES} onChange={setType} />
        </Section>

        <Section title="2. Judges">
          <select className={selectClass} aria-label="Judges" value={judgeUse} onChange={(e) => onChange({ judgeUse: e.target.value })}>
            {Object.entries(JUDGE_USE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {(judgeUse === 'designated' || judgeUse === 'custom') && judgeNames.map((n, i) => (
            <label key={n + i} className="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked={chosen[i]} onCheckedChange={(on) => toggleJudge(i, on === true)} />
              {n}
            </label>
          ))}
          {judgeUse === 'custom' && (
            <div className="grid grid-cols-2 gap-3">
              {[['dropHigh', 'Drop highest'], ['dropLow', 'Drop lowest']].map(([field, label]) => (
                <label key={field} className="space-y-1 text-xs text-muted-foreground">
                  {label}
                  <Input type="number" min="0" className="h-9" value={settings[field]} onChange={(e) => onChange({ [field]: e.target.value })} />
                </label>
              ))}
            </div>
          )}
        </Section>

        <Section title="3. Calculation">
          <select className={selectClass} aria-label="Calculation" value={calc} onChange={(e) => setCalc(e.target.value)}>
            {Object.entries(CALCULATIONS[type]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          {usesPoints && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Points for each place</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ points: DEFAULT_POINTS, unplaced: 0 })}>Reset</Button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {points.map((p, i) => (
                  <label key={i} className="space-y-1 text-xs text-muted-foreground">
                    {ordinal(i + 1)}
                    <Input type="number" step="any" className="h-9 px-2" value={p} onChange={(e) => setPoint(i, e.target.value)} />
                  </label>
                ))}
                <label className="space-y-1 text-xs text-muted-foreground">
                  Unplaced
                  <Input type="number" step="any" className="h-9 px-2" value={settings.unplaced} onChange={(e) => onChange({ unplaced: e.target.value })} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={() => onChange({ points: [...points, 0] })}>Add place</Button>
                <Button type="button" variant="outline" size="sm" disabled={points.length < 2} onClick={() => onChange({ points: points.slice(0, -1) })}>Remove place</Button>
              </div>
            </div>
          )}
        </Section>

        <Section title="4. Who wins">
          <Choices name="order" value={settings.order} options={{ high: 'Highest wins', low: 'Lowest wins' }} onChange={(order) => onChange({ order })} />
        </Section>

        <Section title="5. Tie-breaking judge">
          {tieSelect('tieJudge', 'First')}
          {tieSelect('tieJudge2', 'Second (if the first cannot decide)')}
          <p className="text-xs text-muted-foreground">Uses that judge&apos;s own placing, even when their result is not counted.</p>
        </Section>
      </CardContent>
    </Card>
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
  // Number boxes are kept as typed; the numbers are read from them below.
  const [form, setForm] = useState(DEFAULT_SETTINGS);
  const change = useCallback((patch) => setForm((f) => ({ ...f, ...patch })), []);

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

  // An empty or half-typed box counts as 0.
  const num = (v) => Number(v) || 0;
  const settings = { ...form, points: form.points.map(num), unplaced: num(form.unplaced) };
  // Judges are chosen by position (A, B, C), so take the names from the class with the most judges.
  const judgeNames = groups.reduce((most, [, lines]) => (lines.length > most.length ? lines.map((l) => l.title) : most), []);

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

          {error && <p className="text-sm text-destructive">Could not load the judges&apos; results: {error}</p>}
          {!error && groups.length === 0 && <p className="text-sm text-muted-foreground">No judges were found for this class.</p>}

          {!error && groups.length > 0 && (
            <div className="grid items-start gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
              <SettingsCard settings={form} judgeNames={judgeNames} onChange={change} />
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
