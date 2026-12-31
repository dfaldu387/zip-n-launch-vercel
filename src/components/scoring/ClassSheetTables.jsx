// Tables for a whole class: used by the admin class score sheet and the public Results page.
// judges = [{ key, judgeName }], sheets = [{ maneuvers, ownNumbers, showTotals, done, lines }] in the same order.
import React from 'react';
import { formatScore, workOrderLabel } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { formatDuration } from '@/lib/scoringRunTime';
import { judgeTitle, summarizeClass, sortLines, rawOf, totalText, backNumbersOf } from '@/lib/classSheetRows';

// Back number search: a number typed in the box matches every back number that STARTS with it.
const norm = (v) => String(v ?? '').trim().toLowerCase();
export const matchesBack = (backNumber, text) => {
  const t = norm(text);
  return !t || norm(backNumber).startsWith(t);
};
/** The lines of one judge that match the typed number (all of them when the box is empty). */
export const linesForBack = (lines, text) => (norm(text) ? lines.filter((l) => matchesBack(l.backNumber, text)) : lines);
/** Same sheets with only the matching horses, for tables that read sheet.lines. */
export const sheetsForBack = (sheets, text) => (norm(text) ? sheets.map((s) => ({ ...s, lines: linesForBack(s.lines, text) })) : sheets);

/** One box for the whole class: Placings and Score sheets show only that horse, Compare opens it. */
export const BackSearchBar = ({ value, onChange, sheets }) => {
  const total = backNumbersOf(sheets).length;
  const found = norm(value) ? backNumbersOf(sheets).filter((b) => matchesBack(b, value)).length : total;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm print:hidden">
      <label className="flex items-center gap-2">
        <span className="text-muted-foreground">Back #</span>
        <input
          type="search"
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type a back number"
          className="w-44 rounded-md border bg-background px-2 py-1"
        />
      </label>
      {norm(value) && (
        <>
          <button type="button" className="text-xs text-primary underline" onClick={() => onChange('')}>Clear</button>
          <span className="text-xs text-muted-foreground">{found === 0 ? 'No back number starts with that' : `${found} of ${total} horse${total === 1 ? '' : 's'}`}</span>
        </>
      )}
    </div>
  );
};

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
export const ScoreTable = ({ sheet: s, sortBy = 'placing', lines, withDescriptions = true, hideNotes = false, flagFor = null, showTime = false }) => {
  // Fastest run green, slowest orange (only when 2 or more runs have a time). Admin screens only, never printed.
  const runs = (lines || s.lines).map((l) => l.runSec).filter((x) => x !== null && x !== undefined);
  // No horse has a time (scored on paper, or before timing existed): leave the column out.
  showTime = showTime && (lines || s.lines).some((l) => (l.runSec !== null && l.runSec !== undefined) || l.running);
  const fast = runs.length > 1 ? Math.min(...runs) : null;
  const slow = runs.length > 1 ? Math.max(...runs) : null;
  return (
  <div className="mt-3 overflow-x-auto">
    <table className="w-full border-collapse text-xs">
      <thead>
        <tr className="bg-muted/60 text-left print:bg-gray-100">
          <th className="border px-2 py-1">Place</th>
          <th className="border px-2 py-1">Back #</th>
          {s.maneuvers.map((m, n) => <th key={`${m}-${n}`} className="border px-1 py-1 font-medium leading-tight">{s.ownNumbers ? m : `M${n + 1}`}</th>)}
          {s.showTotals && hasDetail(s) && <th className="border px-2 py-1">Penalty</th>}
          {s.showTotals && <th className="border px-2 py-1">Total</th>}
          {showTime && <th className="border px-2 py-1 print:hidden">⏱ Time</th>}
          {!hideNotes && <th className="border px-2 py-1">Notes</th>}
        </tr>
      </thead>
      <tbody>
        {(lines || sortLines(s.lines, sortBy)).map((l) => {
          const fl = flagFor ? flagFor(l) : null;
          return (
          <tr key={`${l.workOrder}-${l.backNumber}`} className="align-top">
            <td className="border px-2 py-1 font-bold">{l.placing ? ordinal(l.placing) : l.status === 'no_time' ? 'NT' : 'DQ'}</td>
            <td className="border px-2 py-1 font-semibold">
              {l.backNumber}
              <Names line={l} />
              <span className="block whitespace-nowrap text-[10px] font-normal text-muted-foreground">{workOrderLabel(l.workOrder)}</span>
            </td>
            {s.maneuvers.map((m, n) => (
              <td key={`${m}-${n}`} className={`border px-1 py-1 text-center ${fl && (fl.maneuvers.has(n) || fl.penalties.has(n)) ? 'bg-orange-100 text-gray-900 ring-1 ring-inset ring-orange-400' : ''}`} title={fl && fl.maneuvers.has(n) ? 'Judges differ a lot on this maneuver' : fl && fl.penalties.has(n) ? 'Judges differ a lot on this penalty' : undefined}>
                {/* Penalty on top, score below. The top line is kept when empty so all scores line up. */}
                <span className="block min-h-[1rem] text-red-700">{l.penaltyByManeuver?.[n] ? `-${formatScore(l.penaltyByManeuver[n])}` : ''}</span>
                <span className="block min-h-[1rem]">{l.scores && l.scores[n] !== null && l.scores[n] !== undefined ? formatScore(l.scores[n]) : ''}</span>
              </td>
            ))}
            {s.showTotals && hasDetail(s) && <td className="border px-2 py-1 text-center">{l.penaltyTotal ? `-${formatScore(l.penaltyTotal)}` : ''}</td>}
            {s.showTotals && <td className={`border px-2 py-1 font-bold ${fl?.flagTotal ? 'bg-red-100 text-red-800' : ''}`}>{totalText(l)}{fl?.flagTotal ? ' ⚠' : ''}</td>}
            {showTime && (
              <td className={`border px-2 py-1 text-center print:hidden ${l.runSec !== null && l.runSec !== undefined && l.runSec === fast ? 'bg-emerald-100 font-semibold text-emerald-800' : l.runSec !== null && l.runSec !== undefined && l.runSec === slow ? 'bg-orange-100 text-orange-900' : ''}`}>
                {l.running ? <span className="text-xs text-muted-foreground">running…</span> : l.runSec !== null && l.runSec !== undefined ? formatDuration(l.runSec) : ''}
              </td>
            )}
            {!hideNotes && (
              <td className="border px-2 py-1">
                {l.notes}
                {(l.maneuverNotes || []).map((n) => <span key={n.maneuver} className="block">{n.maneuver}: {n.note}</span>)}
              </td>
            )}
          </tr>
          );
        })}
      </tbody>
    </table>
    {/* Full maneuver text lives here, so the table columns stay narrow and uniform. */}
    {withDescriptions && <ManeuverDescriptions sheet={s} />}
  </div>
  );
};

/** 1st under every judge, then 2nd, and so on. A class without scores shows back numbers only. */
export const PlacingsTable = ({ judges, sheets, filtered = false, flagFor = null }) => {
  const scored = sheets.some((s) => s.showTotals);
  const detail = scored && sheets.some(hasDetail);
  const heads = ['Back #', ...(detail ? ['Raw', 'Penalty'] : []), ...(scored ? ['Total'] : [])];
  const byPlace = sheets.map((s) => new Map(s.lines.filter((l) => l.placing).map((l) => [Number(l.placing), l])));
  const maxPlace = Math.max(0, ...byPlace.map((m) => Math.max(0, ...m.keys())));
  const unplaced = sheets.map((s) => s.lines.filter((l) => !l.placing));
  const extra = Math.max(0, ...unplaced.map((u) => u.length));
  const allRows = [
    ...Array.from({ length: maxPlace }, (_, n) => ({ label: ordinal(n + 1), cells: byPlace.map((m) => m.get(n + 1) || null) })),
    ...Array.from({ length: extra }, (_, n) => ({ label: '—', cells: unplaced.map((u) => u[n] || null) })),
  ];
  // While searching, places that belong to other horses are left out.
  const rows = filtered ? allRows.filter((r) => r.cells.some(Boolean)) : allRows;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-muted/60 print:bg-gray-100">
            <th rowSpan={scored ? 2 : 1} className="border px-2 py-1 text-left">Place</th>
            {judges.map((j, i) => <th key={j.key} colSpan={heads.length} className="border px-2 py-1">{judgeTitle(j.seat ?? i, j.judgeName)}{sheets[i].done ? '' : ' (not completed)'}</th>)}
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
                  <td className="border px-2 py-1 text-center font-semibold">{l.backNumber}{flagFor && flagFor(l) ? <span className="ml-1 text-orange-600" title="Judges differ a lot on this horse">⚠</span> : null}<Names line={l} /></td>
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

/** The full score line of one horse under every judge. The back number comes from the box above (BackSearchBar). */
export const BackCompare = ({ judges, sheets, value, onChange, hideNotes = false, flagFor = null, showTime = false }) => {
  const backList = backNumbersOf(sheets);
  const t = norm(value);
  const matches = t ? backList.filter((b) => matchesBack(b, t)) : [];
  // Exact number first, else the first that starts with it. Nothing typed: the first horse, as before.
  const chosen = !t ? backList[0] : (matches.find((b) => norm(b) === t) || matches[0]);
  return (
    <div className="mt-3">
      {backList.length === 0 && <p className="text-sm text-muted-foreground">No horses have been scored yet.</p>}
      {t && backList.length > 0 && matches.length === 0 && <p className="text-sm text-muted-foreground">No back number starts with {value}.</p>}
      {matches.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs print:hidden">
          <span className="text-muted-foreground">{matches.length} match:</span>
          {matches.slice(0, 30).map((b) => (
            <button key={b} type="button" onClick={() => onChange(String(b))}
              className={`rounded-full border px-2 py-0.5 ${b === chosen ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}>{b}</button>
          ))}
        </div>
      )}
      {chosen && <h2 className="mb-2 text-lg font-semibold">Back # {chosen}</h2>}
      {chosen && judges.map((j, i) => {
        const s = sheets[i];
        const line = s.lines.find((l) => norm(l.backNumber) === norm(chosen));
        return (
          <div key={j.key} className="mb-4 rounded-lg border p-3 print:break-inside-avoid print:rounded-none print:border-0 print:p-0">
            <h3 className="text-base font-semibold">
              {judgeTitle(j.seat ?? i, j.judgeName)}
              {line && <span className="ml-2 text-sm font-normal text-muted-foreground">{line.placing ? ordinal(line.placing) : 'No placing'}{s.showTotals ? ` · Total ${totalText(line)}` : ''}</span>}
            </h3>
            {!s.done ? <p className="mt-2 text-sm text-muted-foreground">This judge has not completed the class yet.</p>
              : !line ? <p className="mt-2 text-sm text-muted-foreground">Back # {chosen} was not scored by this judge.</p>
                : <ScoreTable sheet={s} lines={[line]} withDescriptions={false} hideNotes={hideNotes} flagFor={flagFor} showTime={showTime} />}
          </div>
        );
      })}
      {chosen && <ManeuverDescriptions sheet={sheets.find((x) => x.done && !x.ownNumbers && x.maneuvers.length > 0)} />}
    </div>
  );
};

/** One row per judge. first = the letter position of the first judge passed in. */
export const ClassSummary = ({ judges, sheets, first = 0, showTime: wantTime = false }) => {
  const showTime = wantTime && sheets.some((s) => s.lines.some((l) => l.runSec !== null && l.runSec !== undefined));
  const num = (v) => (v == null ? '—' : formatScore(Math.round(v * 100) / 100));
  return (
    <div className="mt-5 break-inside-avoid overflow-x-auto">
      <h2 className="mb-1 text-sm font-semibold">Class summary</h2>
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-muted/60 text-left print:bg-gray-100">
            {['Judge', 'Entries', 'Scored', 'High', 'Low', 'Average', 'Avg penalty', ...(showTime ? ['Avg run'] : [])].map((h) => <th key={h} className={`border px-2 py-1 font-medium ${h === 'Avg run' ? 'print:hidden' : ''}`}>{h}</th>)}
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
                <td className="border px-2 py-1 font-semibold">{judgeTitle(j.seat ?? first + i, j.judgeName)}</td>
                <td className="border px-2 py-1">{s.done ? sum.entries : '—'}</td>
                <td className="border px-2 py-1">{s.done ? sum.scored : '—'}</td>
                <td className="border px-2 py-1">{show ? num(sum.high) : '—'}</td>
                <td className="border px-2 py-1">{show ? num(sum.low) : '—'}</td>
                <td className="border px-2 py-1">{show ? num(sum.average) : '—'}</td>
                <td className="border px-2 py-1">{show && sum.avgPenalty ? `-${num(sum.avgPenalty)}` : '—'}</td>
                {showTime && <td className="border px-2 py-1 print:hidden">{sum.avgRun != null ? formatDuration(Math.round(sum.avgRun)) : '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};
