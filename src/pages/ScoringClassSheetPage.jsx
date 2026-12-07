import React, { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { maneuversForRow, isCustomPatternRow } from '@/lib/scoringPatternManeuvers';
import { customColumns } from '@/lib/customManeuvers';
import { formatSheetDate, formatScore, workOrderLabel, SAMPLE_MANEUVERS, DEFAULT_RULES } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { SHEET_TYPES } from '@/lib/scoringSheetTypes';
import { LIVE_SAMPLE_MANEUVERS } from '@/lib/scoringLive';
import { buildClassSheetRows, judgeTitle, summarizeClass } from '@/lib/classSheetRows';

const classKey = (r) => [r.associationId, r.disciplineName, r.divisionName, r.goNumber || 0].join('|');

// Same lookup the score sheet page uses: the show's discipline id first, then association + name.
const loadRules = async (sheet) => {
  const ids = [];
  if (sheet.disciplineId !== null && sheet.disciplineId !== undefined) ids.push(String(sheet.disciplineId));
  if (sheet.associationId && sheet.disciplineName) {
    const { data: assoc } = await supabase.from('associations').select('id').ilike('abbreviation', sheet.associationId).limit(1);
    if (assoc?.[0]) {
      const { data: discs } = await supabase.from('disciplines').select('id')
        .eq('association_id', assoc[0].id).ilike('name', sheet.disciplineName.trim());
      (discs || []).forEach((d) => { if (!ids.includes(String(d.id))) ids.push(String(d.id)); });
    }
  }
  if (ids.length === 0) return null;
  const { data } = await supabase.from('scoring_rules').select('*').in('discipline_id', ids);
  return ids.map((id) => (data || []).find((r) => String(r.discipline_id) === id)).find(Boolean) || null;
};

/**
 * The whole class on one printable sheet: every horse in placing order with its scores.
 * One sheet per judge, titled "Judge A – Name".
 */
const ScoringClassSheetPage = () => {
  const { showId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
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
  const judges = useMemo(() => (start ? rows.filter((r) => classKey(r) === classKey(start)) : []), [rows, start]);
  const judgeKeys = judges.map((j) => j.key).join('^');

  useEffect(() => {
    if (!start || judges.length === 0) return undefined;
    let cancelled = false;
    (async () => {
      const keys = judges.map((j) => j.key);
      const [rules, { data: res }, { data: ents }, { data: sets }, steps, customSets] = await Promise.all([
        loadRules(start),
        supabase.from('scoring_class_results').select('sheet_key, results, completed_at').eq('show_id', showId).in('sheet_key', keys),
        supabase.from('scoring_entries').select('*').eq('show_id', showId).in('sheet_key', keys),
        supabase.from('scoring_class_settings').select('sheet_key, maneuver_off').eq('show_id', String(showId)).in('sheet_key', keys),
        // Real pattern steps for this class (D4); null keeps the sample list.
        book?.project_data ? maneuversForRow(supabase, book.project_data, start) : Promise.resolve(null),
        // Read on its own, so other classes still load if the column is not there yet.
        supabase.from('scoring_class_settings').select('sheet_key, custom_maneuvers').eq('show_id', String(showId)).in('sheet_key', keys),
      ]);
      if (cancelled) return;
      setData({ rules, res: res || [], ents: ents || [], sets: sets || [], steps, custom: customSets.data || [] });
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId, start?.key, judgeKeys]);

  const sheetFor = (judge) => {
    const rules = data.rules || DEFAULT_RULES;
    const sheetType = SHEET_TYPES[data.rules?.sheet_type] ? data.rules.sheet_type : 'general';
    const finalOn = !!(rules.final_maneuver?.enabled && rules.final_maneuver?.label);
    const names = Array.isArray(rules.maneuver_names) ? rules.maneuver_names.filter(Boolean) : [];
    const classOff = data.sets.find((s) => s.sheet_key === judge.key)?.maneuver_off;
    const offList = Array.isArray(classOff) ? classOff : (Array.isArray(rules.maneuver_off) ? rules.maneuver_off : []);
    const off = new Set(offList.map((x) => String(x).toLowerCase()));
    const typed = names.filter((n) => !off.has(String(n).toLowerCase()));
    let maneuvers = [];
    const isCustom = sheetType === 'general' && !!book?.project_data && isCustomPatternRow(book.project_data, judge);
    if (sheetType === 'general') {
      const base = isCustom
        ? customColumns(data.custom.find((s) => s.sheet_key === judge.key)?.custom_maneuvers)
        : (data.steps || SAMPLE_MANEUVERS);
      maneuvers = finalOn ? [...base, rules.final_maneuver.label] : base;
    }
    else if (sheetType === 'scores') {
      const base = typed.length ? typed : LIVE_SAMPLE_MANEUVERS;
      maneuvers = finalOn ? [...base, rules.final_maneuver.label] : base;
    }
    const done = data.res.find((r) => r.sheet_key === judge.key);
    const ents = data.ents.filter((e) => e.sheet_key === judge.key);
    const lines = done ? buildClassSheetRows(done.results, ents, rules.starting_score, maneuvers.length) : [];
    // Notes-only classes have no scores, so the Penalty and Total columns would stay empty.
    const showTotals = lines.some((l) => l.scores || (l.total !== null && l.total !== undefined));
    return {
      maneuvers,
      // Custom columns carry their own numbers; the Final Maneuver is always a name.
      ownNumbers: isCustom,
      showTotals,
      done,
      lines,
    };
  };

  // Placing sort keeps horses without a placing (NT / DQ) at the bottom.
  const sortLines = (lines) => {
    const copy = [...lines];
    if (sortBy === 'order') return copy.sort((a, b) => (Number(a.workOrder) || 9999) - (Number(b.workOrder) || 9999));
    return copy.sort((a, b) => (a.placing ? Number(a.placing) : 9999) - (b.placing ? Number(b.placing) : 9999));
  };

  // One score table + maneuver descriptions. Shared by the judge sheets and the back number compare.
  const renderTable = (s, lines, withDescriptions = true) => (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="bg-muted/60 text-left print:bg-gray-100">
                              <th className="border px-2 py-1">Place</th>
                              <th className="border px-2 py-1">Back #</th>
                              {s.maneuvers.map((m, n) => <th key={`${m}-${n}`} className="border px-1 py-1 font-medium leading-tight">{s.ownNumbers ? m : `M${n + 1}`}</th>)}
                              {s.showTotals && <th className="border px-2 py-1">Penalty</th>}
                              {s.showTotals && <th className="border px-2 py-1">Total</th>}
                              <th className="border px-2 py-1">Notes</th>
                            </tr>
                          </thead>
                          <tbody>
                            {lines.map((l) => (
                              <tr key={`${l.workOrder}-${l.backNumber}`} className="align-top">
                                <td className="border px-2 py-1 font-bold">{l.placing ? ordinal(l.placing) : l.status === 'no_time' ? 'NT' : 'DQ'}</td>
                                <td className="border px-2 py-1 font-semibold">
                                  {l.backNumber}
                                  <span className="block whitespace-nowrap text-[10px] font-normal text-muted-foreground">{workOrderLabel(l.workOrder)}</span>
                                </td>
                                {s.maneuvers.map((m, n) => (
                                  <td key={`${m}-${n}`} className="border px-1 py-1 text-center">
                                    {/* Penalty on top, score below. The top line is kept when empty so all scores line up. */}
                                    <span className="block min-h-[1rem] text-red-700">{l.penaltyByManeuver?.[n] ? `-${formatScore(l.penaltyByManeuver[n])}` : ''}</span>
                                    <span className="block min-h-[1rem]">{l.scores && l.scores[n] !== null && l.scores[n] !== undefined ? formatScore(l.scores[n]) : ''}</span>
                                  </td>
                                ))}
                                {s.showTotals && <td className="border px-2 py-1 text-center">{l.penaltyTotal ? `-${formatScore(l.penaltyTotal)}` : ''}</td>}
                                {s.showTotals && (
                                  <td className="border px-2 py-1 font-bold">
                                    {l.status === 'dq' || l.total == null ? '—' : l.status === 'timed' ? `${Number(l.total).toFixed(3)}s` : formatScore(l.total)}
                                  </td>
                                )}
                                <td className="border px-2 py-1">
                                  {l.notes}
                                  {l.maneuverNotes.map((n) => <span key={n.maneuver} className="block">{n.maneuver}: {n.note}</span>)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {/* Full maneuver text lives here, so the table columns stay narrow and uniform. */}
                        {withDescriptions && !s.ownNumbers && s.maneuvers.length > 0 && (
                          <div className="mt-4 break-inside-avoid">
                            <h2 className="mb-1 text-sm font-semibold">Maneuver descriptions</h2>
                            <ul className="columns-1 gap-8 text-[11px] leading-snug sm:columns-2">
                              {s.maneuvers.map((m, n) => (
                                <li key={`${m}-${n}`} className="break-inside-avoid"><span className="font-semibold">M{n + 1}</span> – {m}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
  );

  // Raw score = final total plus the penalties that were taken off. Timed classes have no raw score.
  const rawOf = (l) => (l.status === 'ok' && l.total != null ? Number(l.total) + Number(l.penaltyTotal || 0) : null);
  const totalText = (l) => (l.status === 'dq' || l.total == null ? '—' : l.status === 'timed' ? `${Number(l.total).toFixed(3)}s` : formatScore(l.total));

  // Compare placings: 1st under every judge, then 2nd, and so on. Back #, raw score, penalty, total only.
  const renderPlacings = (sheets) => {
    const done = sheets.map((s) => s.done);
    const byPlace = sheets.map((s) => new Map(s.lines.filter((l) => l.placing).map((l) => [Number(l.placing), l])));
    const maxPlace = Math.max(0, ...byPlace.map((m) => Math.max(0, ...m.keys())));
    const unplaced = sheets.map((s) => s.lines.filter((l) => !l.placing));
    const extra = Math.max(0, ...unplaced.map((u) => u.length));
    const rows = [
      ...Array.from({ length: maxPlace }, (_, n) => ({ label: ordinal(n + 1), cells: byPlace.map((m) => m.get(n + 1) || null) })),
      ...Array.from({ length: extra }, (_, n) => ({ label: '—', cells: unplaced.map((u) => u[n] || null) })),
    ];
    return (
      <div className="mt-3 overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-muted/60 print:bg-gray-100">
              <th rowSpan={2} className="border px-2 py-1 text-left">Place</th>
              {judges.map((j, i) => <th key={j.key} colSpan={4} className="border px-2 py-1">{judgeTitle(i, j.judgeName)}{done[i] ? '' : ' (not completed)'}</th>)}
            </tr>
            <tr className="bg-muted/60 print:bg-gray-100">
              {judges.map((j) => ['Back #', 'Raw', 'Penalty', 'Total'].map((h) => <th key={`${j.key}-${h}`} className="border px-2 py-1 font-medium">{h}</th>))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, n) => (
              <tr key={n}>
                <td className="border px-2 py-1 font-bold">{r.label}</td>
                {r.cells.map((l, i) => (l ? (
                  <React.Fragment key={judges[i].key}>
                    <td className="border px-2 py-1 text-center font-semibold">{l.backNumber}</td>
                    <td className="border px-2 py-1 text-center">{rawOf(l) == null ? '' : formatScore(rawOf(l))}</td>
                    <td className="border px-2 py-1 text-center text-red-700">{l.penaltyTotal ? `-${formatScore(l.penaltyTotal)}` : ''}</td>
                    <td className="border px-2 py-1 text-center font-bold">{totalText(l)}</td>
                  </React.Fragment>
                ) : (
                  <td key={judges[i].key} colSpan={4} className="border px-2 py-1 text-center text-muted-foreground">—</td>
                )))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  // Compare back number: the full score sheet line for one horse under every judge.
  const renderBackCompare = (sheets, backList) => {
    const chosen = backList.includes(compareBack) ? compareBack : backList[0];
    return (
      <div className="mt-3">
        <label className="mb-3 flex items-center gap-2 text-sm print:hidden">
          <span className="text-muted-foreground">Back #</span>
          <select value={chosen || ''} onChange={(e) => setCompareBack(e.target.value)} className="rounded-md border bg-background px-2 py-1">
            {backList.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        {backList.length === 0 && <p className="text-sm text-muted-foreground">No horses have been scored yet.</p>}
        {chosen && <h2 className="mb-2 hidden text-lg font-semibold print:block">Back # {chosen}</h2>}
        {chosen && judges.map((j, i) => {
          const s = sheets[i];
          const line = s.lines.find((l) => String(l.backNumber).toLowerCase() === String(chosen).toLowerCase());
          return (
            <div key={j.key} className="mb-4 rounded-lg border p-3 print:break-inside-avoid print:rounded-none print:border-0 print:p-0">
              <h3 className="text-base font-semibold">
                {judgeTitle(i, j.judgeName)}
                {line && <span className="ml-2 text-sm font-normal text-muted-foreground">{line.placing ? ordinal(line.placing) : 'No placing'} · Total {totalText(line)}</span>}
              </h3>
              {!s.done ? <p className="mt-2 text-sm text-muted-foreground">This judge has not completed the class yet.</p>
                : !line ? <p className="mt-2 text-sm text-muted-foreground">Back # {chosen} was not scored by this judge.</p>
                  : renderTable(s, [line], false)}
            </div>
          );
        })}
        {chosen && (() => {
          const ref = sheets.find((x) => x.done && !x.ownNumbers && x.maneuvers.length > 0);
          return ref ? (
            <div className="mt-2 break-inside-avoid">
              <h2 className="mb-1 text-sm font-semibold">Maneuver descriptions</h2>
              <ul className="columns-1 gap-8 text-[11px] leading-snug sm:columns-2">
                {ref.maneuvers.map((m, n) => <li key={`${m}-${n}`} className="break-inside-avoid"><span className="font-semibold">M{n + 1}</span> – {m}</li>)}
              </ul>
            </div>
          ) : null;
        })()}
      </div>
    );
  };

  // Class summary shown at the bottom of every view: one row per judge.
  const renderSummary = (sheets) => {
    const num = (v) => (v == null ? '—' : formatScore(Math.round(v * 100) / 100));
    return (
      <div className="mt-5 break-inside-avoid">
        <h2 className="mb-1 text-sm font-semibold">Class summary</h2>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="bg-muted/60 text-left print:bg-gray-100">
              {['Judge', 'Entries', 'Scored', 'High', 'Low', 'Average', 'Avg penalty'].map((h) => <th key={h} className="border px-2 py-1 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {sheets.map(({ j, i, s }) => {
              const sum = summarizeClass(s.lines);
              const timed = s.lines.some((l) => l.status === 'timed');
              return (
                <tr key={j.key}>
                  <td className="border px-2 py-1 font-semibold">{judgeTitle(i, j.judgeName)}</td>
                  <td className="border px-2 py-1">{s.done ? sum.entries : '—'}</td>
                  <td className="border px-2 py-1">{s.done ? sum.scored : '—'}</td>
                  <td className="border px-2 py-1">{s.done && !timed ? num(sum.high) : '—'}</td>
                  <td className="border px-2 py-1">{s.done && !timed ? num(sum.low) : '—'}</td>
                  <td className="border px-2 py-1">{s.done && !timed ? num(sum.average) : '—'}</td>
                  <td className="border px-2 py-1">{s.done && !timed && sum.avgPenalty ? `-${num(sum.avgPenalty)}` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  const back = () => navigate(`/horse-show-manager/scoring-portal/${showId}`);
  const print = (all) => { setPrintAll(all); setTimeout(() => window.print(), 50); };

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Class score sheet</title></Helmet>
      {/* Wide score tables print better sideways. Only applies while this page is open. */}
      <style>{'@media print { @page { size: landscape; margin: 8mm; } }'}</style>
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
                    {judgeTitle(i, j.judgeName)}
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

              {view !== 'sheets' && (() => {
                const sheets = judges.map(sheetFor);
                const backs = [...new Set(sheets.flatMap((s) => s.lines.map((l) => String(l.backNumber))))]
                  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
                return (
                  <section className="mb-6 rounded-lg border p-4 print:rounded-none print:border-0 print:p-2">
                    <h1 className="text-xl font-semibold">{view === 'placings' ? 'Compare placings' : 'Compare back number'}</h1>
                    <p className="text-sm">
                      {show?.project_name} · {start.associationId} {start.disciplineName} · {start.divisionName}{start.goNumber ? ` (Go ${start.goNumber})` : ''} · {formatSheetDate(start.date)}
                    </p>
                    {view === 'placings' ? renderPlacings(sheets) : renderBackCompare(sheets, backs)}
                    {renderSummary(judges.map((j, i) => ({ j, i, s: sheets[i] })))}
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
                    <h1 className="text-xl font-semibold">{judgeTitle(i, j.judgeName)}</h1>
                    <p className="text-sm">
                      {show?.project_name} · {j.associationId} {j.disciplineName} · {j.divisionName}{j.goNumber ? ` (Go ${j.goNumber})` : ''} · {formatSheetDate(j.date)}
                    </p>
                    {!s.done ? (
                      <p className="mt-4 text-sm text-muted-foreground">This judge has not completed the class yet.</p>
                    ) : s.lines.length === 0 ? (
                      <p className="mt-4 text-sm text-muted-foreground">No horses were scored.</p>
                    ) : (
                      <>
                        {renderTable(s, sortLines(s.lines))}
                        {renderSummary([{ j, i, s }])}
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
