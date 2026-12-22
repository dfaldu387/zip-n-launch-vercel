import * as XLSX from 'xlsx';
import { judgeTitle, sortLines } from '@/lib/classSheetRows';

// Excel tab names: max 31 characters, and none of  \ / ? * [ ] :
const tabName = (text, used) => {
  const base = String(text).replace(/[\\/?*[\]:]/g, '').trim().slice(0, 31) || 'Judge';
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase())) name = `${base.slice(0, 28)} ${n++}`;
  used.add(name.toLowerCase());
  return name;
};

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? '' : Number(v));
const placeText = (l) => (l.placing ? Number(l.placing) : l.status === 'no_time' ? 'NT' : 'DQ');

/** Rows for one judge: a title block, then one line per horse. Scores are real numbers so Excel can add them up. */
export const buildJudgeSheetRows = (sheet, title, infoLine, sortBy = 'placing') => {
  const hasDetail = (sheet.lines || []).some((l) => l.penaltyTotal);
  const head = [
    'Place', 'Back #', 'Rider', 'Horse', 'Work order',
    ...sheet.maneuvers.map((m, n) => (sheet.ownNumbers ? m : `M${n + 1}`)),
    ...(sheet.showTotals && hasDetail ? ['Penalty'] : []),
    ...(sheet.showTotals ? ['Total'] : []),
    'Notes',
  ];
  const body = sortLines(sheet.lines, sortBy).map((l) => [
    placeText(l),
    l.backNumber,
    l.riderName || '',
    l.horseName || '',
    num(l.workOrder),
    ...sheet.maneuvers.map((_, n) => num(l.scores?.[n])),
    ...(sheet.showTotals && hasDetail ? [num(l.penaltyTotal)] : []),
    ...(sheet.showTotals ? [l.status === 'dq' ? 'DQ' : num(l.total)] : []),
    [l.notes, ...(l.maneuverNotes || []).map((n) => `${n.maneuver}: ${n.note}`)].filter(Boolean).join(' | '),
  ]);
  // Full maneuver text goes below the table, so the score columns stay narrow.
  const legend = sheet.ownNumbers || sheet.maneuvers.length === 0 ? [] : [[], ['Maneuver descriptions'], ...sheet.maneuvers.map((m, n) => [`M${n + 1}`, m])];
  return [[title], [infoLine], [], head, ...body, ...legend];
};

/**
 * Download one class as an Excel file: one tab per judge ("Judge A – Name").
 * `judges` and `sheets` run in the same order as on the class score sheet page.
 */
export const exportClassSheetToExcel = ({ showName, info, judges, sheets, sortBy = 'placing', dateText = '' }) => {
  const done = judges.map((j, i) => ({ j, i, s: sheets[i] })).filter(({ s }) => s && s.done && s.lines.length > 0);
  if (done.length === 0) return false;

  const classTitle = [info.associationId, info.disciplineName, info.divisionName, info.goNumber ? `Go ${info.goNumber}` : '']
    .filter(Boolean).join(' ');
  const infoLine = [showName, classTitle, dateText].filter(Boolean).join(' · ');

  const wb = XLSX.utils.book_new();
  const used = new Set();
  done.forEach(({ j, i, s }) => {
    const title = judgeTitle(i, j.judgeName);
    const ws = XLSX.utils.aoa_to_sheet(buildJudgeSheetRows(s, title, infoLine, sortBy));
    ws['!cols'] = [
      { wch: 7 }, { wch: 9 }, { wch: 20 }, { wch: 20 }, { wch: 11 },
      ...s.maneuvers.map(() => ({ wch: 9 })),
      ...(s.showTotals ? [{ wch: 9 }, { wch: 9 }] : []),
      { wch: 40 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, tabName(title, used));
  });

  const safe = (t) => String(t || '').replace(/[^a-zA-Z0-9 ]/g, '').trim();
  XLSX.writeFile(wb, `${safe(showName) || 'Show'} - ${safe(classTitle) || 'Class'} - Score sheet.xlsx`);
  return true;
};
