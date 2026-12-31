import React, { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, FileSpreadsheet, Loader2, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import { useToast } from '@/components/ui/use-toast';
import { exportClassSheetToExcel } from '@/lib/classSheetExport';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { formatSheetDate } from '@/lib/scoringSheetInfo';
import { judgeTitle, sortLines } from '@/lib/classSheetRows';
import { loadClassData, sheetForJudge } from '@/lib/classSheetData';
import { classIdOf, withSubLabel } from '@/lib/scoringSubTypes';
import { withSeats, countedOnly } from '@/lib/scoringSilence';
import { ScoreTable, PlacingsTable, BackCompare, ClassSummary, BackSearchBar, sheetsForBack, linesForBack } from '@/components/scoring/ClassSheetTables';

const classKey = classIdOf;

/**
 * The whole class on one printable sheet: every horse in placing order with its scores.
 * One sheet per judge, titled "Judge A – Name".
 */
const ScoringClassSheetPage = () => {
  const { showId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { isLoading, show, book, rows } = useShowScoringClasses(showId);
  const [data, setData] = useState(null);
  const [selected, setSelected] = useState(params.get('key'));
  const [printAll, setPrintAll] = useState(false);
  // 'placing' = 1st, 2nd, 3rd... ; 'order' = the order the horses went (work order).
  const [sortBy, setSortBy] = useState('placing');
  // 'sheets' = one judge at a time, 'placings' = judges side by side by place, 'backs' = one horse under every judge.
  const [view, setView] = useState('sheets');
  const [compareBack, setCompareBack] = useState('');

  const start = useMemo(() => rows.find((r) => r.key === params.get('key')) || null, [rows, params]);
  const judges = useMemo(() => (start ? withSeats(rows.filter((r) => classKey(r) === classKey(start))) : []), [rows, start]);
  const judgeKeys = judges.map((j) => j.key).join('^');

  useEffect(() => {
    if (!start || judges.length === 0) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const loaded = await loadClassData(showId, judges, book);
        if (!cancelled) setData(loaded);
      } catch (e) {
        console.error('Could not load the class sheet:', e);
        if (!cancelled) setData({ rules: null, res: [], ents: [], sets: [], steps: null, custom: [] });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId, start?.key, judgeKeys]);

  const sheetFor = (judge) => sheetForJudge(data, book, judge);

  const back = () => navigate(`/horse-show-manager/scoring-portal/${showId}`);
  const exportExcel = () => {
    const ok = exportClassSheetToExcel({
      showName: show?.project_name, info: start, sheets: judges.map(sheetFor),
      judges: judges.map((j) => (j.isSilenced ? { ...j, judgeName: `${j.judgeName} (not counted)` } : j)), sortBy, dateText: formatSheetDate(start.date),
    });
    if (!ok) toast({ title: 'Nothing to export yet', description: 'No judge has finished this class.', variant: 'destructive' });
  };
  const print = (all) => { setPrintAll(all); setTimeout(() => window.print(), 50); };

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Class score sheet</title></Helmet>
      {/* Wide score tables print better sideways. Only applies while this page is open. */}
      {/* The app wrapper is one screen tall (min-h-screen); with the page margins that is a little more than one
          printed page and added a blank second page. Floating buttons (help) must not print either. */}
      <style>{'@media print { @page { size: landscape; margin: 8mm; } html, body { height: auto !important; min-height: 0 !important; } .min-h-screen { min-height: 0 !important; } .fixed { display: none !important; } }'}</style>
      <div className="h-[100dvh] overflow-y-auto bg-background print:h-auto print:overflow-visible">
        <div className="print:hidden"><Navigation /></div>
        <div className="mx-auto max-w-7xl px-4 py-4 print:max-w-none print:p-0">
          <div className="print:hidden">
            <Button variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground" onClick={back}>
              <ArrowLeft className="mr-1.5 h-4 w-4" /> Scoring Portal
            </Button>
          </div>

          {isLoading || (start && !data) ? (
            <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : !start ? (
            <p className="py-10 text-center text-muted-foreground">This class was not found. Go back and pick it from the list.</p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2 print:hidden">
                {judges.length > 1 && (
                  <span className="mr-2 flex items-center gap-1 text-sm">
                    <span className="text-muted-foreground">View:</span>
                    {[['sheets', 'Judge sheets'], ['placings', 'Compare placings'], ['backs', 'Compare back #']].map(([v, label]) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setView(v)}
                        className={`rounded-md border px-2.5 py-1 ${view === v ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                )}
                {view === 'sheets' && judges.map((j, i) => (
                  <button
                    key={j.key}
                    type="button"
                    onClick={() => setSelected(j.key)}
                    className={`rounded-full border px-3 py-1 text-sm ${selected === j.key ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}
                  >
                    {judgeTitle(i, j.judgeName)}{j.isSilenced ? ' · Not counted' : ''}
                  </button>
                ))}
                {view === 'sheets' && <span className="ml-2 flex items-center gap-1 text-sm">
                  <span className="text-muted-foreground">Sort:</span>
                  {[['placing', 'Placing'], ['order', 'Work order']].map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setSortBy(v)}
                      className={`rounded-md border px-2.5 py-1 ${sortBy === v ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}
                    >
                      {label}
                    </button>
                  ))}
                </span>}
                <span className="ml-auto flex gap-2">
                  <Button size="sm" variant="outline" onClick={exportExcel}><FileSpreadsheet className="mr-1.5 h-4 w-4" /> Export to Excel</Button>
                  <Button size="sm" variant="outline" onClick={() => navigate(`/horse-show-manager/scoring-portal/${showId}/live?key=${encodeURIComponent(start.key)}`)}>Real-time judging</Button>
                  {view === 'sheets' ? (
                    <>
                      <Button size="sm" onClick={() => print(false)}><Printer className="mr-1.5 h-4 w-4" /> Print this judge</Button>
                      {judges.length > 1 && <Button size="sm" variant="outline" onClick={() => print(true)}>Print all judges</Button>}
                    </>
                  ) : (
                    <Button size="sm" onClick={() => print(false)}><Printer className="mr-1.5 h-4 w-4" /> Print this view</Button>
                  )}
                </span>
              </div>

              {view === 'sheets' && <div className="mb-3"><BackSearchBar value={compareBack} onChange={setCompareBack} sheets={judges.map(sheetFor)} /></div>}
              {view !== 'sheets' && (() => {
                const { judges: counted, sheets } = countedOnly(judges, judges.map(sheetFor));
                return (
                  <section className="mb-6 rounded-lg border p-4 print:rounded-none print:border-0 print:p-2">
                    <h1 className="text-xl font-semibold">{view === 'placings' ? 'Compare placings' : 'Compare back number'}</h1>
                    <p className="text-sm">
                      {show?.project_name} · {start.associationId} {withSubLabel(start.disciplineName, start)} · {start.divisionName}{start.goNumber ? ` (Go ${start.goNumber})` : ''} · {formatSheetDate(start.date)}
                    </p>
                    <BackSearchBar value={compareBack} onChange={setCompareBack} sheets={sheets} />
                    {view === 'placings'
                      ? <PlacingsTable judges={counted} sheets={sheetsForBack(sheets, compareBack)} filtered={!!compareBack.trim()} />
                      : <BackCompare judges={counted} sheets={sheets} value={compareBack} onChange={setCompareBack} showTime />}
                    <ClassSummary judges={counted} sheets={sheets} showTime />
                  </section>
                );
              })()}

              {view === 'sheets' && judges.map((j, i) => {
                const isSel = selected === j.key;
                const s = sheetFor(j);
                // On screen only the chosen judge shows. When printing, "Print all" also prints the others.
                const visibility = isSel ? '' : (printAll ? 'hidden print:block' : 'hidden');
                return (
                  <section key={j.key} className={`mb-6 rounded-lg border p-4 print:mb-0 ${printAll && i < judges.length - 1 ? 'print:break-after-page' : ''} print:rounded-none print:border-0 print:p-2 ${visibility}`}>
                    <h1 className="text-xl font-semibold">{judgeTitle(i, j.judgeName)}{j.isSilenced ? ' · Not counted' : ''}</h1>
                    <p className="text-sm">
                      {show?.project_name} · {j.associationId} {withSubLabel(j.disciplineName, j)} · {j.divisionName}{j.goNumber ? ` (Go ${j.goNumber})` : ''} · {formatSheetDate(j.date)}
                    </p>
                    {!s.done ? (
                      <p className="mt-4 text-sm text-muted-foreground">This judge has not completed the class yet.</p>
                    ) : s.lines.length === 0 ? (
                      <p className="mt-4 text-sm text-muted-foreground">No horses were scored.</p>
                    ) : (
                      <>
                        <ScoreTable sheet={s} lines={sortLines(linesForBack(s.lines, compareBack), sortBy)} showTime />
                        <ClassSummary judges={[j]} sheets={[s]} first={i} showTime />
                      </>
                    )}
                  </section>
                );
              })}
            </>
          )}
        </div>
      </div>
    </>
  );
};

export default ScoringClassSheetPage;
