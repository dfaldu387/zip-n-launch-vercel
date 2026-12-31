import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import { formatSheetDate } from '@/lib/scoringSheetInfo';
import { judgeTitle, sortLines } from '@/lib/classSheetRows';
import { loadClassData } from '@/lib/classSheetData';
import { buildLiveSheets } from '@/lib/liveClassSheets';
import { findDifferences, DEFAULT_LIMITS } from '@/lib/liveDifferences';
import { withSeats, countedOnly } from '@/lib/scoringSilence';
import { classIdOf, withSubLabel } from '@/lib/scoringSubTypes';
import { ScoreTable, PlacingsTable, BackCompare, ClassSummary, BackSearchBar, sheetsForBack, linesForBack } from '@/components/scoring/ClassSheetTables';

import LiveNow from '@/components/scoring/LiveNow';

const classKey = classIdOf;
const REFRESH_MS = 3000;

/**
 * Real-time judging (admin only, view only): every judge of one class side by side while they
 * score. Nothing here goes to the public Results page or the printed score sheet.
 */
const ScoringLivePage = () => {
  const { showId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { isLoading, show, book, rows, canPost } = useShowScoringClasses(showId);
  const [data, setData] = useState(null);
  const [view, setView] = useState('live');
  const [selected, setSelected] = useState(params.get('key'));
  const [compareBack, setCompareBack] = useState('');
  const [sortBy, setSortBy] = useState('placing');
  const [updatedAt, setUpdatedAt] = useState(null);
  // Flag big differences between judges. The limits are kept in this browser, per show.
  const limitsKey = `liveDiffLimits:${showId}`;
  const [limits, setLimits] = useState(() => {
    try { return { ...DEFAULT_LIMITS, ...(JSON.parse(localStorage.getItem(limitsKey)) || {}) }; } catch { return DEFAULT_LIMITS; }
  });
  const [flagOn, setFlagOn] = useState(() => localStorage.getItem(`${limitsKey}:off`) !== '1');
  const [limitsOpen, setLimitsOpen] = useState(false);
  const setLimit = (k, v) => {
    const n = Math.max(0, Number(v) || 0);
    const next = { ...limits, [k]: n };
    setLimits(next);
    localStorage.setItem(limitsKey, JSON.stringify(next));
  };
  const toggleFlag = (on) => { setFlagOn(on); localStorage.setItem(`${limitsKey}:off`, on ? '0' : '1'); };

  const start = useMemo(() => rows.find((r) => r.key === params.get('key')) || null, [rows, params]);
  const judges = useMemo(() => (start ? withSeats(rows.filter((r) => classKey(r) === classKey(start))) : []), [rows, start]);
  const judgeKeys = judges.map((j) => j.key).join('^');
  const dataRef = useRef(null);

  // Load the class once, then look at the horses again every few seconds so scores appear by themselves.
  useEffect(() => {
    if (!start || judges.length === 0) return undefined;
    let cancelled = false;
    const keys = judges.map((j) => j.key);
    (async () => {
      try {
        const loaded = await loadClassData(showId, judges, book);
        if (cancelled) return;
        const st = await supabase.from('scoring_class_settings').select('sheet_key, tiebreak, manual_order').eq('show_id', String(showId)).in('sheet_key', keys);
        const withTies = { ...loaded, settings: st.data || [] };
        dataRef.current = withTies;
        setData(withTies);
        setUpdatedAt(new Date());
      } catch (e) {
        console.error('Could not load real-time judging:', e);
        if (!cancelled) setData({ rules: null, res: [], ents: [], sets: [], steps: null, custom: [] });
      }
    })();
    const tick = async () => {
      if (document.hidden || !dataRef.current) return;
      const { data: ents, error } = await supabase.from('scoring_entries').select('*').eq('show_id', String(showId)).in('sheet_key', keys);
      if (cancelled || error || !ents) return;
      const st = await supabase.from('scoring_class_settings').select('sheet_key, tiebreak, manual_order').eq('show_id', String(showId)).in('sheet_key', keys);
      const settings = st.data || dataRef.current.settings;
      // The number of maneuvers can change until the first back number is added.
      const cm = await supabase.from('scoring_class_settings').select('sheet_key, custom_maneuvers, updated_at').eq('show_id', String(showId)).in('sheet_key', keys);
      const custom = cm.data || dataRef.current.custom;
      if (cancelled) return;
      const same = JSON.stringify(ents) === JSON.stringify(dataRef.current.ents) && JSON.stringify(settings) === JSON.stringify(dataRef.current.settings)
        && JSON.stringify(custom) === JSON.stringify(dataRef.current.custom);
      if (!same) { dataRef.current = { ...dataRef.current, ents, settings, custom }; setData(dataRef.current); }
      setUpdatedAt(new Date());
    };
    const id = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => { cancelled = true; clearInterval(id); document.removeEventListener('visibilitychange', tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId, start?.key, judgeKeys]);

  const live = useMemo(() => (data ? buildLiveSheets(data, book, judges) : null), [data, book, judges]);
  const sheets = live?.sheets || [];
  // Comparisons between judges leave out a silenced judge.
  const counted = countedOnly(judges, sheets);
  const diffs = useMemo(() => (flagOn && live ? findDifferences(countedOnly(judges, live.sheets).sheets, limits) : new Map()), [live, judges, limits, flagOn]);
  const flagFor = flagOn ? (l) => diffs.get(String(l.backNumber).toLowerCase()) || null : null;
  const back = () => navigate(`/horse-show-manager/scoring-portal/${showId}`);

  if (!isLoading && show && !canPost) return <NoResultsAccess />;

  const totalHorses = sheets.reduce((n, s) => n + s.lines.length, 0);
  const following = !compareBack.trim() && live?.latestBack ? live.latestBack : '';

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Real-time judging</title></Helmet>
      <div className="h-[100dvh] overflow-y-auto bg-background">
        <Navigation />
        <div className="mx-auto max-w-7xl px-4 py-4">
          <Button variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground" onClick={back}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Scoring Portal
          </Button>

          {isLoading || (start && !data) ? (
            <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : !start ? (
            <p className="py-10 text-center text-muted-foreground">This class was not found. Go back and pick it from the list.</p>
          ) : (
            <>
              <div className="sticky top-0 z-30 -mx-1 mb-3 flex flex-wrap items-center gap-2 rounded-xl border bg-muted px-3 py-2 shadow-sm">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-900">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-600" /> Live
                </span>
                <span className="text-sm font-semibold">
                  {start.associationId} {withSubLabel(start.disciplineName, start)} · {start.divisionName}{start.goNumber ? ` (Go ${start.goNumber})` : ''}
                </span>
                <span className="text-xs text-muted-foreground">{formatSheetDate(start.date)}</span>
                <span className="ml-2 flex items-center gap-1 text-sm">
                  {[['live', 'Live judging'], ['placings', 'Compare placings'], ['backs', 'Compare back #'], ['sheets', 'Judge sheets']].map(([v, label]) => (
                    <button key={v} type="button" onClick={() => setView(v)}
                      className={`rounded-md border px-2.5 py-1 ${view === v ? 'border-primary bg-primary/10 font-medium' : 'bg-background hover:bg-muted'}`}>{label}</button>
                  ))}
                </span>
                {flagOn && (
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${diffs.size ? 'bg-orange-100 text-orange-900' : 'bg-emerald-100 text-emerald-900'}`}>
                    {diffs.size ? `⚠ ${diffs.size} horse${diffs.size === 1 ? '' : 's'} with big differences` : 'No big differences'}
                  </span>
                )}
                <button type="button" className="text-xs text-primary underline" onClick={() => setLimitsOpen((o) => !o)}>Flag settings</button>
                <span className="ml-auto text-xs text-muted-foreground">
                  Updates by itself{updatedAt ? ` · ${updatedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` : ''}
                </span>
              </div>

              {limitsOpen && (
                <div className="mb-3 flex flex-wrap items-end gap-4 rounded-lg border bg-background p-3 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4" checked={flagOn} onChange={(e) => toggleFlag(e.target.checked)} />
                    <span className="font-medium">Flag big differences between judges</span>
                  </label>
                  {[['total', 'Total score gap'], ['maneuver', 'Maneuver score gap'], ['penalty', 'Penalty gap']].map(([k, label]) => (
                    <label key={k} className="flex flex-col text-xs text-muted-foreground">
                      {label} (flag at or above)
                      <input type="number" min="0" step="0.5" value={limits[k]} disabled={!flagOn}
                        onChange={(e) => setLimit(k, e.target.value)}
                        className="mt-1 h-9 w-28 rounded-md border bg-background px-2 text-sm text-foreground disabled:opacity-50" />
                    </label>
                  ))}
                  <button type="button" className="text-xs text-primary underline" onClick={() => { setLimits(DEFAULT_LIMITS); localStorage.setItem(limitsKey, JSON.stringify(DEFAULT_LIMITS)); }}>Reset to 5 / 2 / 2</button>
                  <p className="basis-full text-xs text-muted-foreground">Only you see this. It never appears on results or printed sheets. Saved in this browser for this show.</p>
                </div>
              )}

              {totalHorses === 0 && (
                <p className="mb-3 rounded-lg border bg-amber-50 px-3 py-2 text-sm text-amber-900">Waiting for judges. Scores will appear here as soon as a judge enters one.</p>
              )}

              {view !== 'live' && <BackSearchBar value={compareBack} onChange={setCompareBack} sheets={sheets} />}

              {view === 'live' && (
                <section className="rounded-lg border p-4">
                  <h1 className="text-lg font-semibold">Live judging</h1>
                  <p className="text-xs text-muted-foreground">The horse each judge is scoring now. It moves to the next horse when the judge enters its first score.</p>
                  <LiveNow judges={judges} sheets={sheets} entries={data.ents} flagFor={flagFor} />
                </section>
              )}

              {view === 'placings' && (
                <section className="mt-3 rounded-lg border p-4">
                  <h1 className="text-lg font-semibold">Compare placings (live)</h1>
                  <PlacingsTable judges={counted.judges} sheets={sheetsForBack(counted.sheets, compareBack)} filtered={!!compareBack.trim()} flagFor={flagFor} />
                  <ClassSummary judges={counted.judges} sheets={counted.sheets} showTime />
                </section>
              )}

              {view === 'backs' && (
                <section className="mt-3 rounded-lg border p-4">
                  <h1 className="text-lg font-semibold">Compare back # (live)</h1>
                  {following && <p className="text-xs text-muted-foreground">Following the horse scored most recently (#{following}). Type a back number above to look at another one.</p>}
                  <BackCompare judges={counted.judges} sheets={counted.sheets} value={compareBack || following} onChange={setCompareBack} hideNotes flagFor={flagFor} showTime />
                </section>
              )}

              {view === 'sheets' && (
                <section className="mt-3 rounded-lg border p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    {judges.map((j, i) => (
                      <button key={j.key} type="button" onClick={() => setSelected(j.key)}
                        className={`rounded-full border px-3 py-1 text-sm ${(selected || judges[0].key) === j.key ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}>
                        {judgeTitle(i, j.judgeName)}{j.isSilenced ? ' · Not counted' : ''}
                      </button>
                    ))}
                    {judges.length > 1 && (
                      <button type="button" onClick={() => setSelected('all')}
                        className={`rounded-full border px-3 py-1 text-sm ${selected === 'all' ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}>
                        All judges
                      </button>
                    )}
                    <span className="ml-2 flex items-center gap-1 text-sm">
                      <span className="text-muted-foreground">Sort:</span>
                      {[['placing', 'Placing'], ['order', 'Work order']].map(([v, label]) => (
                        <button key={v} type="button" onClick={() => setSortBy(v)}
                          className={`rounded-md border px-2.5 py-1 ${sortBy === v ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}>{label}</button>
                      ))}
                    </span>
                  </div>
                  {judges.map((j, i) => {
                    const all = selected === 'all';
                    if (!all && (selected || judges[0].key) !== j.key) return null;
                    const s = sheets[i];
                    return (
                      <div key={j.key} className={all ? 'mt-4 first:mt-0' : ''}>
                        {all && <h2 className="text-base font-semibold">{judgeTitle(i, j.judgeName)}{j.isSilenced ? ' · Not counted' : ''}</h2>}
                        {s?.lines?.length
                          ? <ScoreTable sheet={s} lines={sortLines(linesForBack(s.lines, compareBack), sortBy)} withDescriptions={!all} hideNotes flagFor={flagFor} showTime />
                          : <p className="text-sm text-muted-foreground">{judgeTitle(i, j.judgeName)} has not scored a horse yet.</p>}
                      </div>
                    );
                  })}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
};

export default ScoringLivePage;
