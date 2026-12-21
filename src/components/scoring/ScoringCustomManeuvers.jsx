import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Lock } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { db as supabase } from '@/lib/scoringDb';
import { readCustomConfig, hasScoring, CUSTOM_MANEUVER_COUNT } from '@/lib/customManeuvers';

/**
 * Columns of a custom pattern class: hide unused numbers and type optional wording.
 * One setting for the whole class, so it is saved for every judge's sheet.
 */
const ScoringCustomManeuvers = ({ showId, sheetKeys, config, locked, onChanged }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(true);
  const [draft, setDraft] = useState(() => readCustomConfig(config));
  useEffect(() => { setDraft(readCustomConfig(config)); }, [config]);
  const onCount = CUSTOM_MANEUVER_COUNT - draft.off.length;

  const save = async (next) => {
    setDraft(next);
    // Checked again here: another judge may have started scoring since the page opened.
    const { data: entries, error: readError } = await supabase.from('scoring_entries')
      .select('maneuver_scores, penalties').eq('show_id', String(showId)).in('sheet_key', sheetKeys);
    if (readError || hasScoring(entries)) {
      setDraft(readCustomConfig(config));
      toast({
        title: readError ? 'Could not save maneuvers' : 'Maneuvers are locked',
        description: readError ? readError.message : 'A horse in this class already has a score or penalty.',
        variant: 'destructive',
      });
      return;
    }
    const { error } = await supabase.from('scoring_class_settings').upsert(
      sheetKeys.map((key) => ({ show_id: String(showId), sheet_key: key, custom_maneuvers: next, updated_at: new Date().toISOString() })),
      { onConflict: 'show_id,sheet_key' },
    );
    if (error) { toast({ title: 'Could not save maneuvers', description: error.message, variant: 'destructive' }); return; }
    onChanged(next);
  };

  const toggle = (n) => {
    const isOff = draft.off.includes(n);
    if (!isOff && onCount <= 1) { toast({ title: 'Keep at least one maneuver on', variant: 'destructive' }); return; }
    save({ ...draft, off: isOff ? draft.off.filter((x) => x !== n) : [...draft.off, n] });
  };

  // The usual case: a shorter pattern uses the first N numbers. null = hand-picked numbers.
  const usedCount = draft.off.every((n) => n > onCount) ? onCount : null;
  const useFirst = (count) => save({
    ...draft,
    off: Array.from({ length: CUSTOM_MANEUVER_COUNT - count }, (_, i) => count + i + 1),
  });

  const setLabel = (i, value) => setDraft((d) => ({ ...d, labels: d.labels.map((l, j) => (j === i ? value : l)) }));
  const saveLabels = () => {
    if (draft.labels.join('\n') !== readCustomConfig(config).labels.join('\n')) save(draft);
  };

  return (
    <div className="mb-3 rounded-lg border">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-2 text-left text-sm">
        <span className="font-medium">
          Custom pattern maneuvers <span className="font-normal text-muted-foreground">· {onCount} of {CUSTOM_MANEUVER_COUNT} on</span>
        </span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {open && (
        <div className="space-y-2 border-t px-4 py-3">
          {locked ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" />Locked: a horse in this class already has a score or penalty.</p>
          ) : (
            <p className="text-xs text-muted-foreground">Choose how many maneuvers the pattern has. Wording is optional. This applies to every judge of this class, so set it before scoring starts.</p>
          )}
          <label className="flex flex-wrap items-center gap-2 text-sm font-medium">
            This pattern uses
            <select
              disabled={locked} value={usedCount ?? ''}
              onChange={(e) => { if (e.target.value) useFirst(Number(e.target.value)); }}
              className="h-8 rounded-md border bg-background px-2 text-sm disabled:opacity-50"
            >
              {usedCount === null && <option value="">picked numbers</option>}
              {Array.from({ length: CUSTOM_MANEUVER_COUNT }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
            </select>
            maneuvers
          </label>
          {!locked && <p className="text-xs text-muted-foreground">To skip one number in the middle, tap its square.</p>}
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {draft.labels.map((label, i) => {
              const n = i + 1;
              const on = !draft.off.includes(n);
              return (
                <div key={n} className="flex items-center gap-2">
                  <button type="button" disabled={locked} onClick={() => toggle(n)}
                    aria-pressed={on} aria-label={`Maneuver ${n} ${on ? 'on' : 'off'}`}
                    className={`h-8 w-9 shrink-0 rounded-md border text-sm disabled:opacity-60 ${on ? 'border-primary bg-primary/10 font-medium' : 'text-muted-foreground line-through'}`}>
                    {n}
                  </button>
                  <input
                    type="text" maxLength={40} value={label} disabled={locked || !on}
                    placeholder={on ? 'Optional wording' : 'Hidden'}
                    onChange={(e) => setLabel(i, e.target.value)}
                    onBlur={saveLabels}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    className="h-8 w-full rounded-md border bg-background px-2 text-sm disabled:opacity-50"
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default ScoringCustomManeuvers;
