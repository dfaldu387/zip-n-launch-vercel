import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import { formatSheetDate } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { loadClassData } from '@/lib/classSheetData';
import { autoPostIfReady } from '@/lib/scoringPosting';
import { postScoredSheet, resolvePosterIdentity } from '@/lib/postedScoreSheets';
import { MANUAL_MODES, modeForSheetType, blankRow, buildManualResults, rowsFromResults, isManualResult, matchQrToRows } from '@/lib/manualResults';

const startRows = () => [blankRow(), blankRow(), blankRow()];

/**
 * Type one judge's results from the paper score sheet. Opened from the Scoring Portal
 * (?key=) or by scanning the QR code on the sheet (?qr=).
 */
const ScoringManualEntryPage = () => {
  const { showId } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const { isLoading, show, book, rows } = useShowScoringClasses(showId);
  const qrId = params.get('qr');
  const [qr, setQr] = useState(null);
  const [qrLoaded, setQrLoaded] = useState(!qrId);
  const [state, setState] = useState(null); // { blocked, saved }
  const [mode, setMode] = useState('score');
  const [entries, setEntries] = useState(startRows);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const fileRef = useRef(null);
  const focusLast = useRef(false);
  const lastRef = useRef(null);

  useEffect(() => {
    if (!qrId) return;
    supabase.rpc('get_score_sheet_qr', { p_id: qrId }).then(({ data }) => { setQr(data || null); setQrLoaded(true); });
  }, [qrId]);

  // A QR printed from a pattern book that carries its own id: move on to the linked show.
  useEffect(() => {
    if (isLoading || rows.length > 0 || !qrId) return;
    const linked = show?.project_data?.linkedShowProjectId || show?.project_data?.linkedProjectId;
    if (linked && linked !== showId) navigate(`/horse-show-manager/scoring-portal/${linked}/enter?qr=${qrId}`, { replace: true });
  }, [isLoading, rows.length, qrId, show, showId, navigate]);

  const matches = useMemo(() => (qrId ? matchQrToRows(qr, rows) : []), [qrId, qr, rows]);
  const key = params.get('key') || (matches.length === 1 ? matches[0].key : null);
  const line = useMemo(() => rows.find((r) => r.key === key) || null, [rows, key]);

  useEffect(() => {
    if (!line) return undefined;
    let cancelled = false;
    setState(null);
    setLoadError(null);
    (async () => {
      try {
        const [data, live] = await Promise.all([
          loadClassData(showId, [line], book),
          supabase.from('scoring_entries').select('id', { count: 'exact', head: true }).eq('show_id', String(showId)).eq('sheet_key', line.key),
        ]);
        if (live.error) throw live.error;
        if (cancelled) return;
        const saved = data.res[0] || null;
        const blocked = (live.count || 0) > 0 || (!!saved && !isManualResult(saved));
        if (saved && !blocked) {
          setMode(saved.results[0]?.mode || 'score');
          setEntries(rowsFromResults(saved.results));
        } else {
          setMode(modeForSheetType(data.rules?.sheet_type));
          setEntries(startRows());
        }
        setState({ blocked, saved });
      } catch (e) {
        if (!cancelled) setLoadError(e.message || 'Could not load this line.');
      }
    })();
    return () => { cancelled = true; };
  }, [showId, line, book]);

  useEffect(() => {
    if (focusLast.current) { focusLast.current = false; lastRef.current?.focus(); }
  }, [entries.length]);

  const preview = useMemo(() => buildManualResults(entries, mode), [entries, mode]);
  const placeOf = (backNumber) => preview.results.find((x) => x.back_number === backNumber.trim())?.placing || null;
  const change = (i, patch) => setEntries((list) => list.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const addRow = () => { focusLast.current = true; setEntries((list) => [...list, blankRow()]); };

  const back = () => navigate(`/horse-show-manager/scoring-portal/${showId}`);

  const save = async () => {
    const { results, error: problem } = buildManualResults(entries, mode);
    if (problem) { toast({ title: 'Not saved', description: problem, variant: 'destructive' }); return; }
    setBusy(true);
    const { error } = await supabase.from('scoring_class_results').upsert(
      { show_id: String(showId), sheet_key: line.key, results, completed_at: new Date().toISOString() },
      { onConflict: 'show_id,sheet_key' },
    );
    if (error) { setBusy(false); toast({ title: 'Could not save the results', description: error.message, variant: 'destructive' }); return; }
    await autoPostIfReady(showId, line.key, { rows, book, show });
    setBusy(false);
    toast({ title: 'Results saved', description: `${line.disciplineName} · ${line.divisionName} · ${line.judgeName}` });
    back();
  };

  const remove = async () => {
    if (!window.confirm('Remove the typed results for this judge? A posted class will be hidden from the public.')) return;
    setBusy(true);
    const { error } = await supabase.from('scoring_class_results').delete().eq('show_id', String(showId)).eq('sheet_key', line.key);
    setBusy(false);
    if (error) { toast({ title: 'Could not remove the results', description: error.message, variant: 'destructive' }); return; }
    back();
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !qr) return;
    setBusy(true);
    try {
      const poster = await resolvePosterIdentity(user);
      const posted = await postScoredSheet(file, qr, user.id, Date.now(), poster);
      setQr((q) => ({ ...q, posted_sheet_path: posted.path, posted_at: posted.postedAt }));
      toast({ title: 'Photo uploaded' });
    } catch (e) {
      toast({ title: 'Could not upload the photo', description: e.message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const spinner = <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const input = 'h-10 w-full min-w-0 rounded-md border bg-background px-2 text-base outline-none focus:ring-2 focus:ring-primary/40';
  const hasPhoto = !!(qr?.posted_sheet_path || qr?.posted_sheet_url);

  const body = () => {
    if (isLoading || !qrLoaded) return spinner;
    if (!line) {
      if (matches.length > 1) {
        return (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">This QR code fits more than one line. Pick the right one.</p>
            {matches.map((m) => (
              <Button key={m.key} variant="outline" className="h-auto w-full justify-start whitespace-normal py-2 text-left" onClick={() => setParams({ qr: qrId, key: m.key }, { replace: true })}>
                {m.disciplineName} · {m.divisionName}{m.goNumber ? ` (Go ${m.goNumber})` : ''} · {m.judgeName} · {formatSheetDate(m.date)}
              </Button>
            ))}
          </div>
        );
      }
      return <p className="py-10 text-center text-muted-foreground">No Scoring Portal line was found for this score sheet. Go to the Scoring Portal and pick the class there.</p>;
    }
    if (loadError) return <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-900">{loadError}</p>;
    if (!state) return spinner;

    return (
      <>
        <div className="mb-4 rounded-lg border p-4">
          <h2 className="text-lg font-semibold">{line.disciplineName} · {line.divisionName}{line.goNumber ? ` (Go ${line.goNumber})` : ''}</h2>
          <p className="text-sm text-muted-foreground">
            {line.classNumber != null ? `Class ${line.classNumber} · ` : ''}{line.associationId} · Judge: {line.judgeName || '—'} · {formatSheetDate(line.date)}
          </p>
          {qr && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={upload} />
              <Button variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
                <Upload className="mr-1.5 h-4 w-4" /> {hasPhoto ? 'Replace sheet photo' : 'Upload sheet photo'}
              </Button>
              {hasPhoto && <span className="text-xs text-muted-foreground">A photo is uploaded.</span>}
            </div>
          )}
        </div>

        {state.blocked ? (
          <div className="rounded-lg border bg-amber-50 p-4 text-sm text-amber-900">
            <p>This line is scored live in the portal, so results cannot be typed over it. Open the live sheet to change them.</p>
            <Button size="sm" className="mt-3" onClick={() => navigate(`/horse-show-manager/scoring-portal/${showId}/sheet?key=${encodeURIComponent(line.key)}`)}>Open live sheet</Button>
          </div>
        ) : (
          <div className="rounded-lg border p-4">
            <div className="mb-3 flex flex-wrap items-center gap-1 text-sm">
              <span className="mr-1 text-muted-foreground">Type:</span>
              {Object.entries(MANUAL_MODES).map(([v, label]) => (
                <button key={v} type="button" onClick={() => setMode(v)} className={`rounded-md border px-2.5 py-1 ${mode === v ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}>{label}</button>
              ))}
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              {mode === 'order' ? 'Type the back numbers in placing order: 1st on top.' : 'Type the horses in the order they went. Places are worked out for you.'}
            </p>
            <div className="space-y-2">
              {entries.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <span className="w-6 shrink-0 text-right text-xs text-muted-foreground">{i + 1}</span>
                  <input ref={i === entries.length - 1 ? lastRef : null} className={input} placeholder="Back #" value={r.backNumber} onChange={(e) => change(i, { backNumber: e.target.value })} />
                  {mode !== 'order' && (
                    <input
                      className={input}
                      placeholder={mode === 'time' ? 'Time' : 'Score'}
                      value={r.value}
                      disabled={r.dq}
                      onChange={(e) => change(i, { value: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter' && i === entries.length - 1) addRow(); }}
                    />
                  )}
                  <label className="flex shrink-0 items-center gap-1 text-xs">
                    <input type="checkbox" className="h-4 w-4" checked={r.dq} onChange={(e) => change(i, { dq: e.target.checked })} /> DQ
                  </label>
                  <input
                    className="h-10 w-16 shrink-0 rounded-md border bg-background px-2 text-sm"
                    inputMode="numeric"
                    title="Leave empty to use the calculated place"
                    placeholder={r.backNumber && placeOf(r.backNumber) ? ordinal(placeOf(r.backNumber)) : 'Place'}
                    value={r.placing}
                    disabled={r.dq}
                    onChange={(e) => change(i, { placing: e.target.value.replace(/\D/g, '') })}
                  />
                  <button type="button" aria-label="Remove row" className="shrink-0 text-muted-foreground hover:text-destructive" onClick={() => setEntries((list) => list.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
            <Button variant="outline" size="sm" className="mt-3" onClick={addRow}><Plus className="mr-1.5 h-4 w-4" /> Add horse</Button>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
              <Button onClick={save} disabled={busy}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save results</Button>
              {state.saved && <Button variant="ghost" className="text-destructive" onClick={remove} disabled={busy}>Remove results</Button>}
            </div>
          </div>
        )}
      </>
    );
  };

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Enter results</title></Helmet>
      <div className="h-[100dvh] overflow-y-auto bg-background">
        <Navigation />
        <div className="mx-auto max-w-3xl px-4 py-4">
          <Button variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground" onClick={back}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Scoring Portal
          </Button>
          <h1 className="mb-3 text-2xl font-semibold">Enter results</h1>
          {body()}
        </div>
      </div>
    </>
  );
};

export default ScoringManualEntryPage;
