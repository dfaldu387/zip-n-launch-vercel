import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { loadScoredKeys } from '@/hooks/useShowScoringClasses';
import { judgeChoices, knownJudges, tiebreakerOf } from '@/lib/scoringClasses';
import { saveJudgeChoices } from '@/lib/scoringJudgeSave';
import { classLabel, classList } from '@/lib/scoringJudgeSets';
import { judgeNeed, needText } from '@/lib/scoringJudgeNeed';
import { silencedNames } from '@/lib/scoringSilence';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SELECT = 'h-8 rounded-md border px-2 text-sm';
const FILLED = 'bg-background font-semibold text-foreground disabled:opacity-100';
const EMPTY = 'border-dashed border-amber-500 bg-amber-50 text-amber-900';

/**
 * Step 2 > "Set Assignments per Class": who judges each class. The number of boxes comes from
 * step 1. focusKey opens the window on one class (the "Choose 2 more judges" link).
 */
const ClassJudgesDialog = ({ show, book, rows, onSaved, disabled, focusKey = null, onFocusDone, addJudge = null }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [only, setOnly] = useState(null);
  const [scored, setScored] = useState(null);
  const [edits, setEdits] = useState({}); // classKey -> names by box ('' = empty)
  const [tieEdits, setTieEdits] = useState({}); // classKey -> tiebreaker judge, '' = none
  const [changing, setChanging] = useState([]); // classes whose filled boxes were unlocked
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const known = useMemo(() => knownJudges([show.project_data, book?.project_data]), [show, book]);
  const classes = useMemo(() => classList(rows), [rows]);
  const picked = show.project_data?.scoringJudges || {};
  const sameForAll = show.project_data?.scoringJudgeDefault?.mode === 'same';
  const shown = only
    ? classes.filter((c) => c.classKey === only)
    : classes.filter((c) => classLabel(c).toLowerCase().includes(search.trim().toLowerCase()));
  const changed = new Set([...Object.keys(edits), ...Object.keys(tieEdits)]).size;

  const start = useCallback(async (classKey) => {
    setOpen(true);
    setOnly(classKey);
    setEdits({});
    setTieEdits({});
    setChanging([]);
    setSearch('');
    setScored(null);
    const keys = await loadScoredKeys(show.id);
    if (keys) setScored(keys);
    else {
      setOpen(false);
      toast({ title: 'Could not check saved scores', description: 'Please try again.', variant: 'destructive' });
    }
  }, [show.id, toast]);

  useEffect(() => {
    if (!focusKey) return;
    start(focusKey);
    onFocusDone?.();
  }, [focusKey, start, onFocusDone]);

  const save = async () => {
    setBusy(true);
    try {
      const { linksUpdated } = await saveJudgeChoices({
        show,
        book,
        onSaved,
        change: (data) => {
          const scoringJudges = { ...(data.scoringJudges || {}) };
          const scoringTiebreakers = { ...(data.scoringTiebreakers || {}) };
          Object.entries(edits).forEach(([classKey, slots]) => {
            // A class set by hand for the first time starts with the show's tiebreaker.
            if (!scoringJudges[classKey] && !(classKey in tieEdits)) scoringTiebreakers[classKey] = tiebreakerOf(data, classKey);
            const names = slots.filter(Boolean);
            if (names.length) scoringJudges[classKey] = names;
            else delete scoringJudges[classKey];
          });
          Object.entries(tieEdits).forEach(([classKey, name]) => { scoringTiebreakers[classKey] = name; });
          // A tiebreaker must be one of the class's judges, and needs at least two of them.
          Object.keys(scoringTiebreakers).forEach((classKey) => {
            const names = scoringJudges[classKey] || [];
            if (names.length < 2 || !names.includes(scoringTiebreakers[classKey])) delete scoringTiebreakers[classKey];
          });
          // A judge taken off the class is no longer "silenced" either.
          const scoringSilenced = { ...(data.scoringSilenced || {}) };
          Object.keys(edits).forEach((classKey) => {
            const kept = (scoringSilenced[classKey] || []).filter((n) => (scoringJudges[classKey] || []).includes(n));
            if (kept.length) scoringSilenced[classKey] = kept;
            else delete scoringSilenced[classKey];
          });
          return { ...data, scoringJudges, scoringTiebreakers, scoringSilenced };
        },
      });
      toast({
        title: 'Judges saved',
        description: linksUpdated ? `${changed} class${changed === 1 ? '' : 'es'} updated.` : 'Judge links were not updated. Open "Judge access" to update them.',
      });
      setOpen(false);
    } catch (err) {
      toast({ title: 'Could not save the judges', description: err.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => start(null)}
        title={disabled ? 'Choose "Unique judging assignments per class" first' : undefined}>
        <Users className="mr-1.5 h-4 w-4" /> Set Assignments per Class
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col">
          <DialogHeader>
            <DialogTitle>Set Assignments per Class</DialogTitle>
            <DialogDescription>Choose who is judge A, B, C and who breaks ties. A judge who already scored a class stays on it.</DialogDescription>
          </DialogHeader>
          {!scored ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {only
                  ? <button type="button" className="text-sm text-primary underline" onClick={() => setOnly(null)}>Show all classes</button>
                  : <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search classes" aria-label="Search classes" className="min-w-0 flex-1" />}
                <span className="ml-auto">{addJudge}</span>
              </div>
              {known.all.length === 0 && <p className="py-4 text-center text-sm text-muted-foreground">No judges yet. Add one with "Add judge".</p>}
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
                {known.all.length > 0 && shown.map((c) => {
                  const need = judgeNeed(show.project_data, c.classKey);
                  // Assigned = picked by hand, or following the judges named for the whole show.
                  const assigned = picked[c.classKey] || sameForAll ? c.judges.filter(Boolean) : [];
                  const locked = c.judges.filter((x) => x && scored.has(c.classKey + x));
                  // A judge who already scored is on the class, picked or not, so show that name.
                  const names = edits[c.classKey] ?? [...new Set([...assigned, ...locked])];
                  // A silenced judge does not fill a place, so a replacement can be chosen.
                  const silenced = silencedNames(show.project_data, c.classKey);
                  const counted = names.filter((n) => n && !silenced.includes(n)).length;
                  const slots = [...names, ...Array(Math.max(0, need - counted - names.filter((n) => !n).length)).fill(''), ];
                  const unlocked = assigned.length === 0 || changing.includes(c.classKey);
                  const filled = slots.filter(Boolean);
                  const tie = tieEdits[c.classKey] ?? tiebreakerOf(show.project_data, c.classKey);
                  const counting = filled.filter((n) => !silenced.includes(n)).length;
                  const missing = needText(counting, need);
                  const choices = judgeChoices(known, c.associationId);
                  const setSlot = (i, value) => setEdits((prev) => ({ ...prev, [c.classKey]: slots.map((s, j) => (j === i ? value : s)) }));
                  return (
                    <div key={c.classKey} className="rounded-lg border-2 px-3 py-2 even:bg-muted/50">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{classLabel(c)}</span>
                        {need > 0 && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{need} judge{need === 1 ? '' : 's'}</span>}
                        {missing && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{missing}</span>}
                        {!unlocked && (
                          <button type="button" className="ml-auto text-xs text-primary underline" onClick={() => setChanging((p) => [...p, c.classKey])}>Change assignment</button>
                        )}
                      </div>
                      {slots.length === 0 ? (
                        <p className="mt-1 text-xs text-muted-foreground">Set the number of judges first (step 1).</p>
                      ) : (
                        <div className="mt-2 flex flex-wrap gap-3">
                          {slots.map((name, i) => (
                            <label key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              Judge {LETTERS[i] || i + 1}
                              <select
                                value={name}
                                disabled={locked.includes(name) || (!unlocked && !!name)}
                                onChange={(e) => setSlot(i, e.target.value)}
                                className={`${SELECT} ${name ? FILLED : EMPTY}`}
                              >
                                <option value="">{need && name && counting > need ? 'Remove' : 'Choose…'}</option>
                                {[...new Set([...choices, ...filled])].map((x) => (
                                  <option key={x} value={x} disabled={x !== name && slots.includes(x)}>{x}{silenced.includes(x) ? ' (not counted)' : ''}</option>
                                ))}
                              </select>
                            </label>
                          ))}
                          {filled.length > 1 && (
                            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              Tiebreaker
                              <select
                                value={filled.includes(tie) ? tie : ''}
                                disabled={!unlocked}
                                onChange={(e) => {
                                  // A tiebreaker is kept with the class's own picks, so store them too.
                                  setEdits((prev) => ({ ...prev, [c.classKey]: slots }));
                                  setTieEdits((prev) => ({ ...prev, [c.classKey]: e.target.value }));
                                }}
                                className={`${SELECT} ${FILLED}`}
                              >
                                <option value="">None</option>
                                {filled.map((x) => <option key={x} value={x}>{x}</option>)}
                              </select>
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <DialogFooter>
            <Button type="button" onClick={save} disabled={busy || !changed}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ClassJudgesDialog;
