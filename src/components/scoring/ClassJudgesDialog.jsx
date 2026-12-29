import React, { useMemo, useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { loadScoredKeys } from '@/hooks/useShowScoringClasses';
import { judgeChoices, knownJudges, tiebreakerOf } from '@/lib/scoringClasses';
import { saveJudgeChoices } from '@/lib/scoringJudgeSave';
import { classLabel, classList } from '@/lib/scoringJudgeSets';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SELECT = 'h-8 rounded-md border bg-background px-2 text-sm disabled:opacity-60';

/** Scoring Portal > "Judges per class": how many judges score each class, and who. */
const ClassJudgesDialog = ({ show, book, rows, onSaved }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [scored, setScored] = useState(null);
  const [edits, setEdits] = useState({}); // classKey -> names by slot ('' = not chosen), [] = automatic
  const [tieEdits, setTieEdits] = useState({}); // classKey -> tiebreaker judge, '' = none
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const known = useMemo(() => knownJudges([show.project_data, book?.project_data]), [show, book]);
  const classes = useMemo(() => classList(rows), [rows]);
  const picked = show.project_data?.scoringJudges || {};
  const showWide = show.project_data?.scoringJudgeDefault;
  const shown = classes.filter((c) => classLabel(c).toLowerCase().includes(search.trim().toLowerCase()));
  const unfinished = Object.values(edits).some((slots) => slots.includes(''));
  const changed = new Set([...Object.keys(edits), ...Object.keys(tieEdits)]).size;

  const openChange = async (next) => {
    setOpen(next);
    if (!next) return;
    setEdits({});
    setTieEdits({});
    setSearch('');
    setScored(null);
    const keys = await loadScoredKeys(show.id);
    if (keys) setScored(keys);
    else {
      setOpen(false);
      toast({ title: 'Could not check saved scores', description: 'Please try again.', variant: 'destructive' });
    }
  };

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
            if (slots.length) scoringJudges[classKey] = slots;
            else delete scoringJudges[classKey];
          });
          Object.entries(tieEdits).forEach(([classKey, name]) => { scoringTiebreakers[classKey] = name; });
          // A tiebreaker must be one of the class's judges, and needs at least two of them.
          Object.keys(scoringTiebreakers).forEach((classKey) => {
            const slots = scoringJudges[classKey] || [];
            if (slots.length < 2 || !slots.includes(scoringTiebreakers[classKey])) delete scoringTiebreakers[classKey];
          });
          return { ...data, scoringJudges, scoringTiebreakers };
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
    <Dialog open={open} onOpenChange={openChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Users className="mr-1.5 h-4 w-4" /> Judges per class
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>Judges per class</DialogTitle>
          <DialogDescription>Choose how many judges score each class, then who is judge A, B, C and who breaks ties. A judge who already scored a class stays on it.</DialogDescription>
        </DialogHeader>
        {!scored ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        ) : known.all.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No judges yet. Add one with "Add judge".</p>
        ) : (
          <>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search classes" aria-label="Search classes" />
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
              {shown.map((c) => {
                const choices = judgeChoices(known, c.associationId);
                const slots = edits[c.classKey] ?? (picked[c.classKey] ? c.judges : []);
                const locked = c.judges.filter((n) => scored.has(c.classKey + n));
                const count = slots.length;
                const tie = tieEdits[c.classKey] ?? tiebreakerOf(show.project_data, c.classKey);
                // A class that follows the show-wide judges can still have its own tiebreaker.
                const following = count === 0 && showWide?.mode === 'same' && c.judges.length > 1;
                const setSlots = (next) => setEdits((prev) => ({ ...prev, [c.classKey]: next }));
                const setCount = (n) => {
                  if (n === 0) return setSlots([]);
                  // Judges with scores first, then what was chosen; fill all when the numbers match.
                  const keep = [...new Set([...locked, ...slots.filter(Boolean)])].slice(0, n);
                  const rest = n === choices.length ? choices.filter((x) => !keep.includes(x)) : [];
                  return setSlots(Array.from({ length: n }, (_, i) => [...keep, ...rest][i] || ''));
                };
                return (
                  <div key={c.classKey} className="rounded-lg border px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">{classLabel(c)}</span>
                      <select value={count} onChange={(e) => setCount(Number(e.target.value))} className={SELECT} aria-label={`Number of judges for ${classLabel(c)}`}>
                        <option value={0} disabled={locked.length > 0 && count > 0}>{showWide ? 'Show setting' : 'Automatic'} ({c.judges.length})</option>
                        {Array.from({ length: Math.max(choices.length, count) }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={n} disabled={n < locked.length}>{n} judge{n === 1 ? '' : 's'}</option>
                        ))}
                      </select>
                    </div>
                    {following && (
                      <label className="mt-2 flex w-fit items-center gap-1.5 text-xs text-muted-foreground">
                        Tiebreaker
                        <select
                          value={tie}
                          onChange={(e) => {
                            setSlots(c.judges.filter(Boolean));
                            setTieEdits((prev) => ({ ...prev, [c.classKey]: e.target.value }));
                          }}
                          className={SELECT}
                        >
                          <option value="">None</option>
                          {c.judges.filter(Boolean).map((n) => <option key={n} value={n}>{n}</option>)}
                        </select>
                      </label>
                    )}
                    {count === 0 && showWide?.mode === 'unique' && (
                      <p className="mt-1 text-xs text-amber-700">Choose {showWide.count} judge{showWide.count === 1 ? '' : 's'}.</p>
                    )}
                    {count > 0 && (
                      <div className="mt-2 flex flex-wrap gap-3">
                        {slots.map((name, i) => (
                          <label key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            Judge {LETTERS[i] || i + 1}
                            <select
                              value={name}
                              disabled={locked.includes(name)}
                              onChange={(e) => setSlots(slots.map((s, j) => (j === i ? e.target.value : s)))}
                              className={SELECT}
                            >
                              <option value="">Choose…</option>
                              {[...new Set([...choices, ...slots.filter(Boolean)])].map((n) => (
                                <option key={n} value={n} disabled={n !== name && slots.includes(n)}>{n}</option>
                              ))}
                            </select>
                          </label>
                        ))}
                        {count > 1 && (
                          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            Tiebreaker
                            <select
                              value={slots.includes(tie) ? tie : ''}
                              onChange={(e) => setTieEdits((prev) => ({ ...prev, [c.classKey]: e.target.value }))}
                              className={SELECT}
                            >
                              <option value="">None</option>
                              {slots.filter(Boolean).map((n) => <option key={n} value={n}>{n}</option>)}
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
        <DialogFooter className="items-center gap-2">
          {unfinished && <span className="text-xs text-destructive">Choose a name in every empty judge box.</span>}
          <Button type="button" onClick={save} disabled={busy || !changed || unfinished}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ClassJudgesDialog;
