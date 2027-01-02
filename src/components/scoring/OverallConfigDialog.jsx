import React from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CALCULATIONS, JUDGE_USE, includedJudges } from '@/lib/overallResults';
import { ordinal } from '@/lib/scoreMath';

/** "Result config" column: how one class's overall result is calculated. `item` null = closed. */
const OverallConfigDialog = ({ item, onClose, onEdit, onJudging, onPreview }) => {
  if (!item) return null;
  const s = item.settings;
  const configured = item.source !== 'start';
  const judge = (v) => {
    if (v === 'marked') return item.tiebreaker ? `${item.tiebreaker} (class tiebreaker)` : 'Class tiebreaker (not chosen)';
    return typeof v === 'number' ? item.judgeNames[v] || `Judge ${v + 1}` : 'None';
  };
  const used = includedJudges(item.judgeNames.length, s);
  const lines = [
    ['Results type', s.type === 'placing' ? 'Placings' : 'Scores'],
    ['Judges', s.judgeUse === 'custom' ? item.judgeNames.filter((_, i) => used[i]).join(', ') : JUDGE_USE[s.judgeUse]],
    ['Calculation', CALCULATIONS[s.type]?.[s.calc]],
    ...(s.calc?.startsWith('points') ? [['Points', `${s.points.map((p, i) => `${ordinal(i + 1)} = ${p}`).join(', ')}, unplaced = ${s.unplaced}`]] : []),
    ['Who wins', s.order === 'low' ? 'Lowest wins' : 'Highest wins'],
    ['Tie-breaking judge', judge(s.tieJudge)],
    ...(s.tieJudge2 !== null && s.tieJudge2 !== undefined ? [['Second tie-breaker', judge(s.tieJudge2)]] : []),
  ];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Result configuration</DialogTitle>
          <DialogDescription>{item.label}</DialogDescription>
        </DialogHeader>
        {!configured && <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">Not configured yet.</p>}
        {configured && item.state === 'noTie' && (
          <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">No tiebreaker judge. Choose one in Judging Configuration.</p>
        )}
        {configured && (
          <dl className="divide-y rounded-lg border text-sm">
            {lines.map(([label, value]) => (
              <div key={label} className="grid grid-cols-[140px_minmax(0,1fr)] gap-2 px-3 py-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onPreview}>Preview result</Button>
          {onJudging && item.state === 'noTie' && <Button type="button" variant="outline" size="sm" onClick={onJudging}>Judging Configuration</Button>}
          {onEdit && <Button type="button" size="sm" onClick={onEdit}><Pencil className="mr-1.5 h-4 w-4" /> {configured ? 'Edit' : 'Configure'}</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default OverallConfigDialog;
