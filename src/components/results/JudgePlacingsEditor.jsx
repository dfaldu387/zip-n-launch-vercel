// Type one judge's placings. Used by Results Entry and by the Scoring Portal "Enter results" page.
// Saved in the same record a tablet-scored class uses (one per class and judge).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { ordinal } from '@/lib/scoreMath';
import { loadClassData } from '@/lib/classSheetData';
import { autoPostIfReady } from '@/lib/scoringPosting';
import { MANUAL_MODES, modeForSheetType, blankRow, buildManualResults, rowsFromResults, isManualResult } from '@/lib/manualResults';

const startRows = () => [blankRow(), blankRow(), blankRow()];
const input = 'h-10 w-full min-w-0 rounded-md border bg-background px-2 text-base outline-none focus:ring-2 focus:ring-primary/40';

const JudgePlacingsEditor = ({ showId, line, rows, book, show, onSaved }) => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [state, setState] = useState(null); // { blocked, saved }
  const [mode, setMode] = useState('score');
  const [entries, setEntries] = useState(startRows);
  const [names, setNames] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const focusLast = useRef(false);
  const lastRef = useRef(null);

  useEffect(() => {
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
          setNames(saved.results.some((x) => x.rider_name || x.horse_name));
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
    // line.key, not `line`: the row object is rebuilt when the show reloads, which must not wipe the typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId, line.key, book?.id]);

  useEffect(() => {
    if (focusLast.current) { focusLast.current = false; lastRef.current?.focus(); }
  }, [entries.length]);

  const preview = useMemo(() => buildManualResults(entries, mode), [entries, mode]);
  const placeOf = (backNumber) => preview.results.find((x) => x.back_number === backNumber.trim())?.placing || null;
  const change = (i, patch) => setEntries((list) => list.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const addRow = () => { focusLast.current = true; setEntries((list) => [...list, blankRow()]); };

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
    setState({ blocked: false, saved: { results } });
    toast({ title: 'Results saved', description: `${line.disciplineName} · ${line.divisionName} · ${line.judgeName}` });
    onSaved?.();
  };

  const remove = async () => {
    if (!window.confirm('Remove the typed results for this judge? A posted class will be hidden from the public.')) return;
    setBusy(true);
    const { error } = await supabase.from('scoring_class_results').delete().eq('show_id', String(showId)).eq('sheet_key', line.key);
    setBusy(false);
    if (error) { toast({ title: 'Could not remove the results', description: error.message, variant: 'destructive' }); return; }
    setState({ blocked: false, saved: null });
    setEntries(startRows());
    onSaved?.();
  };

  if (loadError) return <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-900">{loadError}</p>;
  if (!state) return <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  if (state.blocked) {
    return (
      <div className="rounded-lg border bg-amber-50 p-4 text-sm text-amber-900">
        <p>This judge is scored live in the Scoring Portal, so results cannot be typed over it. Open the live sheet to change them.</p>
        <Button type="button" size="sm" className="mt-3" onClick={() => navigate(`/horse-show-manager/scoring-portal/${showId}/sheet?key=${encodeURIComponent(line.key)}`)}>Open live sheet</Button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-background p-4">
      <div className="mb-3 flex flex-wrap items-center gap-1 text-sm">
        <span className="mr-1 text-muted-foreground">Type:</span>
        {Object.entries(MANUAL_MODES).map(([v, label]) => (
          <button key={v} type="button" onClick={() => setMode(v)} className={`rounded-md border px-2.5 py-1 ${mode === v ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}>{label}</button>
        ))}
        <label className="ml-3 flex items-center gap-1.5">
          <input type="checkbox" className="h-4 w-4" checked={names} onChange={(e) => setNames(e.target.checked)} /> Rider and horse names (optional)
        </label>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        {mode === 'order' ? 'Type the back numbers in placing order: 1st on top.' : 'Type the horses in the order they went. Places are worked out for you.'}
      </p>
      <div className="space-y-2">
        {entries.map((r, i) => (
          <div key={i} className={names ? 'space-y-1 border-b pb-2' : ''}>
            <div className="flex items-center gap-2">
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
            {names && (
              <div className="flex gap-2 pl-8">
                <input className={input} placeholder="Rider name" value={r.riderName || ''} onChange={(e) => change(i, { riderName: e.target.value })} />
                <input className={input} placeholder="Horse name" value={r.horseName || ''} onChange={(e) => change(i, { horseName: e.target.value })} />
              </div>
            )}
          </div>
        ))}
      </div>
      <Button type="button" variant="outline" size="sm" className="mt-3" onClick={addRow}><Plus className="mr-1.5 h-4 w-4" /> Add horse</Button>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
        <Button type="button" onClick={save} disabled={busy}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save results</Button>
        {state.saved && <Button type="button" variant="ghost" className="text-destructive" onClick={remove} disabled={busy}>Remove results</Button>}
      </div>
    </div>
  );
};

export default JudgePlacingsEditor;
