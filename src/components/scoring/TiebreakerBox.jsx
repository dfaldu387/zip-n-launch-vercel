import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, Unlock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { db as supabase } from '@/lib/scoringDb';
import { TIEBREAK_CHOICES, DEFAULT_TIEBREAK_SLOTS, readTiebreakSlots, setTiebreakSlot, tiebreakSteps } from '@/lib/manualTies';

/**
 * The First / Second tiebreaker of one class (scoring_class_settings.tiebreak).
 * `steps` goes to rankEntries. `defaultSlots` is used until the judge picks something.
 */
export const useTiebreakers = (showId, sheetKey, defaultSlots = DEFAULT_TIEBREAK_SLOTS) => {
  const { toast } = useToast();
  const [savedOrder, setSavedOrder] = useState([]);
  const [slots, setSlots] = useState(defaultSlots);
  const steps = useMemo(() => tiebreakSteps(slots, savedOrder), [slots, savedOrder]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('scoring_class_settings')
        .select('tiebreak').eq('show_id', showId).eq('sheet_key', sheetKey).maybeSingle();
      const saved = Array.isArray(data?.tiebreak) ? data.tiebreak.find((t) => t.type === 'maneuvers') : null;
      if (cancelled) return;
      const order = Array.isArray(saved?.order) ? saved.order : [];
      setSavedOrder(order);
      setSlots(readTiebreakSlots(data?.tiebreak, defaultSlots));
      // A class that already has an order opens locked, so it can't be changed by accident.
      setTbLocked(typeof saved?.locked === 'boolean' ? saved.locked : order.length > 0);
    })();
    return () => { cancelled = true; };
  }, [showId, sheetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lock / Unlock for the tiebreaker choices and maneuver order. Saved with the class so it survives a reload.
  const [tbLocked, setTbLocked] = useState(true);
  const saveTiebreakSettings = async (order, locked, nextSlots = slots) => {
    const beforeSlots = slots;
    const beforeOrder = savedOrder;
    const beforeLocked = tbLocked;
    setSavedOrder(order);
    setTbLocked(locked);
    setSlots(nextSlots);
    const { error } = await supabase.from('scoring_class_settings').upsert(
      {
        show_id: showId, sheet_key: sheetKey,
        tiebreak: [
          { type: 'penalties' },
          { type: 'maneuvers', order, locked },
          { type: 'slots', first: nextSlots[0], second: nextSlots[1] },
        ],
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'show_id,sheet_key' },
    );
    if (error) {
      setSavedOrder(beforeOrder);
      setTbLocked(beforeLocked);
      setSlots(beforeSlots);
      toast({ title: 'Could not save the tiebreaker', description: error.message, variant: 'destructive' });
    }
  };
  const setManeuverOrder = (order) => { if (!tbLocked) saveTiebreakSettings(order, false); };
  const toggleTbLock = () => saveTiebreakSettings(savedOrder, !tbLocked);
  const maneuverOrder = savedOrder;
  return { steps, slots, maneuverOrder: savedOrder, locked: tbLocked, setManeuverOrder, toggleLock: toggleTbLock, setSlot: (n, value) => saveTiebreakSettings(savedOrder, false, setTiebreakSlot(slots, n, value)) };
};

/** The open / close box where the judge picks the tiebreakers. */
const TiebreakerBox = ({ tb, maneuvers, ownNumbers = false }) => {
  const { toast } = useToast();
  const { slots, maneuverOrder, locked: tbLocked, setManeuverOrder, toggleLock: toggleTbLock } = tb;
  // The box starts closed so it takes little space; the header still says what is set.
  const [tbOpen, setTbOpen] = useState(false);
  const usesManeuvers = tb.steps.some((s) => s.type === 'maneuvers');
  const choiceLabel = (value) => TIEBREAK_CHOICES.find((c) => c.value === value)?.label;
  const slotSummary = (value) => (value === 'maneuvers'
    ? `${choiceLabel(value)} (${maneuverOrder.length ? `${maneuverOrder.length} chosen` : 'none chosen'})`
    : choiceLabel(value));

  return (
    <div className="mb-3 rounded-lg border px-4 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={() => setTbOpen((o) => !o)} aria-expanded={tbOpen} className="flex h-9 items-center gap-1 font-medium">
          {tbOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          Tiebreakers
        </button>
        {!tbOpen && (
          <span className="text-xs text-muted-foreground">
            First: {slotSummary(slots[0])}{slots[0] !== 'manual' && ` · Second: ${slotSummary(slots[1])}`}
          </span>
        )}
        {tbOpen && ['First', 'Second'].map((name, n) => (n === 1 && slots[0] === 'manual' ? null : (
          <label key={name} className="flex items-center gap-2">
            <span className="text-muted-foreground">{name}</span>
            <select
              value={slots[n]}
              disabled={tbLocked}
              onChange={(e) => tb.setSlot(n, e.target.value)}
              className="h-9 rounded-md border bg-background px-2 text-sm disabled:cursor-not-allowed disabled:opacity-70"
            >
              {TIEBREAK_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </label>
        )))}
        {tbOpen && <Button
          size="sm"
          variant={tbLocked ? 'outline' : 'default'}
          className="ml-auto"
          onClick={toggleTbLock}
          title={tbLocked ? 'Unlock to change the tiebreakers' : 'Lock the tiebreakers'}
        >
          {tbLocked ? <><Unlock className="mr-1.5 h-4 w-4" />Unlock</> : <><Lock className="mr-1.5 h-4 w-4" />Lock</>}
        </Button>}
      </div>
      {tbOpen && slots.includes('manual') && (
        <p className="mt-2 text-xs text-muted-foreground">
          Manual tie breaker: when horses are tied, an amber box appears below. Use the arrows to set the order.
        </p>
      )}
      {tbOpen && usesManeuvers && (
        <div className="mt-2">
          <p className="mb-1.5 text-xs text-muted-foreground">
            Maneuver scores: click the maneuvers in the order to check. The higher score on the first one that differs wins. Penalties do not count.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {maneuvers.map((m, i) => {
              const pos = maneuverOrder.indexOf(i);
              const on = pos >= 0;
              return (
                <button
                  key={`${m}-${i}`}
                  type="button"
                  onClick={() => {
                    if (tbLocked) { toast({ title: 'The tiebreaker is locked', description: 'Click Unlock (top right of this box) to change the order.' }); return; }
                    setManeuverOrder(on ? maneuverOrder.filter((x) => x !== i) : [...maneuverOrder, i]);
                  }}
                  aria-disabled={tbLocked}
                  className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs ${tbLocked ? 'cursor-not-allowed opacity-70' : ''} ${on ?'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'}`}
                  title={on ? 'Click to take out of the order' : 'Click to add to the order'}
                >
                  {on && (
                    <span className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-white px-1 text-[10px] font-bold text-primary" title={`Checked number ${pos + 1}`}>
                      {pos + 1}
                    </span>
                  )}
                  {ownNumbers ? m : `${i + 1}. ${m}`}
                </button>
              );
            })}
            {maneuverOrder.length > 0 && !tbLocked && (
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setManeuverOrder([])}>Clear order</Button>
            )}
          </div>
          {maneuverOrder.length === 0 && <p className="mt-1 text-xs text-amber-700">No maneuver order chosen yet, so this tiebreaker does nothing.{tbLocked ? ' It is locked: click Unlock to choose.' : ''}</p>}
        </div>
      )}
    </div>
  );
};

export default TiebreakerBox;
