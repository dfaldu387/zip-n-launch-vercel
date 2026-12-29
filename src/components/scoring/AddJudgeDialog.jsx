import React, { useState } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { isEmail } from '@/lib/scoringJudgeLinks';
import { addJudgeToShow, isAddJudgeLocked, judgeAssocOptions } from '@/lib/scoringAddJudge';

const EMPTY = { name: '', email: '', phone: '', assoc: '' };

/** Scoring Portal > "Add judge": name and email are enough; pay is filled later in Budgeting. */
const AddJudgeDialog = ({ show, rows, onAdded }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const options = judgeAssocOptions(show.project_data);
  const assoc = form.assoc || options[0];
  const name = form.name.trim();
  const assocText = assoc === 'default' ? 'the show' : assoc;
  const already = !!name && rows.some((r) => (r.judgeName || '').toLowerCase() === name.toLowerCase()
    && (assoc === 'default' || !r.associationId || r.associationId === assoc.toUpperCase()));
  const locked = isAddJudgeLocked(show.project_data);
  const set = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      // Read the show again first, so nothing saved elsewhere since the page opened is lost.
      const { data: latest, error: readError } = await supabase.from('projects').select('project_data').eq('id', show.id).single();
      if (readError) throw readError;
      if (isAddJudgeLocked(latest.project_data)) throw new Error('The budget of this show is locked.');
      const { data } = addJudgeToShow(latest.project_data, { ...form, assoc }, uuidv4());
      const { data: saved, error } = await supabase.from('projects').update({ project_data: data }).eq('id', show.id).select('id');
      if (error) throw error;
      if (!saved?.length) throw new Error('You do not have permission to change this show.');
      onAdded({ ...show, project_data: data });
      toast({ title: 'Judge added', description: `${name} is now a judge for ${assocText}.` });
      setForm(EMPTY);
      setOpen(false);
    } catch (err) {
      toast({ title: 'Could not add the judge', description: err.message, variant: 'destructive' });
    } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={locked} title={locked ? 'The budget of this show is locked' : undefined}>
          <UserPlus className="mr-1.5 h-4 w-4" /> Add judge
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add judge</DialogTitle>
          <DialogDescription>Also listed in Employee Budgeting and Show Structure. Pay can be filled in later.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="judgeName">Name</Label>
            <Input id="judgeName" value={form.name} onChange={set('name')} autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="judgeEmail">Email</Label>
            <Input id="judgeEmail" type="email" value={form.email} onChange={set('email')} autoComplete="off" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="judgePhone">Phone (optional)</Label>
            <Input id="judgePhone" type="tel" value={form.phone} onChange={set('phone')} autoComplete="off" />
          </div>
          {options.length > 1 && (
            <div className="space-y-1">
              <Label htmlFor="judgeAssoc">Association</Label>
              <select id="judgeAssoc" value={assoc} onChange={set('assoc')} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                {options.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {already
              ? `${name} is already a judge for ${assocText}.`
              : show.project_data?.scoringJudgeDefault?.mode === 'same'
                ? 'You use the same judges for all classes. Add the judge, then choose them in the Judges bar.'
                : `The judge gets a score sheet for every class of ${assocText} where you have not picked judges, including classes already judged.`}
          </p>
          <Button type="submit" className="w-full" disabled={busy || !name || !isEmail(form.email) || already}>
            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />} Add judge
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AddJudgeDialog;
