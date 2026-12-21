import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Lock, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { db as supabase } from '@/lib/scoringDb';

/**
 * Turn maneuvers on or off for ONE class (score sheet). Starts from the discipline's
 * list in Scoring Manager. Locked once horses have scores, because scores are saved by
 * maneuver position and changing the list would shift them.
 */
const ScoringClassManeuvers = ({ showId, sheetKey, allNames, offNames, isOverride, locked, onChanged }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const offSet = new Set(offNames.map((x) => String(x).toLowerCase()));
  const onCount = allNames.filter((n) => !offSet.has(n.toLowerCase())).length;

  const save = async (nextOff) => {
    setSaving(true);
    const { error } = await supabase.from('scoring_class_settings').upsert(
      { show_id: String(showId), sheet_key: sheetKey, maneuver_off: nextOff, updated_at: new Date().toISOString() },
      { onConflict: 'show_id,sheet_key' },
    );
    setSaving(false);
    if (error) { toast({ title: 'Could not save maneuvers', description: error.message, variant: 'destructive' }); return; }
    onChanged(nextOff);
  };

  const toggle = (name) => {
    const isOff = offSet.has(name.toLowerCase());
    if (!isOff && onCount <= 1) { toast({ title: 'Keep at least one maneuver on', variant: 'destructive' }); return; }
    const next = isOff ? offNames.filter((x) => String(x).toLowerCase() !== name.toLowerCase()) : [...offNames, name];
    save(next);
  };

  return (
    <div className="mb-3 rounded-lg border">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-2 text-left text-sm">
        <span className="font-medium">
          Maneuvers for this class <span className="font-normal text-muted-foreground">· {onCount} of {allNames.length} on{isOverride ? ' (changed for this class)' : ''}</span>
        </span>
        {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
      </button>
      {open && (
        <div className="space-y-2 border-t px-4 py-3">
          {locked ? (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" />Locked: horses in this class already have scores or notes. Change maneuvers before scoring starts.</p>
          ) : (
            <p className="text-xs text-muted-foreground">Tap a maneuver to turn it off for this class only, for example Lope in a Walk-Trot class.</p>
          )}
          <div className="flex flex-wrap gap-2">
            {allNames.map((name) => {
              const on = !offSet.has(name.toLowerCase());
              return (
                <button key={name} type="button" disabled={locked || saving} onClick={() => toggle(name)}
                  className={`rounded-full border px-3 py-1 text-sm transition-colors disabled:opacity-60 ${on ? 'border-primary bg-primary/10 font-medium' : 'text-muted-foreground line-through'}`}>
                  {name}
                </button>
              );
            })}
          </div>
          {isOverride && !locked && (
            <Button variant="ghost" size="sm" disabled={saving} onClick={() => save(null)}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />Use the discipline default</Button>
          )}
        </div>
      )}
    </div>
  );
};

export default ScoringClassManeuvers;
