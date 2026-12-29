import { withSubLabel } from '@/lib/scoringSubTypes';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { supabase } from '@/lib/supabaseClient';
import { useShowScoringClasses } from '@/hooks/useShowScoringClasses';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import { formatSheetDate } from '@/lib/scoringSheetInfo';
import { postScoredSheet, resolvePosterIdentity } from '@/lib/postedScoreSheets';
import { matchQrToRows } from '@/lib/manualResults';
import { isRowFinal } from '@/lib/resultsJudges';
import JudgePlacingsEditor from '@/components/results/JudgePlacingsEditor';
import { autoPostIfReady } from '@/lib/scoringPosting';

/**
 * Type one judge's results from the paper score sheet. Opened from the Scoring Portal
 * (?key=) or by scanning the QR code on the sheet (?qr=).
 */
const ScoringManualEntryPage = () => {
  const { showId } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const { isLoading, show, book, rows, canPost, viewOnly } = useShowScoringClasses(showId);
  const qrId = params.get('qr');
  const [qr, setQr] = useState(null);
  const [qrLoaded, setQrLoaded] = useState(!qrId);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!qrId) return;
    supabase.rpc('get_score_sheet_qr', { p_id: qrId }).then(({ data }) => { setQr(data || null); setQrLoaded(true); });
  }, [qrId]);

  // A QR printed from a pattern book that carries its own id: move on to the linked show.
  useEffect(() => {
    if (isLoading || rows.length > 0 || !qrId) return;
    const linked = show?.project_data?.linkedShowProjectId || show?.project_data?.linkedProjectId;
    if (linked && linked !== showId) navigate(`/horse-show-manager/scoring-portal/${linked}/enter?qr=${qrId}`, { replace: true });
  }, [isLoading, rows.length, qrId, show, showId, navigate]);

  const matches = useMemo(() => (qrId ? matchQrToRows(qr, rows) : []), [qrId, qr, rows]);
  const key = params.get('key') || (matches.length === 1 ? matches[0].key : null);
  const line = useMemo(() => rows.find((r) => r.key === key) || null, [rows, key]);

  const back = () => navigate(`/horse-show-manager/scoring-portal/${showId}`);

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !qr) return;
    setBusy(true);
    try {
      const poster = await resolvePosterIdentity(user);
      const posted = await postScoredSheet(file, qr, user.id, Date.now(), poster);
      setQr((q) => ({ ...q, posted_sheet_path: posted.path, posted_at: posted.postedAt }));
      // A judge with only a photo still counts as sent for Auto-post.
      if (line) await autoPostIfReady(showId, line.key, { rows, book, show });
      toast({ title: 'Photo uploaded' });
    } catch (e) {
      toast({ title: 'Could not upload the photo', description: e.message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const spinner = <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  const hasPhoto = !!(qr?.posted_sheet_path || qr?.posted_sheet_url);

  const body = () => {
    if (isLoading || !qrLoaded) return spinner;
    if (!line) {
      if (matches.length > 1) {
        return (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">This QR code fits more than one line. Pick the right one.</p>
            {matches.map((m) => (
              <Button key={m.key} variant="outline" className="h-auto w-full justify-start whitespace-normal py-2 text-left" onClick={() => setParams({ qr: qrId, key: m.key }, { replace: true })}>
                {withSubLabel(m.disciplineName, m)} · {m.divisionName}{m.goNumber ? ` (Go ${m.goNumber})` : ''} · {m.judgeName} · {formatSheetDate(m.date)}
              </Button>
            ))}
          </div>
        );
      }
      return <p className="py-10 text-center text-muted-foreground">No Scoring Portal line was found for this score sheet. Go to the Scoring Portal and pick the class there.</p>;
    }
    const final = isRowFinal(show?.project_data, line);

    return (
      <>
        <div className="mb-4 rounded-lg border p-4">
          <h2 className="text-lg font-semibold">{withSubLabel(line.disciplineName, line)} · {line.divisionName}{line.goNumber ? ` (Go ${line.goNumber})` : ''}</h2>
          <p className="text-sm text-muted-foreground">
            {line.classNumber != null ? `Class ${line.classNumber} · ` : ''}{line.associationId} · Judge: {line.judgeName || '—'} · {formatSheetDate(line.date)}
          </p>
          {qr && !final && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept="image/*,application/pdf" capture="environment" className="hidden" onChange={upload} />
              <Button variant="outline" size="sm" disabled={busy} onClick={() => fileRef.current?.click()}>
                <Upload className="mr-1.5 h-4 w-4" /> {hasPhoto ? 'Replace sheet photo' : 'Upload sheet photo'}
              </Button>
              {hasPhoto && <span className="text-xs text-muted-foreground">A photo is uploaded.</span>}
            </div>
          )}
        </div>

        {final ? (
          <p className="rounded-lg border bg-amber-50 p-4 text-sm text-amber-900">This class is marked Final in Results Entry, so it cannot be changed. Reopen it there first.</p>
        ) : (
          <JudgePlacingsEditor key={line.key} showId={showId} line={line} rows={rows} book={book} show={show} onSaved={back} />
        )}
      </>
    );
  };

  if (!isLoading && show && !canPost) return <NoResultsAccess />;
  if (viewOnly) return <Navigate to={`/horse-show-manager/scoring-portal/${showId}`} replace />;

  return (
    <>
      <Helmet><title>{show?.project_name || 'Show'} - Enter results</title></Helmet>
      <div className="h-[100dvh] overflow-y-auto bg-background">
        <Navigation />
        <div className="mx-auto max-w-3xl px-4 py-4">
          <Button variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground" onClick={back}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Scoring Portal
          </Button>
          <h1 className="mb-3 text-2xl font-semibold">Enter results</h1>
          {body()}
        </div>
      </div>
    </>
  );
};

export default ScoringManualEntryPage;
