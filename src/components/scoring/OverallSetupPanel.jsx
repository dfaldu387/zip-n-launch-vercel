import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import OverallSettingsCard from '@/components/results/OverallSettingsCard';
import { supabase } from '@/lib/supabaseClient';
import { updateProjectData } from '@/lib/updateProjectData';
import { isWizardReadOnly } from '@/lib/moduleStatusService';
import { judgeLinesByClass, classKeyOf } from '@/lib/resultsJudges';
import { getScheduledClasses } from '@/lib/resultsUtils';
import { includedJudges, readSettings, resolveSettings } from '@/lib/overallResults';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Scoring Portal > "Configuring Overall Results": one setting for every class of the show. A class
 * can have its own, set on its Overall Results page. `open` comes from the button at the top.
 */
const OverallSetupPanel = ({ showId, show, setShow, rows, open }) => {
  const { toast } = useToast();
  const [latest, setLatest] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pick, setPick] = useState('');
  const data = latest || show.project_data;

  // A class's own settings are saved on another tab, so read again when coming back here.
  const load = useCallback(async () => {
    const { data: row } = await supabase.from('projects').select('project_data').eq('id', showId).single();
    if (row) setLatest(row.project_data || {});
  }, [showId]);
  useEffect(() => {
    if (!open) return undefined;
    load();
    window.addEventListener('focus', load);
    return () => window.removeEventListener('focus', load);
  }, [open, load]);

  // Classes with two or more judges: the only ones that have overall results.
  const { classes, mostJudges } = useMemo(() => {
    const lines = judgeLinesByClass(rows);
    let most = 2;
    const list = getScheduledClasses(data || {}).flatMap((sc) => {
      const perClass = {};
      (lines[sc.itemId] || []).forEach((l) => { perClass[classKeyOf(l.row)] = (perClass[classKeyOf(l.row)] || 0) + 1; });
      const n = Math.max(0, ...Object.values(perClass));
      most = Math.max(most, n);
      return n > 1 ? [{ id: sc.itemId, name: `${sc.classNumber != null ? `#${sc.classNumber} ` : ''}${sc.className}` }] : [];
    });
    return { classes: list, mostJudges: most };
  }, [rows, data]);

  if (!open) return null;

  const base = resolveSettings(data, null).settings;
  const form = draft || base;
  const settings = readSettings(form);
  const saved = !!data?.overallResultsDefault;
  const locked = isWizardReadOnly(data, 'results');
  const own = classes.filter((c) => data?.overallResults?.[c.id]);
  const noJudge = !includedJudges(mostJudges, settings).some(Boolean);

  const write = async (change, done) => {
    setSaving(true);
    try {
      const next = await updateProjectData(supabase, showId, (now) => {
        if (isWizardReadOnly(now, 'results')) throw new Error('Results Entry has been locked. Refresh the page.');
        return change(now);
      });
      setLatest(next);
      setShow((s) => ({ ...s, project_data: next }));
      toast({ title: done });
      return true;
    } catch (e) {
      toast({ title: 'Could not save the settings', description: e.message, variant: 'destructive' });
      return false;
    } finally {
      setSaving(false);
    }
  };
  const saveForAll = async () => {
    if (await write((now) => ({ ...now, overallResultsDefault: settings }), 'Saved for all classes')) setDraft(null);
  };
  const useShowSetting = (id) => write((now) => {
    const { [id]: _old, ...others } = now.overallResults || {};
    return { ...now, overallResults: others };
  }, 'This class now uses the show setting');
  const openClass = (id) => window.open(`/horse-show-manager/results-management/${showId}/overall?key=${encodeURIComponent(id)}`, '_blank', 'noopener');

  const footer = (
    <div className="space-y-2">
      <Button type="button" className="w-full" onClick={saveForAll} disabled={saving || locked || noJudge || (saved && !draft)}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Save for all classes
      </Button>
      <p className="text-xs text-muted-foreground">
        {locked ? 'Results Entry is locked.' : noJudge ? 'Choose at least one judge.' : draft ? 'Changes are not saved yet.' : saved ? 'Saved for all classes.' : 'Not saved yet. These are the starting settings.'}
      </p>
    </div>
  );

  return (
    <div className="mb-4 rounded-xl border bg-muted/30">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm font-medium">
        <Trophy className="h-4 w-4" /> Configuring Overall Results
        <span className="text-xs font-normal text-muted-foreground">How the judges&apos; results become one final result</span>
      </div>
      <div className="grid items-start gap-3 border-t p-3 lg:grid-cols-[360px_minmax(0,1fr)]">
        <OverallSettingsCard
          settings={form}
          judgeNames={Array.from({ length: mostJudges }, (_, i) => `Judge ${LETTERS[i]}`)}
          onChange={(patch) => setDraft((d) => ({ ...(d || base), ...patch }))}
          footer={footer}
        />
        <div className="space-y-4 rounded-lg border bg-background p-4 text-sm">
          <p>
            <b>{classes.length - own.length}</b> of {classes.length} class{classes.length === 1 ? '' : 'es'} with two or more judges use this setting.
          </p>
          <div className="space-y-2">
            <h3 className="font-semibold">Different setting for one class</h3>
            <div className="flex flex-wrap gap-2">
              <select className="h-9 min-w-0 max-w-full flex-1 rounded-lg border bg-background px-2 text-sm" aria-label="Class" value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose a class…</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <Button type="button" variant="outline" size="sm" className="h-9" disabled={!pick} onClick={() => openClass(pick)}>Open class</Button>
            </div>
          </div>
          {own.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-semibold">Classes with their own setting</h3>
              <ul className="divide-y rounded-lg border">
                {own.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <span className="mr-auto">{c.name}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={() => openClass(c.id)}>Open</Button>
                    <Button type="button" variant="outline" size="sm" disabled={saving || locked} onClick={() => useShowSetting(c.id)}>Use show setting</Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default OverallSetupPanel;
