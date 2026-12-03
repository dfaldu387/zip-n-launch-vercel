import React from 'react';
import { Button } from '@/components/ui/button';
import { computeScheduleChanges } from '@/lib/showBookSync';
import { findScheduleMismatches, hasMismatch } from '@/lib/scheduleBookDiff';
import { parseLocalDate } from '@/lib/utils';
import { format } from 'date-fns';

const day = (iso) => (iso ? format(parseLocalDate(iso), 'MMM d') : 'no date');
const range = ([start, end]) => (end && end !== start ? `${day(start)} - ${day(end)}` : day(start));
const classLine = (c) => `${c.discipline} · ${c.className}`;
const moveLine = (c) => `${c.discipline} · ${c.className}${c.go === 2 ? ' (Go 2)' : ''}: ${day(c.from)} → ${day(c.to)}`;

const List = ({ title, items }) => (items.length === 0 ? null : (
  <div className="mt-2">
    <p className="text-xs font-semibold">{title}</p>
    <ul className="mt-1 space-y-0.5 text-xs">
      {items.slice(0, 12).map((text, i) => <li key={i}>{text}</li>)}
      {items.length > 12 && <li>…and {items.length - 12} more</li>}
    </ul>
  </div>
));

/** Tells the builder where this book and the show's Schedule do not match. */
const ScheduleReviewNotice = ({ showPd, bookData, isLocked, canApply, onApply, onDismiss }) => {
  if (!showPd) return null;
  const found = findScheduleMismatches(showPd, bookData);
  // A locked book is not synced, so its date differences are still pending.
  const pendingDates = isLocked ? computeScheduleChanges(showPd, bookData) : [];
  const done = isLocked ? null : bookData?.scheduleNotice;
  if (!done && pendingDates.length === 0 && !hasMismatch(found)) return null;
  const canUpdate = isLocked && (pendingDates.length > 0 || found.missing.length > 0);

  return (
    <div className="mb-4 rounded-md border border-blue-300 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-700 dark:bg-blue-950 dark:text-blue-100">
      <p className="font-semibold">Check this book against the Schedule</p>
      <p className="text-xs">Your pattern groups are not rearranged.</p>

      {done && (
        <>
          <List title="Class dates updated from the Schedule" items={(done.moved || []).map(moveLine)} />
          <List title="New classes copied from the Schedule" items={(done.added || []).map(classLine)} />
        </>
      )}
      <List title="Class dates changed in the Schedule" items={pendingDates.map(moveLine)} />
      <List title="In the Schedule but not in this book" items={found.missing.map(classLine)} />
      <List title="Not in a pattern group yet (Step 3, Group Patterns)" items={found.ungrouped.map(classLine)} />
      <List title="In this book but no longer in the Schedule (nothing was deleted)" items={found.removed.map(classLine)} />
      <List title="Disciplines in the Schedule but not in this book (add them in Step 2)" items={found.newDisciplines} />
      <List title="Disciplines in this book but not in the Schedule" items={found.extraDisciplines} />
      {found.showDates && (
        <p className="mt-2 text-xs">
          <span className="font-semibold">Show dates differ.</span> Schedule: {range(found.showDates.show)}. This book: {range(found.showDates.book)}.
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {canUpdate && canApply && <Button size="sm" onClick={onApply}>Update book from Schedule</Button>}
        {canUpdate && !canApply && <p className="text-xs">Only the show owner can update this book from the Schedule.</p>}
        {done && <Button size="sm" variant="outline" onClick={onDismiss}>OK, I have seen the changes</Button>}
      </div>
    </div>
  );
};

export default ScheduleReviewNotice;
