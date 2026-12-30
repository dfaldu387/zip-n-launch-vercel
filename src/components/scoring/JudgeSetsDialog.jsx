import React, { useMemo, useState } from 'react';
import { Copy, Loader2, Pencil, Trash2 } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { knownJudges } from '@/lib/scoringClasses';
import { saveJudgeChoices } from '@/lib/scoringJudgeSave';
import { judgeNeed } from '@/lib/scoringJudgeNeed';
import { applyJudgeSet, classLabel, classList, removeJudgeSet, saveJudgeSet } from '@/lib/scoringJudgeSets';

const LETTERS = 'ABCDEFGHI';
const SELECT = 'h-8 rounded-md border bg-background px-2 text-sm';

/** Scoring Portal > "Judge Sets": make groups of judges and assign one to many classes. */
const JudgeSetsDialog = ({ show, book, rows, onSaved, disabled, addJudge = null }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(null); // the set being made or changed
  const [chosenId, setChosenId] = useState('');
  const [ticked, setTicked] = useState([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const names = useMemo(() => knownJudges([show.project_data, book?.project_data]).all, [show, book]);
  const classes = useMemo(() => classList(rows), [rows]);
  const sets = show.project_data?.scoringJudgeSets || [];
  const chosen = sets.find((s) => s.id === chosenId) || sets[0] || null;
  const shown = classes.filter((c) => classLabel(c).toLowerCase().includes(search.trim().toLowerCase()));
  const allTicked = shown.length > 0 && shown.every((c) => ticked.includes(c.classKey));

  const run = async (change, done) => {
    setBusy(true);
    try {
      const { linksUpdated } = await saveJudgeChoices({ show, book, onSaved, change });
      toast({ title: done, description: linksUpdated ? undefined : 'Judge links were not updated. Open "Judge access" to update them.' });
      return true;
    } catch (err) {
      toast({ title: 'Could not save', description: err.message, variant: 'destructive' });
      return false;
    } finally { setBusy(false); }
  };

  const saveDraft = async () => {
    const set = { ...draft, name: draft.name.trim() };
    if (await run((data) => saveJudgeSet(data, set), 'Judge set saved')) {
      setChosenId(set.id);
      setDraft(null);
    }
  };

  const apply = async () => {
    const count = ticked.length;
    if (await run((data) => applyJudgeSet(data, chosen, ticked), `"${chosen.name}" assigned to ${count} class${count === 1 ? '' : 'es'}`)) setTicked([]);
  };

  const openChange = (next) => {
    setOpen(next);
    if (next) { setDraft(null); setTicked([]); setSearch(''); }
  };

  const newSet = () => setDraft({ id: uuidv4(), name: `Set ${sets.length + 1}`, judges: [''], tiebreaker: '' });
  const setSlot = (i, name) => setDraft((d) => ({ ...d, judges: d.judges.map((s, j) => (j === i ? name : s)) }));
  const setCount = (n) => setDraft((d) => ({ ...d, judges: Array.from({ length: n }, (_, i) => d.judges[i] || '') }));
  const toggle = (key) => setTicked((t) => (t.includes(key) ? t.filter((k) => k !== key) : [...t, key]));

  return (
    <Dialog open={open} onOpenChange={openChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled} title={disabled ? 'Choose "Unique judging assignments per class" first' : undefined}><Copy className="mr-1.5 h-4 w-4" /> Judge Sets</Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>Judge Sets</DialogTitle>
          <DialogDescription>Make a set of judges, tick the classes, then assign the set to them.</DialogDescription>
        </DialogHeader>

        {names.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No judges yet. Add one with "Add judge".</p>
        ) : draft ? (
          <div className="space-y-3 overflow-y-auto">
            <div className="flex flex-wrap items-center gap-3">
              <Input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className="w-48" aria-label="Set name" />
              <label className="flex items-center gap-2 text-sm">
                Judges
                <select value={draft.judges.length} onChange={(e) => setCount(Number(e.target.value))} className={SELECT}>
                  {Array.from({ length: Math.min(names.length, 9) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-3">
              {draft.judges.map((name, i) => (
                <label key={i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Judge {LETTERS[i]}
                  <select value={name} onChange={(e) => setSlot(i, e.target.value)} className={SELECT}>
                    <option value="">Choose…</option>
                    {names.map((n) => <option key={n} value={n} disabled={n !== name && draft.judges.includes(n)}>{n}</option>)}
                  </select>
                </label>
              ))}
              {draft.judges.length > 1 && (
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Tiebreaker
                  <select value={draft.judges.includes(draft.tiebreaker) ? draft.tiebreaker : ''} onChange={(e) => setDraft((d) => ({ ...d, tiebreaker: e.target.value }))} className={SELECT}>
                    <option value="">None</option>
                    {draft.judges.filter(Boolean).map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDraft(null)}>Cancel</Button>
              <Button type="button" size="sm" onClick={saveDraft} disabled={busy || !draft.name.trim() || draft.judges.includes('')}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save set
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1.5">
              {sets.map((s) => (
                <div key={s.id} className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 ${chosen?.id === s.id ? 'border-primary bg-primary/5' : ''}`}>
                  <label className="flex flex-1 cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name="judgeSet" checked={chosen?.id === s.id} onChange={() => setChosenId(s.id)} />
                    <span className="font-medium">{s.name}</span>
                    <span className="text-muted-foreground">
                      {s.judges.map((n, i) => `${LETTERS[i]}: ${n}${n === s.tiebreaker ? ' (Tiebreaker)' : ''}`).join(', ')}
                    </span>
                  </label>
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Change ${s.name}`} onClick={() => setDraft(s)}><Pencil className="h-4 w-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive" aria-label={`Delete ${s.name}`} disabled={busy} onClick={() => run((data) => removeJudgeSet(data, s.id), 'Judge set deleted')}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={newSet}>+ New set</Button>
                {addJudge}
              </div>
            </div>

            {chosen && (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search classes, for example pleasure" aria-label="Search classes" className="min-w-0 flex-1" />
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={allTicked}
                      onChange={() => setTicked((t) => (allTicked ? t.filter((k) => !shown.some((c) => c.classKey === k)) : [...new Set([...t, ...shown.map((c) => c.classKey)])]))}
                    />
                    Select all
                  </label>
                </div>
                <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                  {shown.map((c) => (
                    <label key={c.classKey} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm even:bg-muted/50">
                      <input type="checkbox" checked={ticked.includes(c.classKey)} onChange={() => toggle(c.classKey)} />
                      <span className="flex-1 font-medium">{classLabel(c)}</span>
                      <span className="text-xs text-muted-foreground">
                        {judgeNeed(show.project_data, c.classKey) > 0 && <b className="mr-2 text-foreground">Needs {judgeNeed(show.project_data, c.classKey)}</b>}
                        {c.judges.join(', ') || 'No judge'}
                      </span>
                    </label>
                  ))}
                </div>
                <Button type="button" onClick={apply} disabled={busy || ticked.length === 0}>
                  {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Assign "{chosen.name}" to {ticked.length} class{ticked.length === 1 ? '' : 'es'}
                </Button>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default JudgeSetsDialog;
