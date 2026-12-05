import React from 'react';
import { ArrowUp, ArrowDown, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTime } from '@/lib/scoringTime';
import { ordinal } from '@/lib/scoreMath';
import { moveInGroup } from '@/lib/manualTies';

/**
 * Shown only when exhibitors are tied. The judge moves them up or down to set the placings by hand.
 * `groups` comes from tieGroups(); `onChange(newOrder)` saves the new order.
 */
/**
 * `runoff` (optional) = { values: { [id]: totalSeconds }, onOpen(id) } adds a "Runoff" button to each tied
 * exhibitor. It opens the runoff (timer, penalties, Done) inside that exhibitor's card below.
 * The first-run time is kept; the runoff only breaks the tie.
 */
const ManualTiePanel = ({ groups, order, onChange, disabled = false, runoff, onBroken }) => {
  if (!groups || groups.length === 0) return null;
  return (
    <div className="mb-3 rounded-lg border-2 border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/30">
      <h2 className="text-sm font-semibold">{runoff ? 'Ties: runoff or set the order by hand' : 'Ties: set the order by hand'}</h2>
      <p className="mb-2 text-xs text-muted-foreground">
        {runoff
          ? 'These exhibitors are tied. Press Runoff on each one to time a second ride, the fastest places first. Or use the arrows to set the order by hand, then press Tie broken.'
          : `These exhibitors are still tied. Use the arrows to put them in the order you want${onBroken ? ', then press Tie broken' : '. It is saved at once'}.`}
      </p>
      <div className="flex flex-wrap gap-3">
        {groups.map((g) => (
          <div key={g.placing} className="min-w-[11rem] rounded-md bg-white p-2 shadow-sm dark:bg-background">
            <p className="mb-1 text-xs font-medium text-muted-foreground">Tied for {ordinal(g.placing)}</p>
            <ol className="space-y-1">
              {g.members.map((m, i) => (
                <li key={m.id} className="flex items-center gap-1.5 text-sm">
                  <span className="w-5 text-right text-xs text-muted-foreground">{i + 1}.</span>
                  <span className="flex-1 font-medium">{m.label}</span>
                  {runoff && (
                    <>
                      {runoff.values[m.id] != null && (
                        <span className="text-xs font-semibold tabular-nums">{formatTime(runoff.values[m.id])}</span>
                      )}
                      <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={disabled}
                        onClick={() => runoff.onOpen(m.id)}>Runoff</Button>
                    </>
                  )}
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={disabled || i === 0}
                    aria-label={`Move ${m.label} up`} onClick={() => onChange(moveInGroup(order, g, m.id, -1))}>
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={disabled || i === g.members.length - 1}
                    aria-label={`Move ${m.label} down`} onClick={() => onChange(moveInGroup(order, g, m.id, 1))}>
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ol>
            {onBroken && (
              <Button type="button" size="sm" variant="outline" className="mt-2 h-7 w-full text-xs" disabled={disabled}
                onClick={() => onBroken(g)}>
                <Check className="mr-1 h-3.5 w-3.5" />Tie broken
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default ManualTiePanel;
