// Real-time judging > "Live judging": the horse each judge is on now. One row per judge, like the score sheet.
import React from 'react';
import { formatScore } from '@/lib/scoringSheetInfo';
import { judgeTitle, totalText } from '@/lib/classSheetRows';
import { currentHorse } from '@/lib/liveCurrentHorse';

const FLAG = 'bg-orange-100 text-gray-900 ring-1 ring-inset ring-orange-400';
const filled = (v) => v !== null && v !== undefined && v !== '';

/** judges and sheets are in the same order; entries = the class's scoring_entries rows. */
const LiveNow = ({ judges, sheets, entries, flagFor = null }) => {
  const now = judges.map((j, i) => {
    const entry = currentHorse(entries, j.key);
    const line = entry ? sheets[i]?.lines.find((l) => String(l.backNumber).toLowerCase() === String(entry.back_number).toLowerCase()) || null : null;
    // A silenced judge is shown, but never compared with the others.
    return { judge: j, entry, line, flags: line && flagFor && !j.isSilenced ? flagFor(line) : null };
  });
  // Every judge's row shares the columns, so a class with custom columns uses the longest list.
  const longest = sheets.reduce((best, s) => ((s?.maneuvers.length || 0) > best.maneuvers.length ? s : best), { maneuvers: [], ownNumbers: false });
  const columns = longest.maneuvers;
  const backs = new Set(now.filter((n) => n.entry && !n.judge.isSilenced).map((n) => String(n.entry.back_number).toLowerCase()));

  return (
    <div className="mt-3">
      {backs.size > 1 && <p className="mb-2 text-xs text-muted-foreground">The judges are on different horses right now.</p>}
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-sm" style={{ minWidth: `${23 + columns.length * 3.5}rem` }}>
          <thead>
            <tr className="bg-muted/60">
              <th className="w-44 border px-2 py-2 text-left font-medium">Judge</th>
              <th className="w-28 border px-2 py-2 font-medium">Back #</th>
              {columns.map((m, n) => <th key={`${m}-${n}`} className="border px-1 py-2 font-medium leading-tight" title={m}>{longest.ownNumbers ? m : `M${n + 1}`}</th>)}
              <th className="w-20 border px-1 py-2 font-medium">Penalty</th>
              <th className="w-24 border px-2 py-2 font-semibold">Total</th>
            </tr>
          </thead>
          <tbody>
            {now.map(({ judge, entry, line, flags }, i) => (
              <tr key={judge.key} className={judge.isSilenced ? 'opacity-50' : ''}>
                <th className="border px-2 py-2 text-left text-xs font-medium">{judgeTitle(i, judge.judgeName)}{judge.isSilenced && <span className="block">Not counted</span>}</th>
                <td className="border px-2 py-2 text-center">
                  <span className="block text-3xl font-bold leading-tight">{entry ? `#${entry.back_number}` : '—'}</span>
                  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${!entry ? 'bg-muted text-muted-foreground' : entry.is_done ? 'bg-emerald-100 text-emerald-900' : 'bg-sky-100 text-sky-900'}`}>
                    {!entry ? 'Waiting' : entry.is_done ? 'Done' : 'Scoring now'}
                  </span>
                </td>
                {columns.map((m, n) => (
                  <td key={`${m}-${n}`} className={`border px-1 py-2 text-center ${flags && (flags.maneuvers.has(n) || flags.penalties.has(n)) ? FLAG : ''}`}>
                    {/* Penalty on top, score below, as on the score sheet. The empty line keeps scores level. */}
                    <span className="block min-h-[1.25rem] text-red-700">{line?.penaltyByManeuver?.[n] ? `-${formatScore(line.penaltyByManeuver[n])}` : ''}</span>
                    <span className="block min-h-[1.5rem] text-base font-semibold">{filled(line?.scores?.[n]) ? formatScore(line.scores[n]) : ''}</span>
                  </td>
                ))}
                <td className="border px-1 py-2 text-center text-red-700">{line?.penaltyTotal ? `-${formatScore(line.penaltyTotal)}` : ''}</td>
                <td className={`border px-2 py-2 text-center text-xl font-bold ${flags?.flagTotal ? 'bg-red-100 text-red-800' : ''}`}>
                  {line ? totalText(line) : entry?.no_time ? 'NT' : filled(entry?.time_seconds) ? `${Number(entry.time_seconds).toFixed(3)}s` : ''}
                  {flags?.flagTotal ? ' ⚠' : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default LiveNow;
