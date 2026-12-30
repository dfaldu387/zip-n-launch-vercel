import React, { useEffect, useMemo, useState } from 'react';
import { Check, Gavel, HelpCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import AddJudgeDialog from '@/components/scoring/AddJudgeDialog';
import ClassCountsDialog from '@/components/scoring/ClassCountsDialog';
import ClassJudgesDialog from '@/components/scoring/ClassJudgesDialog';
import JudgeSetsDialog from '@/components/scoring/JudgeSetsDialog';
import { knownJudges } from '@/lib/scoringClasses';
import { saveJudgeChoices } from '@/lib/scoringJudgeSave';
import { cleanCount, MAX_JUDGES, saveNumber, saveWho } from '@/lib/scoringJudgeNeed';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SELECT = 'h-9 rounded-lg border bg-background px-2 text-sm text-foreground';

const numberOf = (saved) => ({ count: saved?.count || 0, countMode: saved?.countMode || 'same' });
const whoOf = (saved) => ({ mode: saved?.mode || 'unique', judges: saved?.judges || [], tiebreaker: saved?.tiebreaker || '' });

const Radio = ({ name, checked, onChange, disabled, title, children }) => (
  <label className={`flex items-center gap-1.5 ${disabled ? 'opacity-50' : 'cursor-pointer'}`} title={title}>
    <input type="radio" name={name} checked={checked} onChange={onChange} disabled={disabled} />
    {children}
  </label>
);

const Step = ({ number, title, text, children }) => (
  <div className="rounded-xl border bg-background">
    <div className="flex flex-wrap items-center gap-2 rounded-t-xl bg-primary/5 px-3 py-2">
      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">{number}</span>
      <span className="text-sm font-semibold">{title}</span>
      <span className="text-xs text-muted-foreground">{text}</span>
    </div>
    <div className="space-y-2 p-3 text-sm">{children}</div>
  </div>
);

/**
 * "Judging Configuration": step 1 is how many judges score each class, step 2 is who they are.
 * Each step has its own Save. focusKey opens the assignment window on one class.
 */
const JudgeBar = ({ show, book, rows, onSaved, onJudgeAdded, focusKey, onFocusDone }) => {
  const { toast } = useToast();
  const saved = show.project_data?.scoringJudgeDefault;
  const savedNumber = JSON.stringify(numberOf(saved));
  const savedWho = JSON.stringify(whoOf(saved));
  const [number, setNumber] = useState(() => numberOf(saved));
  const [who, setWho] = useState(() => whoOf(saved));
  const [busy, setBusy] = useState('');
  const [help, setHelp] = useState(false);
  useEffect(() => { setNumber(JSON.parse(savedNumber)); }, [savedNumber]);
  useEffect(() => { setWho(JSON.parse(savedWho)); }, [savedWho]);

  const names = useMemo(() => knownJudges([show.project_data, book?.project_data]).all, [show, book]);
  const byHand = Object.keys(show.project_data?.scoringJudges || {}).length;
  const uniqueNumber = number.countMode === 'unique';
  // Classes with different numbers of judges cannot all have the same judges.
  const mode = uniqueNumber ? 'unique' : who.mode;
  const same = mode === 'same';
  const count = number.count;
  const slots = Array.from({ length: count }, (_, i) => who.judges[i] || '');
  const numberDirty = JSON.stringify(number) !== savedNumber;
  const whoDirty = JSON.stringify(who) !== savedWho;
  const tooMany = same && count > names.length;
  const unfinished = same && (count === 0 || slots.includes(''));

  const save = async (part, change, done) => {
    setBusy(part);
    try {
      const { linksUpdated } = await saveJudgeChoices({ show, book, onSaved, change });
      toast({ title: done, description: linksUpdated ? undefined : 'Judge links were not updated. Open "Judge access" to update them.' });
    } catch (err) {
      toast({ title: 'Could not save the judges', description: err.message, variant: 'destructive' });
    } finally { setBusy(''); }
  };
  const setJudge = (i, name) => setWho((d) => {
    const judges = slots.map((s, j) => (j === i ? name : s));
    return { ...d, judges, tiebreaker: judges.includes(d.tiebreaker) ? d.tiebreaker : '' };
  });

  const addJudge = <AddJudgeDialog show={show} rows={rows} onAdded={onJudgeAdded} />;

  return (
    <div className="mb-3 space-y-2 rounded-xl border bg-muted/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Gavel className="h-4 w-4" />
        <span className="font-semibold">Judging Configuration</span>
        <span className="text-xs text-muted-foreground">Set the number of judges and judging assignments for your show.</span>
        <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => setHelp((h) => !h)} aria-expanded={help}>
          <HelpCircle className="mr-1.5 h-4 w-4" /> Help
        </Button>
      </div>
      {help && (
        <div className="rounded-lg border bg-background p-3 text-xs text-muted-foreground">
          <p><b className="text-foreground">Step 1:</b> choose how many judges score each class. Use one number for all classes, or a different number per class.</p>
          <p><b className="text-foreground">Step 2:</b> choose who those judges are. Use the same judges for the whole show, or choose them class by class (one at a time, or with Judge Sets).</p>
        </div>
      )}

      <Step number="1" title="Number of Judges per Class" text="Define how many judges will be used for each class.">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <label className={`flex items-center gap-2 ${uniqueNumber ? 'opacity-50' : ''}`}>
            # of Judges
            <Input type="number" min="0" max={MAX_JUDGES} value={count || ''} disabled={uniqueNumber} placeholder="-" className="h-9 w-20"
              onChange={(e) => setNumber((d) => ({ ...d, count: cleanCount(e.target.value) }))} />
          </label>
          <Radio name="judgeCountMode" checked={!uniqueNumber} onChange={() => setNumber((d) => ({ ...d, countMode: 'same' }))}>Same number of judges for all classes</Radio>
          <Radio name="judgeCountMode" checked={uniqueNumber} onChange={() => setNumber((d) => ({ ...d, countMode: 'unique' }))}>Unique number of judges per class</Radio>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <ClassCountsDialog show={show} book={book} rows={rows} onSaved={onSaved} disabled={!uniqueNumber} />
            <Button type="button" size="sm" disabled={!!busy || !numberDirty}
              onClick={() => save('number', (d) => saveNumber(d, number), 'Number of judges saved')}>
              {busy === 'number' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />} Save Number of Judges
            </Button>
          </span>
        </div>
      </Step>

      <Step number="2" title="Judging Assignments" text="Assign which judges will judge each class.">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Radio name="judgeMode" checked={same} disabled={uniqueNumber} title={uniqueNumber ? 'Needs the same number of judges for all classes (step 1)' : undefined}
            onChange={() => setWho((d) => ({ ...d, mode: 'same' }))}>Same judging assignments throughout show</Radio>
          <Radio name="judgeMode" checked={!same} onChange={() => setWho((d) => ({ ...d, mode: 'unique' }))}>Unique judging assignments per class</Radio>
          <span className="ml-auto flex flex-wrap items-center gap-2">
            <JudgeSetsDialog show={show} book={book} rows={rows} onSaved={onSaved} disabled={same} addJudge={addJudge} />
            <ClassJudgesDialog show={show} book={book} rows={rows} onSaved={onSaved} disabled={same} focusKey={focusKey} onFocusDone={onFocusDone} addJudge={addJudge} />
            {addJudge}
            <Button type="button" size="sm" disabled={!!busy || !whoDirty || numberDirty || tooMany || unfinished}
              onClick={() => save('who', (d) => saveWho(d, { ...who, mode, judges: same ? slots : [] }), 'Judging assignments saved')}>
              {busy === 'who' ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />} Save Judging Assignments
            </Button>
          </span>
        </div>

        {same && count === 0 && <p className="text-xs text-amber-700">Set the number of judges first (step 1).</p>}
        {same && count > 0 && !tooMany && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {slots.map((name, i) => (
              <label key={i} className="flex items-center gap-1.5">
                Judge {LETTERS[i]}
                <select value={name} onChange={(e) => setJudge(i, e.target.value)} className={name ? `${SELECT} font-semibold` : `${SELECT} border-dashed border-amber-500 bg-amber-50`}>
                  <option value="">Choose…</option>
                  {names.map((n) => <option key={n} value={n} disabled={n !== name && slots.includes(n)}>{n}</option>)}
                </select>
              </label>
            ))}
            {count > 1 && (
              <label className="flex items-center gap-1.5">
                Tiebreaker
                <select value={who.tiebreaker} onChange={(e) => setWho((d) => ({ ...d, tiebreaker: e.target.value }))} className={SELECT}>
                  <option value="">None</option>
                  {slots.filter(Boolean).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            )}
          </div>
        )}
        {tooMany && <p className="text-xs text-destructive">You have {names.length} judge{names.length === 1 ? '' : 's'}. Add more with "Add judge", or choose a smaller number.</p>}
        {whoDirty && numberDirty && <p className="text-xs text-destructive">Save the number of judges first (step 1).</p>}
        {byHand > 0 && (
          <p className="text-xs text-muted-foreground">{byHand} class{byHand === 1 ? '' : 'es'} set by hand keep{byHand === 1 ? 's its' : ' their'} own judges.</p>
        )}
      </Step>
    </div>
  );
};

export default JudgeBar;
