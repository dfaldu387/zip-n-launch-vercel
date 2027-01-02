import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Loader2, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import OverallSettingsCard from '@/components/results/OverallSettingsCard';
import { supabase } from '@/lib/supabaseClient';
import { updateProjectData } from '@/lib/updateProjectData';
import { isWizardReadOnly } from '@/lib/moduleStatusService';
import { overallClasses, overallProgress } from '@/lib/overallStatus';
import { includedJudges, ownSettings, readSettings, resolveSettings, saveClassSettings, settingsProblem } from '@/lib/overallResults';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Scoring Portal > "Configuring Overall Results". Step 1: choose classes. Step 2: fill in the
 * settings and save them to those classes. `open` comes from the button at the top; `editKey` opens
 * step 2 for one class.
 */
const OverallSetupPanel = ({ showId, show, setShow, rows, open, editKey, onEditDone }) => {
  const { toast } = useToast();
  const [step, setStep] = useState(1);
  const [ticked, setTicked] = useState([]);
  const [search, setSearch] = useState('');
  const [discipline, setDiscipline] = useState('');
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const data = show.project_data;

  // A class's own settings are also saved on another tab, so read again when coming back here.
  const load = useCallback(async () => {
    const { data: row } = await supabase.from('projects').select('project_data').eq('id', showId).single();
    const next = row?.project_data;
    if (next) setShow((s) => (s && JSON.stringify(s.project_data) !== JSON.stringify(next) ? { ...s, project_data: next } : s));
  }, [showId, setShow]);
  // Also while closed: the button and the "Result config" column show the same settings.
  useEffect(() => {
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [load]);
  useEffect(() => { if (open) load(); }, [open, load]);
  useEffect(() => {
    if (!editKey) return;
    setTicked([editKey]);
    setDraft(null);
    setStep(2);
    onEditDone();
  }, [editKey, onEditDone]);

  // Every class of the show, on the schedule or not.
  const classes = useMemo(() => overallClasses(data, rows), [data, rows]);

  if (!open) return null;

  // Overall results need two or more judges.
  const eligible = classes.filter((c) => c.judges > 1);
  const disciplines = [...new Set(classes.map((c) => c.discipline))].sort();
  const shown = classes.filter((c) => (!discipline || c.discipline === discipline)
    && c.label.toLowerCase().includes(search.trim().toLowerCase()));
  const tickable = shown.filter((c) => c.judges > 1);
  const allTicked = tickable.length > 0 && tickable.every((c) => ticked.includes(c.classKey));
  const chosen = eligible.filter((c) => ticked.includes(c.classKey));
  const { ready } = overallProgress(classes);

  // Start from what the chosen classes already share, else from the show or starting settings.
  const theirs = chosen.map((c) => JSON.stringify(c.settings));
  const base = theirs.length && theirs.every((s) => s === theirs[0]) ? JSON.parse(theirs[0]) : resolveSettings(data).settings;
  const form = draft || base;
  const settings = readSettings(form);
  const mostJudges = Math.max(2, ...chosen.map((c) => c.judges));
  const judgeNames = Array.from({ length: mostJudges }, (_, i) => (chosen.length === 1 && chosen[0].judgeNames[i]) || `Judge ${LETTERS[i]}`);
  const locked = isWizardReadOnly(data, 'results');
  const noJudge = !includedJudges(mostJudges, settings).some(Boolean);
  const unfit = chosen.filter((c) => settingsProblem(Array.from({ length: c.judges }, () => ({ results: [] })), settings));

  const toggle = (key) => setTicked((t) => (t.includes(key) ? t.filter((k) => k !== key) : [...t, key]));
  const toggleAll = () => {
    const keys = tickable.map((c) => c.classKey);
    setTicked((t) => (allTicked ? t.filter((k) => !keys.includes(k)) : [...new Set([...t, ...keys])]));
  };
  const back = () => { setStep(1); setDraft(null); };
  const openClass = (c) => window.open(`/horse-show-manager/results-management/${showId}/overall?key=${encodeURIComponent(c.itemId || c.classKey)}`, '_blank', 'noopener');

  const save = async () => {
    setSaving(true);
    try {
      const next = await updateProjectData(supabase, showId, (now) => {
        if (isWizardReadOnly(now, 'results')) throw new Error('Results Entry has been locked. Refresh the page.');
        return saveClassSettings(now, chosen, settings);
      });
      setShow((s) => ({ ...s, project_data: next }));
      toast({ title: `Saved for ${chosen.length} class${chosen.length === 1 ? '' : 'es'}` });
      setTicked([]);
      back();
    } catch (e) {
      toast({ title: 'Could not save the settings', description: e.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const footer = (
    <div className="space-y-2">
      <Button type="button" className="w-full" onClick={save} disabled={saving || locked || noJudge || unfit.length > 0 || chosen.length === 0}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Save for {chosen.length} class{chosen.length === 1 ? '' : 'es'}
      </Button>
      {(locked || noJudge || unfit.length > 0) && (
        <p className="text-xs text-destructive">
          {locked ? 'Results Entry is locked.' : noJudge ? 'Choose at least one judge.'
            : `Too few judges for this judge choice: ${unfit.map((c) => c.label).slice(0, 3).join(', ')}${unfit.length > 3 ? ` and ${unfit.length - 3} more` : ''}.`}
        </p>
      )}
    </div>
  );

  return (
    <div className="mb-4 rounded-xl border bg-muted/30">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm font-medium">
        <Trophy className="h-4 w-4" /> Configuring Overall Results
        <span className="text-xs font-normal text-muted-foreground">How the judges&apos; results become one final result</span>
        <span className="ml-auto text-xs font-normal text-muted-foreground">{ready} of {eligible.length} classes ready</span>
      </div>

      {step === 1 ? (
        <div className="space-y-3 border-t p-3 text-sm">
          <h3 className="font-semibold">Step 1: choose the classes</h3>
          <div className="flex flex-wrap items-center gap-3">
            <select className="h-10 max-w-full rounded-lg border bg-background px-2 text-sm" aria-label="Discipline" value={discipline} onChange={(e) => setDiscipline(e.target.value)}>
              <option value="">All disciplines</option>
              {disciplines.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search classes, for example pleasure" aria-label="Search classes" className="min-w-0 flex-1" />
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={allTicked} disabled={tickable.length === 0} onChange={toggleAll} />
              Select all
            </label>
          </div>
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {shown.map((c) => {
              const own = !!ownSettings(data, c.classKey, c.itemId);
              return (
                <li key={c.classKey} className="flex flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-1.5">
                  <label className={`flex min-w-0 flex-1 items-center gap-2 ${c.judges > 1 ? 'cursor-pointer' : 'opacity-60'}`}>
                    <input type="checkbox" checked={c.judges > 1 && ticked.includes(c.classKey)} disabled={c.judges < 2} onChange={() => toggle(c.classKey)} />
                    <span className="font-medium">{c.label}</span>
                  </label>
                  {c.judges < 2 ? (
                    <span className="text-xs text-muted-foreground">Needs 2 or more judges</span>
                  ) : c.state !== 'ready' ? (
                    <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">{c.state === 'none' ? 'Not configured' : 'No tiebreaker judge'}</span>
                  ) : (
                    <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs font-medium text-green-800">{own ? 'Configured' : 'Show setting'}</span>
                  )}
                  {c.judges > 1 && <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => openClass(c)}>Preview</Button>}
                </li>
              );
            })}
            {shown.length === 0 && <li className="py-4 text-center text-muted-foreground">No classes match.</li>}
          </ul>
          <div className="flex justify-end">
            <Button type="button" onClick={() => setStep(2)} disabled={chosen.length === 0}>
              Next: {chosen.length} class{chosen.length === 1 ? '' : 'es'} <ArrowRight className="ml-1.5 h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 border-t p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={back}><ArrowLeft className="mr-1.5 h-4 w-4" /> Back</Button>
            <h3 className="font-semibold">Step 2: settings for {chosen.length} class{chosen.length === 1 ? '' : 'es'}</h3>
          </div>
          <div className="grid items-start gap-3 lg:grid-cols-[360px_minmax(0,1fr)]">
            <OverallSettingsCard settings={form} judgeNames={judgeNames} onChange={(patch) => setDraft((d) => ({ ...(d || base), ...patch }))} footer={footer} />
            <ul className="max-h-80 divide-y overflow-y-auto rounded-lg border bg-background">
              {chosen.map((c) => <li key={c.classKey} className="px-3 py-1.5">{c.label}</li>)}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};

export default OverallSetupPanel;
