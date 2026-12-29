import React, { useEffect, useMemo, useState } from 'react';
import { Gavel, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { knownJudges } from '@/lib/scoringClasses';
import { saveJudgeChoices } from '@/lib/scoringJudgeSave';

const LETTERS = 'ABCDEFGHI';
const SELECT = 'h-9 rounded-lg border bg-background px-2 text-sm text-foreground';

const draftOf = (saved) => ({
  count: saved?.count || 0,
  mode: saved?.mode || 'same',
  judges: saved?.judges || [],
  tiebreaker: saved?.tiebreaker || '',
});

/**
 * Scoring Portal judge bar: the number of judges for the whole show, and either the same judges
 * for every class or different judges per class. Classes set by hand keep their own judges.
 */
const JudgeBar = ({ show, book, onSaved, children }) => {
  const { toast } = useToast();
  const saved = show.project_data?.scoringJudgeDefault;
  const [draft, setDraft] = useState(() => draftOf(saved));
  const [busy, setBusy] = useState(false);
  const savedText = JSON.stringify(draftOf(saved));
  useEffect(() => { setDraft(JSON.parse(savedText)); }, [savedText]);

  const names = useMemo(() => knownJudges([show.project_data, book?.project_data]).all, [show, book]);
  const byHand = Object.keys(show.project_data?.scoringJudges || {}).length;
  const { count, mode } = draft;
  const same = mode === 'same' && count > 0;
  const slots = Array.from({ length: count }, (_, i) => draft.judges[i] || '');
  const tooMany = same && count > names.length;
  const unfinished = same && slots.includes('');
  const dirty = JSON.stringify(draft) !== savedText;

  const setCount = (n) => setDraft((d) => {
    // Fill the names by itself when the number matches the list.
    const judges = n === names.length ? [...new Set([...d.judges.filter(Boolean), ...names])].slice(0, n) : d.judges.slice(0, n);
    return { ...d, count: n, judges, tiebreaker: n > 1 && judges.includes(d.tiebreaker) ? d.tiebreaker : '' };
  });
  const setJudge = (i, name) => setDraft((d) => {
    const judges = slots.map((s, j) => (j === i ? name : s));
    return { ...d, judges, tiebreaker: judges.includes(d.tiebreaker) ? d.tiebreaker : '' };
  });

  const save = async () => {
    setBusy(true);
    try {
      const value = count === 0 ? null : {
        count,
        mode,
        judges: mode === 'same' ? slots : [],
        tiebreaker: mode === 'same' && count > 1 ? draft.tiebreaker : '',
      };
      const { linksUpdated } = await saveJudgeChoices({
        show, book, onSaved, change: (data) => ({ ...data, scoringJudgeDefault: value }),
      });
      toast({
        title: 'Show judges saved',
        description: linksUpdated ? undefined : 'Judge links were not updated. Open "Judge access" to update them.',
      });
    } catch (err) {
      toast({ title: 'Could not save the judges', description: err.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  return (
    <div className="mb-3 space-y-2 rounded-xl border bg-muted/40 p-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <span className="flex items-center gap-1.5 font-semibold"><Gavel className="h-4 w-4" /> Judges</span>
        <label className="flex items-center gap-2">
          Judges per class
          <select value={count} onChange={(e) => setCount(Number(e.target.value))} className={SELECT}>
            <option value={0}>Not set</option>
            {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {count > 0 && [['same', 'Same judges for all classes'], ['unique', 'Different judges per class']].map(([value, label]) => (
          <label key={value} className="flex cursor-pointer items-center gap-1.5">
            <input type="radio" name="judgeMode" checked={mode === value} onChange={() => setDraft((d) => ({ ...d, mode: value }))} />
            {label}
          </label>
        ))}
        <span className="ml-auto flex flex-wrap items-center gap-2">{children}</span>
      </div>

      {same && !tooMany && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          {slots.map((name, i) => (
            <label key={i} className="flex items-center gap-1.5">
              Judge {LETTERS[i]}
              <select value={name} onChange={(e) => setJudge(i, e.target.value)} className={SELECT}>
                <option value="">Choose…</option>
                {names.map((n) => <option key={n} value={n} disabled={n !== name && slots.includes(n)}>{n}</option>)}
              </select>
            </label>
          ))}
          {count > 1 && (
            <label className="flex items-center gap-1.5">
              Tiebreaker
              <select value={draft.tiebreaker} onChange={(e) => setDraft((d) => ({ ...d, tiebreaker: e.target.value }))} className={SELECT}>
                <option value="">None</option>
                {slots.filter(Boolean).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          )}
        </div>
      )}

      {tooMany && (
        <p className="text-sm text-destructive">
          You have {names.length} judge{names.length === 1 ? '' : 's'}. Add more with "Add judge", or choose a smaller number.
        </p>
      )}

      {(dirty || byHand > 0) && (
        <div className="flex flex-wrap items-center gap-3">
          {dirty && (
            <Button type="button" size="sm" onClick={save} disabled={busy || tooMany || unfinished}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Save for the whole show
            </Button>
          )}
          {dirty && unfinished && !tooMany && <span className="text-xs text-destructive">Choose a name for every judge.</span>}
          {byHand > 0 && (
            <span className="text-xs text-muted-foreground">
              {byHand} class{byHand === 1 ? '' : 'es'} set by hand keep{byHand === 1 ? 's its' : ' their'} own judges.
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export default JudgeBar;
