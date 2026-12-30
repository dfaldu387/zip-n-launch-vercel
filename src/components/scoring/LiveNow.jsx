// Real-time judging > "Live judging": the horse each judge is on now, side by side.
import React from 'react';
import { formatScore } from '@/lib/scoringSheetInfo';
import { judgeTitle, totalText } from '@/lib/classSheetRows';
import { currentHorse } from '@/lib/liveCurrentHorse';

const FLAG = 'bg-orange-100 ring-1 ring-inset ring-orange-400';
const filled = (v) => v !== null && v !== undefined && v !== '';

/** judges and sheets are in the same order; entries = the class's scoring_entries rows. */
const LiveNow = ({ judges, sheets, entries, flagFor = null }) => {
  const now = judges.map((j, i) => {
    const entry = currentHorse(entries, j.key);
    const line = entry ? sheets[i]?.lines.find((l) => String(l.backNumber).toLowerCase() === String(entry.back_number).toLowerCase()) || null : null;
    return { judge: j, entry, line, flags: line && flagFor ? flagFor(line) : null };
  });
  // Every judge's columns share the rows, so a class with custom columns uses the longest list.
  const longest = sheets.reduce((best, s) => ((s?.maneuvers.length || 0) > best.maneuvers.length ? s : best), { maneuvers: [], ownNumbers: false });
  const backs = new Set(now.filter((n) => n.entry).map((n) => String(n.entry.back_number).toLowerCase()));

  return (
    <div className="mt-3">
      {backs.size > 1 && <p className="mb-2 text-xs text-muted-foreground">The judges are on different horses right now.</p>}
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-sm" style={{ minWidth: `${7 + judges.length * 10}rem` }}>
          <thead>
            <tr className="bg-muted/60 align-top">
              <th className="w-28 border px-2 py-2 text-left font-medium">Judge</th>
              {now.map(({ judge, entry }, i) => (
                <th key={judge.key} className="border px-2 py-2">
                  <span className="block text-xs font-medium">{judgeTitle(i, judge.judgeName)}</span>
                  <span className="block text-3xl font-bold leading-tight">{entry ? `#${entry.back_number}` : '—'}</span>
                  <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${!entry ? 'bg-muted text-muted-foreground' : entry.is_done ? 'bg-emerald-100 text-emerald-900' : 'bg-sky-100 text-sky-900'}`}>
                    {!entry ? 'Waiting' : entry.is_done ? 'Done' : 'Scoring now'}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {longest.maneuvers.map((m, n) => (
              <tr key={`${m}-${n}`}>
                <th className="border px-2 py-1 text-left font-medium" title={m}>{longest.ownNumbers ? m : `M${n + 1}`}</th>
                {now.map(({ judge, line, flags }) => (
                  <td key={judge.key} className={`border px-2 py-1 text-center ${flags && (flags.maneuvers.has(n) || flags.penalties.has(n)) ? FLAG : ''}`}>
                    <span className="text-base font-semibold">{filled(line?.scores?.[n]) ? formatScore(line.scores[n]) : ''}</span>
                    {line?.penaltyByManeuver?.[n] ? <span className="ml-2 text-red-700">-{formatScore(line.penaltyByManeuver[n])}</span> : null}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th className="border px-2 py-1 text-left font-medium">Penalty</th>
              {now.map(({ judge, line }) => (
                <td key={judge.key} className="border px-2 py-1 text-center text-red-700">{line?.penaltyTotal ? `-${formatScore(line.penaltyTotal)}` : ''}</td>
              ))}
            </tr>
            <tr className="bg-muted/40">
              <th className="border px-2 py-2 text-left font-semibold">Total</th>
              {now.map(({ judge, entry, line, flags }) => (
                <td key={judge.key} className={`border px-2 py-2 text-center text-xl font-bold ${flags?.flagTotal ? 'bg-red-100 text-red-800' : ''}`}>
                  {line ? totalText(line) : entry?.no_time ? 'NT' : filled(entry?.time_seconds) ? `${Number(entry.time_seconds).toFixed(3)}s` : ''}
                  {flags?.flagTotal ? ' ⚠' : ''}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default LiveNow;
