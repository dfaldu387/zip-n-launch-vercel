// Posted Scoring Portal classes on the public Results page: search, filter, and open a class.
import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Eye, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatSheetDate } from '@/lib/scoringSheetInfo';
import { ordinal } from '@/lib/scoreMath';
import { judgeTitle, groupPublicClasses, backNumbersOf, sortLines } from '@/lib/classSheetRows';
import { photosForClass } from '@/lib/manualResults';
import { filesForClass } from '@/lib/resultsUtils';
import PublicPlacingsTable from '@/components/results/PublicPlacingsTable';
import { ScoreTable, PlacingsTable, BackCompare, ClassSummary, BackSearchBar, sheetsForBack, linesForBack } from '@/components/scoring/ClassSheetTables';
import { compareClassNumbers } from '@/lib/showBillUtils';

const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

const Toggle = ({ options, value, onChange }) => options.map(([v, label]) => (
  <button
    key={v}
    type="button"
    onClick={() => onChange(v)}
    className={`rounded-md border px-2.5 py-1 text-sm ${value === v ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}
  >
    {label}
  </button>
));

export const ClassBody = ({ judges, sheets, judgeFilter, backSearch = '', photos = [], onOpenPhoto, files = [], onOpenFile, hideNotes = true }) => {
  // A class without scores has nothing but back numbers to show.
  const hasSheets = sheets.some((s) => s.showTotals || s.maneuvers.length > 0);
  const [view, setView] = useState('placings');
  const [sortBy, setSortBy] = useState('placing');
  const [back, setBack] = useState(backSearch);
  const shown = judges.map((j, i) => ({ j, i, s: sheets[i] })).filter(({ j }) => !judgeFilter || j.judgeName === judgeFilter);

  return (
    <div className="border-t px-3 pb-4 pt-3">
      {(photos.some(Boolean) || files.length > 0) && (
        <div className="mb-3 flex flex-wrap gap-2">
          {judges.map((j, i) => photos[i] && (
            <Button key={j.key} size="sm" variant="outline" onClick={() => onOpenPhoto(photos[i])}>
              <Eye className="mr-1.5 h-4 w-4" /> View score sheet · {judgeTitle(i, j.judgeName)}
            </Button>
          ))}
          {files.map((f) => (
            <Button key={f.id} size="sm" variant="outline" onClick={() => onOpenFile(f)}>
              <Eye className="mr-1.5 h-4 w-4" /> View score sheet{f.judgeTitle && f.judgeTitle !== 'Score sheet' ? ` · ${f.judgeTitle}` : ''}
            </Button>
          ))}
        </div>
      )}
      {hasSheets && (
        <div className="flex flex-wrap items-center gap-1">
          <Toggle options={[['placings', 'Placings'], ['sheets', 'Score sheets'], ['backs', 'Compare back #']]} value={view} onChange={setView} />
          {view === 'sheets' && (
            <span className="ml-3 flex items-center gap-1">
              <span className="text-sm text-muted-foreground">Sort:</span>
              <Toggle options={[['placing', 'Placing'], ['order', 'Work order']]} value={sortBy} onChange={setSortBy} />
            </span>
          )}
        </div>
      )}
      {hasSheets && <BackSearchBar value={back} onChange={setBack} sheets={sheets} />}
      {view === 'placings' && <PlacingsTable judges={judges} sheets={sheetsForBack(sheets, back)} filtered={!!back.trim()} />}
      {view === 'sheets' && shown.map(({ j, i, s }) => (
        <div key={j.key} className="mt-4">
          <h3 className="text-base font-semibold">{judgeTitle(i, j.judgeName)}</h3>
          <ScoreTable sheet={s} lines={sortLines(linesForBack(s.lines, back), sortBy)} withDescriptions={i === shown[shown.length - 1].i} hideNotes={hideNotes} />
        </div>
      ))}
      {view === 'backs' && <BackCompare judges={judges} sheets={sheets} value={back} onChange={setBack} hideNotes={hideNotes} />}
      {sheets.some((s) => s.showTotals) && <ClassSummary judges={judges} sheets={sheets} />}
    </div>
  );
};

// legacy = classes typed as one whole-class table (no judge lines); they sit in the same list.
const PublicClassResults = ({ publicSheets, photos = [], onOpenPhoto, fileClasses = [], onOpenFile, legacy = [] }) => {
  const classes = useMemo(() => {
    const own = groupPublicClasses(publicSheets);
    const old = legacy.map((r) => ({
      classKey: `legacy-${r.itemId}`,
      legacy: r,
      info: { classNumber: r.classNumber ?? null, association: '', discipline: r.className || '', division: '', go: null, date: null, dayLabel: r.dayLabel || '', arenaName: r.arenaName || '', scheduleItemId: r.itemId },
      judges: [],
      sheets: [],
    }));
    return [...own, ...old].sort((a, b) => compareClassNumbers(a.info.classNumber, b.info.classNumber));
  }, [publicSheets, legacy]);
  const [search, setSearch] = useState('');
  const [discipline, setDiscipline] = useState('');
  const [division, setDivision] = useState('');
  const [judge, setJudge] = useState('');
  const [day, setDay] = useState('');
  const [arena, setArena] = useState('');
  const [open, setOpen] = useState(null);

  const needle = search.trim().toLowerCase();
  const visible = classes.filter((c) => {
    if (discipline && c.info.discipline !== discipline) return false;
    if (division && c.info.division !== division) return false;
    if (judge && !c.judges.some((j) => j.judgeName === judge)) return false;
    if (day && c.info.dayLabel !== day) return false;
    if (arena && c.info.arenaName !== arena) return false;
    if (!needle) return true;
    return `${c.info.classNumber ?? ''} ${c.info.association} ${c.info.discipline} ${c.info.division}`.toLowerCase().includes(needle)
      || backNumbersOf(c.sheets).some((b) => b.toLowerCase() === needle);
  });

  // Back number typed in the search box: which classes is that horse in, and where did it place?
  const horseClasses = needle
    ? classes.flatMap((c) => {
        if (c.legacy) return [];
        const places = c.sheets.map((sh, i) => ({ judge: c.judges[i], line: sh.lines.find((l) => String(l.backNumber).toLowerCase() === needle) })).filter((x) => x.line);
        return places.length ? [{ c, places }] : [];
      })
    : [];
  const classLabel = (c) => `${c.info.association} ${c.info.discipline} · ${c.info.division}${c.info.go ? ` (Go ${c.info.go})` : ''}`;
  const openClass = (c) => {
    // The filters could hide the class, so clear them before opening it.
    setDiscipline(''); setDivision(''); setJudge(''); setDay(''); setArena('');
    setOpen(c.classKey);
    setTimeout(() => document.getElementById(`class-${c.classKey}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
  };
  const placeText = (line) => (line.placing ? ordinal(line.placing) : line.status === 'no_time' ? 'NT' : line.status === 'dq' ? 'DQ' : '—');

  const select = (value, set, all, options) => (
    <select value={value} onChange={(e) => set(e.target.value)} className="rounded-md border bg-background px-3 py-2 text-sm">
      <option value="">{all}</option>
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Class Results</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search class, division or back number…"
              className="w-full rounded-md border bg-background py-2 pl-9 pr-3 text-sm outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
          {select(day, setDay, 'All days', [...new Set(classes.map((c) => c.info.dayLabel).filter(Boolean))])}
          {select(arena, setArena, 'All arenas', uniq(classes.map((c) => c.info.arenaName)))}
          {select(discipline, setDiscipline, 'All disciplines', uniq(classes.map((c) => c.info.discipline)))}
          {select(division, setDivision, 'All divisions', uniq(classes.map((c) => c.info.division)))}
          {select(judge, setJudge, 'All judges', uniq(classes.flatMap((c) => c.judges.map((j) => j.judgeName))))}
        </div>
        {horseClasses.length > 0 && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
            <p className="mb-2 text-sm font-semibold">Back # {search.trim()} is in {horseClasses.length} class{horseClasses.length === 1 ? '' : 'es'}</p>
            <div className="flex flex-wrap gap-2">
              {horseClasses.map(({ c, places }) => (
                <button key={c.classKey} type="button" onClick={() => openClass(c)} className="rounded-md border bg-background px-2.5 py-1.5 text-left text-xs hover:bg-muted">
                  <span className="block font-medium">{c.info.classNumber != null ? `#${c.info.classNumber} ` : ''}{classLabel(c)}</span>
                  <span className="block text-muted-foreground">{places.map((x, i) => `${places.length > 1 ? `${judgeTitle(c.judges.indexOf(x.judge), x.judge.judgeName)}: ` : 'Placed '}${placeText(x.line)}`).join(' · ')}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="text-sm text-muted-foreground">{visible.length} of {classes.length} class{classes.length === 1 ? '' : 'es'}</p>

        {visible.map((c) => {
          const isOpen = open === c.classKey;
          const Icon = isOpen ? ChevronDown : ChevronRight;
          return (
            <div key={c.classKey} id={`class-${c.classKey}`} className="rounded-lg border scroll-mt-4">
              <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left hover:bg-muted/40" onClick={() => setOpen(isOpen ? null : c.classKey)}>
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                {c.info.classNumber != null && <span className="font-mono text-sm text-muted-foreground">#{c.info.classNumber}</span>}
                <span className="text-sm font-medium">
                  {c.legacy ? c.info.discipline : `${c.info.association} ${c.info.discipline} · ${c.info.division}${c.info.go ? ` (Go ${c.info.go})` : ''}`}
                </span>
                {c.info.date && <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground">{formatSheetDate(c.info.date)}</span>}
              </button>
              {isOpen && c.legacy && (
                <div className="border-t px-3 pb-4 pt-3">
                  {filesForClass(fileClasses, c.info).length > 0 && (
                    <div className="mb-3 flex flex-wrap gap-2">
                      {filesForClass(fileClasses, c.info).map((f) => (
                        <Button key={f.id} size="sm" variant="outline" onClick={() => onOpenFile(f)}>
                          <Eye className="mr-1.5 h-4 w-4" /> View score sheet{f.judgeTitle && f.judgeTitle !== 'Score sheet' ? ` · ${f.judgeTitle}` : ''}
                        </Button>
                      ))}
                    </div>
                  )}
                  <PublicPlacingsTable result={c.legacy} />
                </div>
              )}
              {isOpen && !c.legacy && (
                <ClassBody photos={photosForClass(photos, c.info, c.judges)} onOpenPhoto={onOpenPhoto} files={filesForClass(fileClasses, c.info)} onOpenFile={onOpenFile} judges={c.judges} sheets={c.sheets} judgeFilter={judge} backSearch={backNumbersOf(c.sheets).find((b) => b.toLowerCase() === needle) || ''} />
              )}
            </div>
          );
        })}
        {visible.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nothing matches those filters.</p>}
      </CardContent>
    </Card>
  );
};

export default PublicClassResults;
