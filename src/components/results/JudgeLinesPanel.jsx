// One line per judge of a class: what has arrived, upload the sheet, type the placings,
// and the same comparison views the Scoring Portal has.
import React, { useEffect, useRef, useState } from 'react';
import { Eye, FileText, Loader2, Printer, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { uploadResultsScoreSheet, resultsScoreSheetLink, deleteResultsScoreSheet } from '@/lib/resultsScoreSheetFiles';
import { resolvePostedSheetLink } from '@/lib/postedScoreSheets';
import { loadClassData, sheetForJudge } from '@/lib/classSheetData';
import { classKeyOf, lineSource } from '@/lib/resultsJudges';
import { ClassBody } from '@/components/scoring/PublicClassResults';
import JudgePlacingsEditor from '@/components/results/JudgePlacingsEditor';

const SOURCE = {
  tablet: ['Received from tablet', 'bg-emerald-100 text-emerald-800'],
  typed: ['Placings typed', 'bg-sky-100 text-sky-800'],
  scoring: ['Judge is scoring now', 'bg-amber-100 text-amber-800'],
  waiting: ['No placings yet', 'bg-slate-100 text-slate-700'],
};

// The same views as the Scoring Portal class sheet, for one scoring class.
const ClassViews = ({ showId, lines, book, saved }) => {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // Reload when any judge's placings change.
  const stamp = lines.map((l) => `${l.key}:${saved[l.key]?.completed_at || ''}`).join('|');
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const judges = lines.map((l) => l.row);
        const loaded = await loadClassData(showId, judges, book);
        if (!cancelled) { setData(judges.map((j) => sheetForJudge(loaded, book, j))); setError(null); }
      } catch (e) {
        if (!cancelled) setError(e.message || 'Could not load the score sheets.');
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showId, book?.id, stamp]);

  if (error) return <p className="text-xs text-destructive">{error}</p>;
  if (!data || data.length !== lines.length) return <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />;
  return (
    <div className="rounded-md border">
      <div className="flex items-center justify-between px-3 pt-2">
        <p className="text-xs font-semibold">{lines[0].group || 'Results'}</p>
        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs"
          onClick={() => window.open(`/horse-show-manager/scoring-portal/${showId}/class-sheet?key=${encodeURIComponent(lines[0].key)}`, '_blank')}>
          <Printer className="mr-1 h-3 w-3" /> Print score sheets
        </Button>
      </div>
      <ClassBody judges={lines.map((l) => ({ key: l.key, judgeName: l.row.judgeName }))} sheets={data} hideNotes={false} />
    </div>
  );
};

const JudgeLinesPanel = ({ showId, lines, saved, liveKeys, photos, files, onFiles, isFinal, rows, book, show, onSaved, focusKey = '' }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [busyKey, setBusyKey] = useState(null);
  const [openKey, setOpenKey] = useState(null);
  const inputs = useRef({});

  const upload = async (line, file) => {
    if (!file) return;
    setBusyKey(line.key);
    try {
      const rec = await uploadResultsScoreSheet(file, { userId: user?.id, showId, judgeKey: line.key, judgeTitle: line.title });
      onFiles([...files, rec]);
      toast({ title: 'Score sheet uploaded', description: 'Press Save Results to keep it with this class.' });
    } catch (e) {
      toast({ title: 'Could not upload', description: e.message, variant: 'destructive' });
    } finally {
      setBusyKey(null);
    }
  };
  const openLink = async (link) => {
    const url = await link;
    if (url) window.open(url, '_blank', 'noopener'); else toast({ title: 'Could not open the file', variant: 'destructive' });
  };
  const removeFile = async (f) => {
    try { await deleteResultsScoreSheet(f.path); } catch (e) { toast({ title: 'Could not remove the file', description: e.message, variant: 'destructive' }); return; }
    onFiles(files.filter((x) => x.id !== f.id));
  };

  // Files uploaded before judge lines existed carry no judge: keep them visible.
  const loose = files.filter((f) => !lines.some((l) => l.key === f.judgeKey));
  const fileRow = (f) => (
    <div key={f.id} className="flex items-center gap-2 text-xs">
      <FileText className="h-3.5 w-3.5 text-muted-foreground" />
      <button type="button" className="truncate text-primary hover:underline" onClick={() => openLink(resultsScoreSheetLink(f.path))}>{f.fileName}</button>
      <Badge className={`text-[10px] ${isFinal ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-800'}`}>{isFinal ? 'Public' : 'Waiting for approval'}</Badge>
      {!isFinal && (
        <Button type="button" variant="ghost" size="icon" className="ml-auto h-5 w-5" onClick={() => removeFile(f)} aria-label="Remove file">
          <Trash2 className="h-3 w-3 text-muted-foreground" />
        </Button>
      )}
    </div>
  );

  const classes = [...new Set(lines.map((l) => classKeyOf(l.row)))].map((ck) => lines.filter((l) => classKeyOf(l.row) === ck));

  return (
    <div className="space-y-3">
      <div className="space-y-2">
        {lines.map((line) => {
          const source = lineSource(saved[line.key], liveKeys.has(line.key));
          const [label, color] = SOURCE[source];
          // A judge who used the tablet already has a score sheet: nothing to upload or type.
          const paper = source === 'typed' || source === 'waiting';
          const photo = photos[line.key];
          return (
            <div key={line.key} ref={line.key === focusKey ? (el) => el?.scrollIntoView({ block: 'center' }) : undefined}
              className={`space-y-1.5 rounded border bg-muted/20 p-2 ${line.key === focusKey ? 'ring-2 ring-primary' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium">{line.title}{line.group ? ` · ${line.group}` : ''}</span>
                <Badge className={`text-[10px] ${color}`}>{label}</Badge>
                <div className="flex-1" />
                {photo && (
                  <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => openLink(resolvePostedSheetLink(photo))}>
                    <Eye className="mr-1 h-3 w-3" /> QR photo
                  </Button>
                )}
                {photo && (
                  <Badge className={`text-[10px] ${photo.public_ok === false ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}`}>
                    {photo.public_ok === false ? 'Waiting for approval' : 'Public'}
                  </Badge>
                )}
                {paper && !isFinal && (
                  <>
                    <input type="file" accept="image/*,application/pdf" className="hidden" ref={(el) => { inputs.current[line.key] = el; }}
                      onChange={(e) => { upload(line, e.target.files?.[0]); e.target.value = ''; }} />
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs" disabled={busyKey === line.key} onClick={() => inputs.current[line.key]?.click()}>
                      {busyKey === line.key ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <Upload className="mr-1 h-3 w-3" />}
                      Upload score sheet
                    </Button>
                    <Button type="button" variant={openKey === line.key ? 'default' : 'outline'} size="sm" className="h-7 text-xs" onClick={() => setOpenKey(openKey === line.key ? null : line.key)}>
                      Placings
                    </Button>
                  </>
                )}
              </div>
              {files.filter((f) => f.judgeKey === line.key).map(fileRow)}
              {openKey === line.key && paper && !isFinal && (
                <JudgePlacingsEditor showId={showId} line={line.row} rows={rows} book={book} show={show} onSaved={onSaved} />
              )}
            </div>
          );
        })}
        {loose.length > 0 && <div className="space-y-1.5 rounded border p-2"><p className="text-xs font-medium">Other score sheets</p>{loose.map(fileRow)}</div>}
      </div>
      {classes.filter((list) => list.some((l) => saved[l.key])).map((list) => (
        <ClassViews key={list[0].key} showId={showId} lines={list} book={book} saved={saved} />
      ))}
    </div>
  );
};

export default JudgeLinesPanel;
