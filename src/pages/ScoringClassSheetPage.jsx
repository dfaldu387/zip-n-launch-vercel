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
import { buildClassSheetRows, judgeTitle } from '@/lib/classSheetRows';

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

  const back = () => navigate(`/horse-show-manager/scoring-portal/${showId}`);
  const print = (all) => { setPrintAll(all); setTimeout(() => window.print(), 50); };

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Class score sheet</title></Helmet>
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
                {judges.map((j, i) => (
                  <button
                    key={j.key}
                    type="button"
                    onClick={() => setSelected(j.key)}
                    className={`rounded-full border px-3 py-1 text-sm ${selected === j.key ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}
                  >
                    {judgeTitle(i, j.judgeName)}
                  </button>
                ))}
                <span className="ml-auto flex gap-2">
                  <Button size="sm" onClick={() => print(false)}><Printer className="mr-1.5 h-4 w-4" /> Print this judge</Button>
                  {judges.length > 1 && <Button size="sm" variant="outline" onClick={() => print(true)}>Print all judges</Button>}
                </span>
              </div>

              {judges.map((j, i) => {
                const isSel = selected === j.key;
                const s = sheetFor(j);
                // On screen only the chosen judge shows. When printing, "Print all" also prints the others.
                const visibility = isSel ? '' : (printAll ? 'hidden print:block' : 'hidden');
                return (
                  <section key={j.key} className={`mb-6 rounded-lg border p-4 print:mb-0 ${i < judges.length - 1 ? 'print:break-after-page' : ''} print:rounded-none print:border-0 print:p-2 ${visibility}`}>
                    <h1 className="text-xl font-semibold">{judgeTitle(i, j.judgeName)}</h1>
                    <p className="text-sm">
                      {show?.project_name} · {j.associationId} {j.disciplineName} · {j.divisionName}{j.goNumber ? ` (Go ${j.goNumber})` : ''} · {formatSheetDate(j.date)}
                    </p>
                    {!s.done ? (
                      <p className="mt-4 text-sm text-muted-foreground">This judge has not completed the class yet.</p>
                    ) : s.lines.length === 0 ? (
                      <p className="mt-4 text-sm text-muted-foreground">No horses were scored.</p>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="bg-muted/60 text-left print:bg-gray-100">
                              <th className="border px-2 py-1">Place</th>
                              <th className="border px-2 py-1">Back #</th>
                              {s.maneuvers.map((m, n) => <th key={`${m}-${n}`} className="border px-1 py-1 font-medium leading-tight">{s.ownNumbers ? m : `${n + 1}. ${m}`}</th>)}
                              {s.showTotals && <th className="border px-2 py-1">Penalty</th>}
                              {s.showTotals && <th className="border px-2 py-1">Total</th>}
                              <th className="border px-2 py-1">Notes</th>
                            </tr>
                          </thead>
                          <tbody>
                            {s.lines.map((l) => (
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
                      </div>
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
