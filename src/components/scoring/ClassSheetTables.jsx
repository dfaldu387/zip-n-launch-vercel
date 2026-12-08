// Tables for a whole class: used by the admin class score sheet and the public Results page.
// judges = [{ key, judgeName }], sheets = [{ maneuvers, ownNumbers, showTotals, done, lines }] in the same order.
import React from 'react';
import { formatScore, workOrderLabel } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { judgeTitle, summarizeClass, sortLines, rawOf, totalText, backNumbersOf } from '@/lib/classSheetRows';

// Rider and horse, only when somebody typed them.
const Names = ({ line }) => {
  const text = [line.riderName, line.horseName].filter(Boolean).join(' / ');
  return text ? <span className="block text-[10px] font-normal">{text}</span> : null;
};

// Raw score and penalties exist only for tablet scoring. Typed results would leave them empty.
const hasDetail = (sheet) => sheet.lines.some((l) => !l.manual);

export const ManeuverDescriptions = ({ sheet }) => {
  if (!sheet || sheet.ownNumbers || sheet.maneuvers.length === 0) return null;
  return (
    <div className="mt-4 break-inside-avoid">
      <h2 className="mb-1 text-sm font-semibold">Maneuver descriptions</h2>
      <ul className="columns-1 gap-8 text-[11px] leading-snug sm:columns-2">
        {sheet.maneuvers.map((m, n) => (
          <li key={`${m}-${n}`} className="break-inside-avoid"><span className="font-semibold">M{n + 1}</span> – {m}</li>
        ))}
      </ul>
    </div>
  );
};

/** One judge's score table. hideNotes: the public never sees judge notes. */
export const ScoreTable = ({ sheet: s, sortBy = 'placing', lines, withDescriptions = true, hideNotes = false }) => (
  <div className="mt-3 overflow-x-auto">
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr className="bg-muted/60 text-left print:bg-gray-100">
          <th className="border px-2 py-1">Place</th>
          <th className="border px-2 py-1">Back #</th>
          {s.maneuvers.map((m, n) => <th key={`${m}-${n}`} className="border px-1 py-1 font-medium leading-tight">{s.ownNumbers ? m : `M${n + 1}`}</th>)}
          {s.showTotals && hasDetail(s) && <th className="border px-2 py-1">Penalty</th>}
          {s.showTotals && <th className="border px-2 py-1">Total</th>}
          {!hideNotes && <th className="border px-2 py-1">Notes</th>}
        </tr>
      </thead>
      <tbody>
        {(lines || sortLines(s.lines, sortBy)).map((l) => (
          <tr key={`${l.workOrder}-${l.backNumber}`} className="align-top">
            <td className="border px-2 py-1 font-bold">{l.placing ? ordinal(l.placing) : l.status === 'no_time' ? 'NT' : 'DQ'}</td>
            <td className="border px-2 py-1 font-semibold">
              {l.backNumber}
              <Names line={l} />
              <span className="block whitespace-nowrap text-[10px] font-normal text-muted-foreground">{workOrderLabel(l.workOrder)}</span>
            </td>
            {s.maneuvers.map((m, n) => (
              <td key={`${m}-${n}`} className="border px-1 py-1 text-center">
                {/* Penalty on top, score below. The top line is kept when empty so all scores line up. */}
                <span className="block min-h-[1rem] text-red-700">{l.penaltyByManeuver?.[n] ? `-${formatScore(l.penaltyByManeuver[n])}` : ''}</span>
                <span className="block min-h-[1rem]">{l.scores && l.scores[n] !== null && l.scores[n] !== undefined ? formatScore(l.scores[n]) : ''}</span>
              </td>
            ))}
            {s.showTotals && hasDetail(s) && <td className="border px-2 py-1 text-center">{l.penaltyTotal ? `-${formatScore(l.penaltyTotal)}` : ''}</td>}
            {s.showTotals && <td className="border px-2 py-1 font-bold">{totalText(l)}</td>}
            {!hideNotes && (
              <td className="border px-2 py-1">
                {l.notes}
                {(l.maneuverNotes || []).map((n) => <span key={n.maneuver} className="block">{n.maneuver}: {n.note}</span>)}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
    {/* Full maneuver text lives here, so the table columns stay narrow and uniform. */}
    {withDescriptions && <ManeuverDescriptions sheet={s} />}
  </div>
);

/** 1st under every judge, then 2nd, and so on. A class without scores shows back numbers only. */
export const PlacingsTable = ({ judges, sheets }) => {
  const scored = sheets.some((s) => s.showTotals);
  const detail = scored && sheets.some(hasDetail);
  const heads = ['Back #', ...(detail ? ['Raw', 'Penalty'] : []), ...(scored ? ['Total'] : [])];
  const byPlace = sheets.map((s) => new Map(s.lines.filter((l) => l.placing).map((l) => [Number(l.placing), l])));
  const maxPlace = Math.max(0, ...byPlace.map((m) => Math.max(0, ...m.keys())));
  const unplaced = sheets.map((s) => s.lines.filter((l) => !l.placing));
  const extra = Math.max(0, ...unplaced.map((u) => u.length));
  const rows = [
    ...Array.from({ length: maxPlace }, (_, n) => ({ label: ordinal(n + 1), cells: byPlace.map((m) => m.get(n + 1) || null) })),
    ...Array.from({ length: extra }, (_, n) => ({ label: '—', cells: unplaced.map((u) => u[n] || null) })),
  ];
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-muted/60 print:bg-gray-100">
            <th rowSpan={scored ? 2 : 1} className="border px-2 py-1 text-left">Place</th>
            {judges.map((j, i) => <th key={j.key} colSpan={heads.length} className="border px-2 py-1">{judgeTitle(i, j.judgeName)}{sheets[i].done ? '' : ' (not completed)'}</th>)}
          </tr>
          {scored && (
            <tr className="bg-muted/60 print:bg-gray-100">
              {judges.map((j) => heads.map((h) => <th key={`${j.key}-${h}`} className="border px-2 py-1 font-medium">{h}</th>))}
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={n}>
              <td className="border px-2 py-1 font-bold">{r.label}</td>
              {r.cells.map((l, i) => (l ? (
                <React.Fragment key={judges[i].key}>
                  <td className="border px-2 py-1 text-center font-semibold">{l.backNumber}<Names line={l} /></td>
                  {detail && (
                    <>
                      <td className="border px-2 py-1 text-center">{rawOf(l) == null ? '' : formatScore(rawOf(l))}</td>
                      <td className="border px-2 py-1 text-center text-red-700">{l.penaltyTotal ? `-${formatScore(l.penaltyTotal)}` : ''}</td>
                    </>
                  )}
                  {scored && <td className="border px-2 py-1 text-center font-bold">{totalText(l)}</td>}
                </React.Fragment>
              ) : (
                <td key={judges[i].key} colSpan={heads.length} className="border px-2 py-1 text-center text-muted-foreground">—</td>
              )))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** The full score line of one horse under every judge. */
export const BackCompare = ({ judges, sheets, value, onChange, hideNotes = false }) => {
  const backList = backNumbersOf(sheets);
  const chosen = backList.includes(value) ? value : backList[0];
  return (
    <div className="mt-3">
      <label className="mb-3 flex items-center gap-2 text-sm print:hidden">
        <span className="text-muted-foreground">Back #</span>
        <select value={chosen || ''} onChange={(e) => onChange(e.target.value)} className="rounded-md border bg-background px-2 py-1">
          {backList.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </label>
      {backList.length === 0 && <p className="text-sm text-muted-foreground">No horses have been scored yet.</p>}
      {chosen && <h2 className="mb-2 hidden text-lg font-semibold print:block">Back # {chosen}</h2>}
      {chosen && judges.map((j, i) => {
        const s = sheets[i];
        const line = s.lines.find((l) => String(l.backNumber).toLowerCase() === String(chosen).toLowerCase());
        return (
          <div key={j.key} className="mb-4 rounded-lg border p-3 print:break-inside-avoid print:rounded-none print:border-0 print:p-0">
            <h3 className="text-base font-semibold">
              {judgeTitle(i, j.judgeName)}
              {line && <span className="ml-2 text-sm font-normal text-muted-foreground">{line.placing ? ordinal(line.placing) : 'No placing'}{s.showTotals ? ` · Total ${totalText(line)}` : ''}</span>}
            </h3>
            {!s.done ? <p className="mt-2 text-sm text-muted-foreground">This judge has not completed the class yet.</p>
              : !line ? <p className="mt-2 text-sm text-muted-foreground">Back # {chosen} was not scored by this judge.</p>
                : <ScoreTable sheet={s} lines={[line]} withDescriptions={false} hideNotes={hideNotes} />}
          </div>
        );
      })}
      {chosen && <ManeuverDescriptions sheet={sheets.find((x) => x.done && !x.ownNumbers && x.maneuvers.length > 0)} />}
    </div>
  );
};

/** One row per judge. first = the letter position of the first judge passed in. */
export const ClassSummary = ({ judges, sheets, first = 0 }) => {
  const num = (v) => (v == null ? '—' : formatScore(Math.round(v * 100) / 100));
  return (
    <div className="mt-5 break-inside-avoid overflow-x-auto">
      <h2 className="mb-1 text-sm font-semibold">Class summary</h2>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-muted/60 text-left print:bg-gray-100">
            {['Judge', 'Entries', 'Scored', 'High', 'Low', 'Average', 'Avg penalty'].map((h) => <th key={h} className="border px-2 py-1 font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {judges.map((j, i) => {
            const s = sheets[i];
            const sum = summarizeClass(s.lines);
            const timed = s.lines.some((l) => l.status === 'timed');
            const show = s.done && !timed;
            return (
              <tr key={j.key}>
                <td className="border px-2 py-1 font-semibold">{judgeTitle(first + i, j.judgeName)}</td>
                <td className="border px-2 py-1">{s.done ? sum.entries : '—'}</td>
                <td className="border px-2 py-1">{s.done ? sum.scored : '—'}</td>
                <td className="border px-2 py-1">{show ? num(sum.high) : '—'}</td>
                <td className="border px-2 py-1">{show ? num(sum.low) : '—'}</td>
                <td className="border px-2 py-1">{show ? num(sum.average) : '—'}</td>
                <td className="border px-2 py-1">{show && sum.avgPenalty ? `-${num(sum.avgPenalty)}` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
