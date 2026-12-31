import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import { db as supabase, judgeManeuvers } from '@/lib/scoringDb';
import { loadClassManeuvers } from '@/lib/classManeuvers';
import ScoringHorseList from '@/components/scoring/ScoringHorseList';
import ScoringNotesBoard from '@/components/scoring/ScoringNotesBoard';
import ScoringTimeBoard from '@/components/scoring/ScoringTimeBoard';
import ScoringLiveBoard from '@/components/scoring/ScoringLiveBoard';
import ScoringClassManeuvers from '@/components/scoring/ScoringClassManeuvers';
import ScoringCustomManeuvers from '@/components/scoring/ScoringCustomManeuvers';
import ScoringPatternPreview from '@/components/scoring/ScoringPatternPreview';
import ScoringDuplicateDialog from '@/components/scoring/ScoringDuplicateDialog';
import { customColumns, hasScoring } from '@/lib/customManeuvers';
import ScoringTypeComingSoon from '@/components/scoring/ScoringTypeComingSoon';
import { SHEET_TYPES } from '@/lib/scoringSheetTypes';
import { LIVE_SAMPLE_MANEUVERS } from '@/lib/scoringLive';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import { autoPostIfReady } from '@/lib/scoringPosting';
import { isManualResult } from '@/lib/manualResults';
import { isRowFinal } from '@/lib/resultsJudges';
import { maneuversForRow, isCustomPatternRow } from '@/lib/scoringPatternManeuvers';
import { formatSheetDate, formatScore, SAMPLE_MANEUVERS, DEFAULT_RULES } from '@/lib/scoringSheetInfo';
import { findScoringRules } from '@/lib/scoringRulesLookup';
import { classIdOf, withSubLabel } from '@/lib/scoringSubTypes';
/**
 * One judge's score sheet for one class. Step 3a: the header and the rules it will
 * score with. Horses and score entry come in the next steps.
 */
const ScoringSheetPage = ({ judgeContext = null }) => {
  const { showId: routeShowId } = useParams();
  // On a judge's own page (private link) the show, sheet and pattern come ready-made.
  const showId = judgeContext?.showId || routeShowId;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const loaded = useShowScoringClasses(judgeContext ? null : showId);
  const { rows, canPost, viewOnly } = loaded;
  const isLoading = judgeContext ? false : loaded.isLoading;
  const show = judgeContext ? { project_name: judgeContext.showName, project_data: {} } : loaded.show;
  const book = judgeContext ? null : loaded.book;
  const [rules, setRules] = useState(null);
  // Real steps of the pattern chosen for this class (D4). null = none found, keep the sample list.
  const [patternSteps, setPatternSteps] = useState(null);
  const [rulesLoading, setRulesLoading] = useState(false);
  // Per-class maneuver override (null = follow the discipline) and whether scoring has started.
  const [classOff, setClassOff] = useState(null);
  const [hasEntries, setHasEntries] = useState(false);
  // Results typed from paper: the live board must not save over them.
  const [typedKey, setTypedKey] = useState(null);

  const sheet = useMemo(() => (judgeContext ? judgeContext.sheet : rows.find((r) => r.key === params.get('key')) || null), [rows, params, judgeContext]);
  // Custom pattern classes: columns are numbers, set once for all judges of the class.
  const isCustom = judgeContext ? !!sheet?.isCustom : (!!sheet && !!book?.project_data && isCustomPatternRow(book.project_data, sheet));
  const classSheetKeys = useMemo(() => (judgeContext ? (sheet ? [sheet.key] : []) : sheet ? rows.filter((r) => (
    classIdOf(r) === classIdOf(sheet)
  )).map((r) => r.key) : []), [rows, sheet]);
  // After a judge completes the class: post it if the show has Auto-post on and every judge is done.
  const afterComplete = () => (sheet && !judgeContext ? autoPostIfReady(showId, sheet.key, { rows, book, show }) : null);
  const [custom, setCustom] = useState({ ready: false, config: null, locked: false, error: null });
  const classKeysText = classSheetKeys.join('^');
  // Saving here counts up, so an older answer that arrives late cannot undo the new number.
  const savedCount = useRef(0);
  useEffect(() => {
    if (!isCustom) return undefined;
    let cancelled = false;
    const read = () => loadClassManeuvers({ db: supabase, judge: judgeManeuvers(), showId, sheetKey: sheet.key, classKeys: classSheetKeys });
    setCustom({ ready: false, config: null, locked: false, error: null });
    (async () => {
      let res = await read();
      // Judge page before the server knows this call: show the judge's own setting, locked.
      if (res.error && judgeContext) {
        const own = await supabase.from('scoring_class_settings').select('custom_maneuvers').eq('show_id', String(showId)).eq('sheet_key', sheet.key).maybeSingle();
        res = { config: own.data?.custom_maneuvers || null, locked: true, error: own.error?.message || null };
      }
      if (!cancelled) setCustom({ ready: true, ...res });
    })();
    // Another judge or the manager may change the number: look again every few seconds.
    const tick = async () => {
      if (document.hidden) return;
      const before = savedCount.current;
      const res = await read();
      if (cancelled || res.error || before !== savedCount.current) return;
      setCustom((c) => (!c.ready || (c.locked === res.locked && JSON.stringify(c.config) === JSON.stringify(res.config)) ? c : { ...c, ...res }));
    };
    const timer = setInterval(tick, 4000);
    document.addEventListener('visibilitychange', tick);
    return () => { cancelled = true; clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId, sheet?.key, isCustom, classKeysText]);
  // Admin view only: once the judge (who has an active private link) has a score or penalty on
  // this sheet, the sheet is the judge's. The admin can look but not change anything.
  const [judgeOwns, setJudgeOwns] = useState(false);
  useEffect(() => {
    if (judgeContext || !sheet?.key || !sheet?.judgeName) { setJudgeOwns(false); return undefined; }
    let cancelled = false;
    (async () => {
      const [link, ents] = await Promise.all([
        supabase.from('scoring_judge_links').select('is_active').eq('show_id', String(showId)).eq('judge_name', sheet.judgeName.trim()).maybeSingle(),
        supabase.from('scoring_entries').select('maneuver_scores, penalties').eq('show_id', String(showId)).eq('sheet_key', sheet.key),
      ]);
      if (!cancelled) setJudgeOwns(!!link.data?.is_active && hasScoring(ents.data));
    })();
    return () => { cancelled = true; };
  }, [showId, sheet?.key, sheet?.judgeName, judgeContext]);
  const onCustomChanged = useCallback((config) => { savedCount.current += 1; setCustom((c) => ({ ...c, config })); }, []);
  const back = () => navigate(judgeContext ? judgeContext.homePath : `/horse-show-manager/scoring-portal/${showId}`);

  // Rules come from Scoring Manager (one row per discipline).
  useEffect(() => {
    if (!sheet) { setRules(null); return undefined; }
    let cancelled = false;
    setRulesLoading(true);
    (async () => {
      const found = await findScoringRules(supabase, sheet);
      if (cancelled) return;
      setRules(found);
      setRulesLoading(false);
    })();
    return () => { cancelled = true; };
    // Depend on the plain values, not the `sheet` object: that object is rebuilt every time
    // the show is re-read (for example when the browser tab is focused again), and the
    // rules do not change when that happens. Using the object made the whole page flash.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet?.key, sheet?.disciplineId, sheet?.associationId, sheet?.disciplineName]);

  useEffect(() => {
    if (judgeContext) { setPatternSteps(Array.isArray(sheet?.patternSteps) ? sheet.patternSteps : null); return undefined; }
    if (!sheet?.key || !book?.project_data) { setPatternSteps(null); return undefined; }
    let cancelled = false;
    maneuversForRow(supabase, book.project_data, sheet).then((steps) => { if (!cancelled) setPatternSteps(steps); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet?.key, book?.id]);

  useEffect(() => {
    if (!sheet?.key) { setClassOff(null); setHasEntries(false); return undefined; }
    let cancelled = false;
    (async () => {
      const [{ data: st }, { count }, { data: saved }] = await Promise.all([
        supabase.from('scoring_class_settings').select('maneuver_off').eq('show_id', String(showId)).eq('sheet_key', sheet.key).maybeSingle(),
        supabase.from('scoring_entries').select('id', { count: 'exact', head: true }).eq('show_id', String(showId)).eq('sheet_key', sheet.key),
        supabase.from('scoring_class_results').select('results').eq('show_id', String(showId)).eq('sheet_key', sheet.key).maybeSingle(),
      ]);
      if (cancelled) return;
      setClassOff(Array.isArray(st?.maneuver_off) ? st.maneuver_off : null);
      setHasEntries((count || 0) > 0);
      setTypedKey(isManualResult(saved) ? sheet.key : null);
    })();
    return () => { cancelled = true; };
  }, [showId, sheet?.key]);

  // Which kind of score sheet this class uses (set in Scoring Manager). No rules = General.
  const sheetType = SHEET_TYPES[rules?.sheet_type] ? rules.sheet_type : 'general';
  const usingDefaults = !rulesLoading && !rules;
  const effective = rules || DEFAULT_RULES;
  // The Final Maneuver (if the discipline has one) is always the last column on the sheet.
  const finalOn = !!(effective.final_maneuver?.enabled && effective.final_maneuver?.label);
  // Live types have no pattern: the admin types the maneuvers in Scoring Manager.
  const allManeuverNames = Array.isArray(effective.maneuver_names) ? effective.maneuver_names.filter(Boolean) : [];
  const disciplineOff = Array.isArray(effective.maneuver_off) ? effective.maneuver_off : [];
  const currentOff = classOff ?? disciplineOff;
  const offManeuvers = new Set(currentOff.map((x) => String(x).toLowerCase()));
  const typedManeuvers = allManeuverNames.filter((x) => !offManeuvers.has(String(x).toLowerCase()));
  const classManeuverPanel = allManeuverNames.length > 0 && (sheetType === 'notes' || sheetType === 'scores') ? (
    <ScoringClassManeuvers showId={showId} sheetKey={sheet?.key} allNames={allManeuverNames} offNames={currentOff}
      isOverride={classOff !== null} locked={hasEntries} onChanged={setClassOff} />
  ) : null;
  const liveManeuvers = typedManeuvers.length > 0 ? typedManeuvers : LIVE_SAMPLE_MANEUVERS;
  const generalBase = isCustom ? customColumns(custom.config) : (patternSteps || SAMPLE_MANEUVERS);
  const sheetManeuvers = finalOn ? [...generalBase, effective.final_maneuver.label] : generalBase;

  if (!judgeContext && !isLoading && show && !canPost) return <NoResultsAccess />;
  // A view-only person never gets the sheet that changes scores: send them to the read-only one.
  if (!judgeContext && viewOnly) return <Navigate to={`/horse-show-manager/scoring-portal/${showId}/class-sheet?key=${encodeURIComponent(params.get('key') || '')}`} replace />;

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Score Sheet</title></Helmet>
      <div className="h-[100dvh] overflow-y-auto bg-background">
        {!judgeContext && <Navigation />}
        <div className="mx-auto max-w-7xl px-4 py-4">
          <Button variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground" onClick={back}>
            <ArrowLeft className="mr-1.5 h-4 w-4" />
            {judgeContext ? 'My classes' : 'All score sheets'}
          </Button>

          {isLoading || rulesLoading ? (
            <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : !sheet ? (
            <p className="py-10 text-center text-muted-foreground">This score sheet was not found. Go back and pick it from the list.</p>
          ) : (
            <>
              <div className="mb-4 rounded-lg border p-4">
                <p className="text-sm text-muted-foreground">{show?.project_name}</p>
                <h1 className="text-2xl font-semibold">
                  {withSubLabel(sheet.disciplineName, sheet)} · {sheet.divisionName}{sheet.goNumber ? ` (Go ${sheet.goNumber})` : ''}
                </h1>
                <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
                  <span><b>Association:</b> {sheet.associationId || '—'}</span>
                  <span><b>Judge:</b> {sheet.judgeName || '—'}</span>
                  <span><b>Date:</b> {formatSheetDate(sheet.date)}</span>
                  <span><b>Type:</b> {SHEET_TYPES[sheetType].label}</span>
                  {sheetType === 'general' && <span><b>Starting score:</b> {formatScore(effective.starting_score)}</span>}
                </div>
                <ScoringPatternPreview sheet={sheet} bookData={book?.project_data} readyPreview={judgeContext ? sheet.preview : null} />
                {usingDefaults && sheetType === 'general' && (
                  <p className="mt-3 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    No scoring rules are set for this discipline yet, so the default starting score of 70 is shown.
                    An admin can set them in Scoring Manager.
                  </p>
                )}
              </div>

              {sheet.isSilenced && (
                <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  This judge is silenced for this class. Scores are kept but not counted.
                </p>
              )}
              {judgeOwns && (
                <p className="mb-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                  Judge {sheet.judgeName} has started scoring this class, so only the judge can change these scores. You can view them here.
                </p>
              )}
              <fieldset disabled={judgeOwns} className="m-0 min-w-0 border-0 p-0">
              {(judgeContext ? !!sheet.locked : isRowFinal(show?.project_data, sheet)) ? (
                <div className="rounded-lg border bg-amber-50 p-4 text-sm text-amber-900">
                  <p>{judgeContext ? 'This class is Final, so scores cannot be changed. Ask the show office to reopen it.' : 'This class is marked Final in Results Entry, so scores cannot be changed. Reopen it there first.'}</p>
                  {!judgeContext && <Button size="sm" className="mt-3" onClick={() => navigate(`/horse-show-manager/scoring-portal/${showId}/class-sheet?key=${encodeURIComponent(sheet.key)}`)}>View score sheet</Button>}
                </div>
              ) : typedKey === sheet.key ? (
                <div className="rounded-lg border bg-amber-50 p-4 text-sm text-amber-900">
                  <p>The results for this judge were typed from the paper score sheet. Live scoring replaces them when you complete the class.</p>
                  {!judgeContext && <Button size="sm" className="mt-3" onClick={() => navigate(`/horse-show-manager/scoring-portal/${showId}/enter?key=${encodeURIComponent(sheet.key)}`)}>Edit typed results</Button>}
                  {!judgeContext && <Button size="sm" variant="outline" className="ml-2 mt-3" onClick={() => setTypedKey(null)}>Score live instead</Button>}
                </div>
              ) : sheetType === 'general' && isCustom ? (
                !custom.ready ? (
                  <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
                ) : custom.error ? (
                  <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-900">Could not load the custom maneuvers: {custom.error}</p>
                ) : (
                  <>
                    <p className="mb-2 text-xs"><span className="mr-2 rounded bg-violet-100 px-2 py-0.5 font-semibold text-violet-900">Custom</span>This class uses a custom pattern, so the maneuvers are numbered.</p>
                    <ScoringCustomManeuvers showId={showId} sheetKey={sheet.key} sheetKeys={classSheetKeys} config={custom.config} locked={custom.locked} onChanged={onCustomChanged} />
                    {!judgeContext && <ScoringDuplicateDialog showId={showId} sheet={sheet} rows={rows} bookData={book?.project_data} />}
                    <ScoringHorseList showId={showId} sheetKey={sheet.key} onCompleted={afterComplete} rules={effective} maneuvers={sheetManeuvers} ownNumbers />
                  </>
                )
              ) : sheetType === 'general' ? (
                <>
                  {patternSteps ? (
                    <p className="mb-2 text-xs text-muted-foreground">
                      The maneuvers are the steps of the pattern chosen for this class.
                    </p>
                  ) : (
                    <p className="mb-2 rounded bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      No pattern steps found for this class. Showing a sample list.
                    </p>
                  )}
                  <ScoringHorseList showId={showId} sheetKey={sheet.key} onCompleted={afterComplete} rules={effective} maneuvers={sheetManeuvers} />
                </>
              ) : sheetType === 'notes' ? (
                <>
                  {classManeuverPanel}
                  <ScoringNotesBoard showId={showId} sheetKey={sheet.key} onCompleted={afterComplete} maneuvers={typedManeuvers} />
                </>
              ) : sheetType === 'time' ? (
                <ScoringTimeBoard showId={showId} sheetKey={sheet.key} onCompleted={afterComplete} rules={effective} />
              ) : sheetType === 'scores' ? (
                <>
                  {classManeuverPanel}
                  {typedManeuvers.length === 0 && (
                    <p className="mb-2 text-xs text-muted-foreground">
                      No maneuvers are set for this class, so a sample list is shown. An admin can add them in Scoring Manager.
                    </p>
                  )}
                  <ScoringLiveBoard showId={showId} sheetKey={sheet.key} onCompleted={afterComplete} rules={effective}
                    maneuvers={finalOn ? [...liveManeuvers, effective.final_maneuver.label] : liveManeuvers}
                    finalScores={finalOn ? effective.final_maneuver.scores || [] : null} />
                </>
              ) : (
                <ScoringTypeComingSoon typeLabel={SHEET_TYPES[sheetType].label} help={SHEET_TYPES[sheetType].help} />
              )}
              </fieldset>
            </>
          )}
        </div>
      </div>
    </>
  );
};

export default ScoringSheetPage;
