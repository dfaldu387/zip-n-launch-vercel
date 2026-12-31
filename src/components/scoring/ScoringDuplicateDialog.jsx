import React, { useMemo, useState } from 'react';
import { Copy, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { db as supabase } from '@/lib/scoringDb';
import { isCustomPatternRow } from '@/lib/scoringPatternManeuvers';
import { readCustomConfig, CUSTOM_MANEUVER_COUNT } from '@/lib/customManeuvers';

const groupKey = (r) => `${r.divisionName}^${r.goNumber || 0}`;

/**
 * Copies this class's custom maneuvers and/or tiebreakers to other custom-pattern classes
 * of the SAME discipline (same association, same discipline). Every judge sheet of the
 * target class gets the copy, so the judges stay matched.
 */
const ScoringDuplicateDialog = ({ showId, sheet, rows, bookData }) => {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [copyManeuvers, setCopyManeuvers] = useState(true);
  const [copyTiebreakers, setCopyTiebreakers] = useState(true);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);

  // Other classes of the same discipline that also use a custom pattern: { key, label, sheetKeys }.
  const targets = useMemo(() => {
    const map = new Map();
    rows.forEach((r) => {
      if (r.associationId !== sheet.associationId || r.disciplineName !== sheet.disciplineName) return;
      if (sheet.disciplineId != null && r.disciplineId != null && String(r.disciplineId) !== String(sheet.disciplineId)) return;
      if (groupKey(r) === groupKey(sheet)) return;
      if (!bookData || !isCustomPatternRow(bookData, r)) return;
      const k = groupKey(r);
      if (!map.has(k)) map.set(k, { key: k, label: `${r.divisionName}${r.goNumber ? ` (Go ${r.goNumber})` : ''}`, sheetKeys: [] });
      map.get(k).sheetKeys.push(r.key);
    });
    return [...map.values()];
  }, [rows, sheet, bookData]);

  const toggle = (k) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  const run = async () => {
    setBusy(true);
    try {
      const { data: src, error: srcErr } = await supabase.from('scoring_class_settings')
        .select('custom_maneuvers, tiebreak').eq('show_id', String(showId)).eq('sheet_key', sheet.key).maybeSingle();
      if (srcErr) throw srcErr;
      const srcConfig = readCustomConfig(src?.custom_maneuvers);
      const srcCols = CUSTOM_MANEUVER_COUNT - srcConfig.off.length;
      const srcManeuverTb = Array.isArray(src?.tiebreak) ? src.tiebreak.find((t) => t.type === 'maneuvers') : null;
      if (copyTiebreakers && !Array.isArray(src?.tiebreak)) {
        toast({ title: 'No tiebreakers to copy', description: 'Set the tiebreakers on this class first.', variant: 'destructive' });
        setBusy(false);
        return;
      }

      const chosen = targets.filter((t) => picked.includes(t.key));
      const allKeys = chosen.flatMap((t) => t.sheetKeys);
      const [{ data: tgtSettings, error: e1 }, { data: tgtEntries, error: e2 }] = await Promise.all([
        supabase.from('scoring_class_settings').select('sheet_key, custom_maneuvers').eq('show_id', String(showId)).in('sheet_key', allKeys),
        supabase.from('scoring_entries').select('sheet_key').eq('show_id', String(showId)).in('sheet_key', allKeys),
      ]);
      if (e1 || e2) throw e1 || e2;

      const now = new Date().toISOString();
      const upserts = [];
      const skipped = [];
      let copied = 0;
      chosen.forEach((t) => {
        // Same lock as the class itself: a back number has been added.
        const scored = (tgtEntries || []).some((e) => t.sheetKeys.includes(e.sheet_key));
        const doManeuvers = copyManeuvers && !scored;
        if (copyManeuvers && scored) skipped.push(t.label);
        if (!doManeuvers && !copyTiebreakers) return;
        copied += 1;
        t.sheetKeys.forEach((key) => {
          const row = { show_id: String(showId), sheet_key: key, updated_at: now };
          const ownConfig = readCustomConfig((tgtSettings || []).find((s) => s.sheet_key === key)?.custom_maneuvers);
          if (doManeuvers) row.custom_maneuvers = srcConfig;
          if (copyTiebreakers) {
            const config = doManeuvers ? srcConfig : ownConfig;
            const tgtCols = CUSTOM_MANEUVER_COUNT - config.off.length;
            // Order numbers are column positions; the Final Maneuver column (if any) sits after the numbers.
            const order = (srcManeuverTb?.order || [])
              .filter((i) => i < tgtCols || i >= srcCols)
              .map((i) => (i >= srcCols ? tgtCols + (i - srcCols) : i));
            row.tiebreak = src.tiebreak.map((t2) => (t2.type === 'maneuvers' ? { ...t2, order, locked: true } : t2));
          }
          upserts.push(row);
        });
      });

      if (upserts.length > 0) {
        // Rows with different columns go in separate calls so a missing column is never overwritten with null.
        const withBoth = upserts.filter((r) => 'custom_maneuvers' in r && 'tiebreak' in r);
        const onlyM = upserts.filter((r) => 'custom_maneuvers' in r && !('tiebreak' in r));
        const onlyT = upserts.filter((r) => !('custom_maneuvers' in r) && 'tiebreak' in r);
        for (const batch of [withBoth, onlyM, onlyT]) {
          if (batch.length === 0) continue;
          const { error } = await supabase.from('scoring_class_settings').upsert(batch, { onConflict: 'show_id,sheet_key' });
          if (error) throw error;
        }
      }

      toast({
        title: `Copied to ${copied} ${copied === 1 ? 'class' : 'classes'}`,
        description: skipped.length ? `Maneuvers skipped (back numbers already added): ${skipped.join(', ')}.` : undefined,
      });
      setOpen(false);
      setPicked([]);
    } catch (err) {
      toast({ title: 'Could not copy', description: err.message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const canRun = picked.length > 0 && (copyManeuvers || copyTiebreakers) && !busy;

  return (
    <>
      <Button size="sm" variant="outline" className="mb-3" onClick={() => setOpen(true)}>
        <Copy className="mr-1.5 h-4 w-4" />Duplicate to other divisions
      </Button>
      <Dialog open={open} onOpenChange={(v) => { if (!busy) setOpen(v); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Duplicate from {sheet.divisionName}</DialogTitle>
            <DialogDescription>
              Only other {sheet.disciplineName} divisions that use a custom pattern are listed. It is copied to every judge of the class.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <p className="font-medium">What to copy</p>
            <label className="flex items-center gap-2"><Checkbox checked={copyManeuvers} onCheckedChange={(v) => setCopyManeuvers(!!v)} />Maneuvers (how many, which are on, wording)</label>
            <label className="flex items-center gap-2"><Checkbox checked={copyTiebreakers} onCheckedChange={(v) => setCopyTiebreakers(!!v)} />Tiebreakers (First, Second, maneuver order)</label>
            <p className="pt-2 font-medium">Copy to</p>
            {targets.length === 0 ? (
              <p className="text-muted-foreground">No other custom-pattern divisions in this discipline.</p>
            ) : (
              <>
                <button type="button" className="text-xs text-primary underline" onClick={() => setPicked(picked.length === targets.length ? [] : targets.map((t) => t.key))}>
                  {picked.length === targets.length ? 'Clear all' : 'Select all'}
                </button>
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {targets.map((t) => (
                    <label key={t.key} className="flex items-center gap-2">
                      <Checkbox checked={picked.includes(t.key)} onCheckedChange={() => toggle(t.key)} />
                      {t.label} <span className="text-xs text-muted-foreground">({t.sheetKeys.length} {t.sheetKeys.length === 1 ? 'judge' : 'judges'})</span>
                    </label>
                  ))}
                </div>
              </>
            )}
            {copyManeuvers && <p className="text-xs text-muted-foreground">A class where a horse already has a score or penalty keeps its maneuvers.</p>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>Cancel</Button>
            <Button onClick={run} disabled={!canRun}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Copy</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ScoringDuplicateDialog;
