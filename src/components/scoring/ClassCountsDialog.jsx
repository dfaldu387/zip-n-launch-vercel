import React, { useMemo, useState } from 'react';
import { Layers, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { saveJudgeChoices } from '@/lib/scoringJudgeSave';
import { classLabel, classList } from '@/lib/scoringJudgeSets';
import { assignCounts, cleanCount, judgeNeed, MAX_JUDGES } from '@/lib/scoringJudgeNeed';

/** Step 1 > "Set Judges per Class": how many judges each class needs. No names here. */
const ClassCountsDialog = ({ show, book, rows, onSaved, disabled }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState([]);
  const [search, setSearch] = useState('');
  const [number, setNumber] = useState('2');
  const [busy, setBusy] = useState(false);
  const classes = useMemo(() => classList(rows), [rows]);
  const shown = classes.filter((c) => classLabel(c).toLowerCase().includes(search.trim().toLowerCase()));
  const allTicked = shown.length > 0 && shown.every((c) => ticked.includes(c.classKey));
  const n = cleanCount(number);
  const data = show.project_data;
  // While "Unique number" is only picked and not saved yet, the saved numbers are not used.
  const saved = (key) => (data?.scoringJudgeDefault?.countMode === 'unique' ? judgeNeed(data, key) : data?.scoringJudgeCounts?.[key] || 0);

  const openChange = (next) => {
    setOpen(next);
    if (next) { setTicked([]); setSearch(''); }
  };
  const toggle = (key) => setTicked((t) => (t.includes(key) ? t.filter((k) => k !== key) : [...t, key]));

  const assign = async () => {
    const total = ticked.length;
    setBusy(true);
    try {
      const { linksUpdated } = await saveJudgeChoices({ show, book, onSaved, change: (d) => assignCounts(d, ticked, n) });
      toast({
        title: `${n} judge${n === 1 ? '' : 's'} set on ${total} class${total === 1 ? '' : 'es'}`,
        description: linksUpdated ? undefined : 'Judge links were not updated. Open "Judge access" to update them.',
      });
      setTicked([]);
    } catch (err) {
      toast({ title: 'Could not save', description: err.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={openChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled} title={disabled ? 'Choose "Unique number of judges per class" first' : undefined}>
          <Layers className="mr-1.5 h-4 w-4" /> Set Judges per Class
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col">
        <DialogHeader>
          <DialogTitle>Set Judges per Class</DialogTitle>
          <DialogDescription>Tick the classes, choose a number, then assign it. Names are chosen in step 2.</DialogDescription>
        </DialogHeader>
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
              <span className={`text-xs ${saved(c.classKey) ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
                {saved(c.classKey) ? `${saved(c.classKey)} judge${saved(c.classKey) === 1 ? '' : 's'}` : 'Not set'}
              </span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <label className="flex items-center gap-2 text-sm">
            # of Judges
            <Input type="number" min="1" max={MAX_JUDGES} value={number} onChange={(e) => setNumber(e.target.value)} className="h-9 w-20" />
          </label>
          <Button type="button" onClick={assign} disabled={busy || !n || ticked.length === 0}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Assign {n || ''} judge{n === 1 ? '' : 's'} to {ticked.length} class{ticked.length === 1 ? '' : 'es'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default ClassCountsDialog;
