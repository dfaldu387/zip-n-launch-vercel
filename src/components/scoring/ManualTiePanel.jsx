import React from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ordinal } from '@/lib/scoreMath';
import { moveInGroup } from '@/lib/manualTies';

/**
 * Shown only when exhibitors are tied. The judge moves them up or down to set the placings by hand.
 * `groups` comes from tieGroups(); `onChange(newOrder)` saves the new order.
 */
const ManualTiePanel = ({ groups, order, onChange, disabled = false }) => {
  if (!groups || groups.length === 0) return null;
  return (
    <div className="mb-3 rounded-lg border-2 border-amber-300 bg-amber-50 p-3 dark:border-amber-700 dark:bg-amber-950/30">
      <h2 className="text-sm font-semibold">Ties: set the order by hand</h2>
      <p className="mb-2 text-xs text-muted-foreground">These exhibitors are still tied. Use the arrows to put them in the order you want.</p>
      <div className="flex flex-wrap gap-3">
        {groups.map((g) => (
          <div key={g.placing} className="min-w-[11rem] rounded-md bg-white p-2 shadow-sm dark:bg-background">
            <p className="mb-1 text-xs font-medium text-muted-foreground">Tied for {ordinal(g.placing)}</p>
            <ol className="space-y-1">
              {g.members.map((m, i) => (
                <li key={m.id} className="flex items-center gap-1.5 text-sm">
                  <span className="w-5 text-right text-xs text-muted-foreground">{i + 1}.</span>
                  <span className="flex-1 font-medium">{m.label}</span>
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
          </div>
        ))}
      </div>
    </div>
  );
};

export default ManualTiePanel;
