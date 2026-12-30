import React, { useEffect, useRef, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChevronDown, ChevronRight, Plus, Trash2, Lock, Upload, FileText, Loader2, Globe } from 'lucide-react';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { hasEntryData } from '@/lib/resultsUtils';
import { uploadResultsScoreSheet, resultsScoreSheetLink, deleteResultsScoreSheet } from '@/lib/resultsScoreSheetFiles';
import { cn } from '@/lib/utils';
import JudgeLinesPanel from '@/components/results/JudgeLinesPanel';
import { lineSource, classKeyOf } from '@/lib/resultsJudges';
import { v4 as uuidv4 } from 'uuid';

const SCORING_TYPES = [
  { value: 'placed', label: 'Placed' },
  { value: 'scored', label: 'Scored' },
  { value: 'timed', label: 'Timed' },
];

const STATUS_CONFIG = {
  pending: { label: 'Pending', color: 'bg-slate-100 text-slate-700' },
  'in-progress': { label: 'In Progress', color: 'bg-blue-100 text-blue-700' },
  final: { label: 'Final', color: 'bg-emerald-100 text-emerald-700' },
};

// Score sheet files for a class that has no judge assigned (so it has no judge lines).
const ScoreSheetsPanel = ({ result, classId, onChange, showId, isFinal }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const sheets = result.scoreSheets || [];

  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const rec = await uploadResultsScoreSheet(file, { userId: user?.id, showId, judgeKey: null, judgeTitle: 'Score sheet' });
      onChange(classId, { ...result, scoreSheets: [...sheets, rec], updatedAt: new Date().toISOString() });
      toast({ title: 'Score sheet uploaded', description: 'Press Save Results to keep it with this class.' });
    } catch (e) {
      toast({ title: 'Could not upload', description: e.message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };
  const open = async (f) => {
    const url = await resultsScoreSheetLink(f.path);
    if (url) window.open(url, '_blank', 'noopener'); else toast({ title: 'Could not open the file', variant: 'destructive' });
  };
  const remove = async (f) => {
    try { await deleteResultsScoreSheet(f.path); } catch (e) { toast({ title: 'Could not remove the file', description: e.message, variant: 'destructive' }); return; }
    onChange(classId, { ...result, scoreSheets: sheets.filter((x) => x.id !== f.id), updatedAt: new Date().toISOString() });
  };

  return (
    <div className="rounded-md border p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold">Score sheets</p>
        <span className="text-xs text-muted-foreground">No judge is assigned to this class.</span>
        <div className="flex-1" />
        <input type="file" accept="image/*,application/pdf" className="hidden" ref={input}
          onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={isFinal || busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Upload className="h-3 w-3 mr-1" />}
          Upload score sheet
        </Button>
      </div>
      {sheets.map((f) => (
        <div key={f.id} className="flex items-center gap-2 text-xs">
          <FileText className="h-3.5 w-3.5 text-muted-foreground" />
          <button type="button" className="truncate text-primary hover:underline" onClick={() => open(f)}>{f.fileName}</button>
          {!isFinal && (
            <Button variant="ghost" size="icon" className="h-5 w-5 ml-auto" onClick={() => remove(f)} aria-label="Remove file">
              <Trash2 className="h-3 w-3 text-muted-foreground" />
            </Button>
          )}
        </div>
      ))}
    </div>
  );
};

export const ClassResultsCard = ({ classId, result, onChange, arenaName, dayLabel, showId, lines = [], saved = {}, liveKeys, photos, rows, book, show, onSaved, onFinal, onReopen, busy, focusKey = '' }) => {
  const [isOpen, setIsOpen] = useState(!!focusKey);
  // The judge lines load after the page: open the class when its line is found.
  useEffect(() => { if (focusKey) setIsOpen(true); }, [focusKey]);
  const statusConfig = STATUS_CONFIG[result.status] || STATUS_CONFIG.pending;

  const typedHere = result.entries?.some(hasEntryData);
  const hasJudges = lines.length > 0;
  const received = lines.filter((l) => ['tablet', 'typed'].includes(lineSource(saved[l.key], liveKeys.has(l.key)))).length;
  const isPublic = lines.some((l) => saved[l.key]?.posted_at);
  // A class can be approved once there is something to show: placings or a score sheet.
  const hasData = typedHere || received > 0 || (result.scoreSheets?.length || 0) > 0 || lines.some((l) => photos[l.key]);
  const isFinal = result.status === 'final';
  // Overall results need two or more judges in the same class.
  const hasTwoJudges = lines.length > new Set(lines.map((l) => classKeyOf(l.row))).size;

  const updateEntry = (entryIdx, field, value) => {
    if (isFinal) return;
    const newEntries = [...result.entries];
    newEntries[entryIdx] = { ...newEntries[entryIdx], [field]: value };
    const newStatus = result.status === 'pending' && newEntries.some(hasEntryData) ? 'in-progress' : result.status;
    onChange(classId, { ...result, entries: newEntries, status: newStatus, updatedAt: new Date().toISOString() });
  };

  const addEntry = () => {
    if (isFinal) return;
    const nextPlacing = (result.entries?.length || 0) + 1;
    const newEntries = [...(result.entries || []), { id: uuidv4(), placing: nextPlacing, riderName: '', horseName: '', score: null, time: null, backNumber: '', notes: '' }];
    onChange(classId, { ...result, entries: newEntries, updatedAt: new Date().toISOString() });
  };

  const removeEntry = (entryIdx) => {
    if (isFinal) return;
    const newEntries = result.entries.filter((_, i) => i !== entryIdx);
    onChange(classId, { ...result, entries: newEntries, updatedAt: new Date().toISOString() });
  };

  const setScoringType = (type) => {
    if (isFinal) return;
    onChange(classId, { ...result, scoringType: type, updatedAt: new Date().toISOString() });
  };

  const entryCount = result.entries?.filter(hasEntryData).length || 0;

  return (
    <Card className={cn('transition-all', isFinal && 'border-emerald-200 bg-emerald-50/30 dark:border-emerald-900 dark:bg-emerald-950/20')}>
      <button
        type="button"
        onClick={() => setIsOpen(o => !o)}
        className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 rounded-t-lg transition-colors"
      >
        {isOpen ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
        {result.classNumber != null && <span className="font-mono text-sm font-bold text-muted-foreground w-10">#{result.classNumber}</span>}
        <span className="font-medium text-sm flex-1 truncate">{result.className}</span>
        <span className="hidden w-28 truncate text-xs text-muted-foreground md:block">{dayLabel}</span>
        <span className="hidden w-24 truncate text-xs text-muted-foreground md:block">{arenaName}</span>
        <span className="hidden w-28 md:block">
          {hasJudges
            ? <Badge variant="secondary" className="text-xs">{received} of {lines.length} <span className="ml-1 tracking-wide">{lines.map((l) => (['tablet', 'typed'].includes(lineSource(saved[l.key], liveKeys.has(l.key))) ? '✔' : '○')).join(' ')}</span></Badge>
            : entryCount > 0 && <Badge variant="secondary" className="text-xs">{entryCount} entries</Badge>}
        </span>
        <span className="hidden w-16 md:block">{isPublic && <Badge className="text-[10px] bg-sky-100 text-sky-800"><Globe className="h-3 w-3 mr-1" />Public</Badge>}</span>
        <span className="w-20"><Badge className={cn('text-[10px]', statusConfig.color)}>{statusConfig.label}</Badge></span>
      </button>

      {isOpen && (
        <CardContent className="pt-0 pb-4 px-4 space-y-3">
          {/* Meta */}
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            {dayLabel && <span>{dayLabel}</span>}
            {arenaName && <span>{arenaName}</span>}
          </div>

          {/* Controls */}
          <div className="flex items-center gap-2">
            {(!hasJudges || typedHere) && <Select value={result.scoringType || 'placed'} onValueChange={setScoringType} disabled={isFinal}>
              <SelectTrigger className="h-7 text-xs w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SCORING_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
              </SelectContent>
            </Select>}
            <div className="flex-1" />
            {hasTwoJudges && (
              // New tab, so anything typed here and not saved yet is not lost.
              <Button asChild variant="outline" size="sm" className="h-7 text-xs">
                <a href={`/horse-show-manager/results-management/${showId}/overall?key=${encodeURIComponent(classId)}`} target="_blank" rel="noopener">
                  Overall Results
                </a>
              </Button>
            )}
            {isFinal ? (
              <Button variant="outline" size="sm" className="h-7 text-xs" disabled={busy} onClick={() => onReopen(classId)}>
                Reopen
              </Button>
            ) : (
              <Button variant="default" size="sm" className="h-7 text-xs" onClick={() => onFinal(classId)} disabled={!hasData || busy}>
                <Lock className="h-3 w-3 mr-1" /> Mark Final
              </Button>
            )}
          </div>

          {hasJudges ? (
            <JudgeLinesPanel showId={showId} lines={lines} saved={saved} liveKeys={liveKeys} photos={photos}
              files={result.scoreSheets || []} isFinal={isFinal} focusKey={focusKey} rows={rows} book={book} show={show} onSaved={onSaved}
              onFiles={(scoreSheets) => onChange(classId, { ...result, scoreSheets, updatedAt: new Date().toISOString() })} />
          ) : (
            <ScoreSheetsPanel result={result} classId={classId} onChange={onChange} showId={showId} isFinal={isFinal} />
          )}

          {/* Entries table: classes without judges, and placings typed before judge lines existed. */}
          {(!hasJudges || typedHere) && <>
          {hasJudges && <p className="text-xs font-semibold">Placings typed for the whole class</p>}
          <div className="rounded-md border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-2 py-1.5 text-left text-xs font-medium w-14">Place</th>
                  <th className="px-2 py-1.5 text-left text-xs font-medium">Rider Name</th>
                  <th className="px-2 py-1.5 text-left text-xs font-medium">Horse Name</th>
                  {result.scoringType === 'scored' && <th className="px-2 py-1.5 text-left text-xs font-medium w-20">Score</th>}
                  {result.scoringType === 'timed' && <th className="px-2 py-1.5 text-left text-xs font-medium w-20">Time</th>}
                  <th className="px-2 py-1.5 text-left text-xs font-medium w-16">Back #</th>
                  {!isFinal && <th className="w-8" />}
                </tr>
              </thead>
              <tbody>
                {(result.entries || []).map((entry, idx) => (
                  <tr key={entry.id} className="border-t">
                    <td className="px-2 py-1">
                      <span className="text-xs font-mono font-bold text-muted-foreground">{entry.placing}</span>
                    </td>
                    <td className="px-2 py-1">
                      <Input
                        value={entry.riderName || ''}
                        onChange={(e) => updateEntry(idx, 'riderName', e.target.value)}
                        className="h-7 text-xs"
                        placeholder="Rider name"
                        disabled={isFinal}
                      />
                    </td>
                    <td className="px-2 py-1">
                      <Input
                        value={entry.horseName || ''}
                        onChange={(e) => updateEntry(idx, 'horseName', e.target.value)}
                        className="h-7 text-xs"
                        placeholder="Horse name"
                        disabled={isFinal}
                      />
                    </td>
                    {result.scoringType === 'scored' && (
                      <td className="px-2 py-1">
                        <Input
                          value={entry.score ?? ''}
                          onChange={(e) => updateEntry(idx, 'score', e.target.value)}
                          className="h-7 text-xs"
                          placeholder="0.0"
                          disabled={isFinal}
                        />
                      </td>
                    )}
                    {result.scoringType === 'timed' && (
                      <td className="px-2 py-1">
                        <Input
                          value={entry.time ?? ''}
                          onChange={(e) => updateEntry(idx, 'time', e.target.value)}
                          className="h-7 text-xs"
                          placeholder="0.000"
                          disabled={isFinal}
                        />
                      </td>
                    )}
                    <td className="px-2 py-1">
                      <Input
                        value={entry.backNumber || ''}
                        onChange={(e) => updateEntry(idx, 'backNumber', e.target.value)}
                        className="h-7 text-xs w-14"
                        placeholder="#"
                        disabled={isFinal}
                      />
                    </td>
                    {!isFinal && (
                      <td className="px-1 py-1">
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => removeEntry(idx)}>
                          <Trash2 className="h-3 w-3 text-muted-foreground" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!isFinal && (
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={addEntry}>
              <Plus className="h-3 w-3 mr-1" /> Add Entry
            </Button>
          )}
          </>}
        </CardContent>
      )}
    </Card>
  );
};
