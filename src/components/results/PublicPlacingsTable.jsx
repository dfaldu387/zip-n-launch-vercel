// Placings of one finished class from Results Entry, as the public sees them.
import React from 'react';
import { hasEntryData } from '@/lib/resultsUtils';

const PublicPlacingsTable = ({ result }) => {
  const rows = (result.entries || []).filter(hasEntryData);
  // Back number, rider and horse are optional: show only the columns somebody filled in.
  const filled = (field) => rows.some((e) => String(e[field] ?? '').trim() !== '');
  const columns = [
    filled('backNumber') && ['backNumber', 'Back #', 'w-20'],
    filled('riderName') && ['riderName', 'Rider', ''],
    filled('horseName') && ['horseName', 'Horse', 'text-muted-foreground'],
    result.scoringType === 'scored' && ['score', 'Score', 'w-20 font-mono'],
    result.scoringType === 'timed' && ['time', 'Time', 'w-20 font-mono'],
  ].filter(Boolean);

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-xs text-muted-foreground border-b">
          <th className="px-4 py-1 text-left w-14">Place</th>
          {columns.map(([field, label]) => <th key={field} className="px-4 py-1 text-left">{label}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map((entry, i) => (
          <tr key={entry.id || i} className="border-b last:border-0">
            <td className="px-4 py-1.5 font-bold text-muted-foreground">{entry.placing}</td>
            {columns.map(([field, , className]) => (
              <td key={field} className={`px-4 py-1.5 ${className}`}>{String(entry[field] ?? '').trim() || '—'}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export default PublicPlacingsTable;
