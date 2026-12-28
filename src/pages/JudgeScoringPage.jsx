import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { AlertCircle, CheckCircle2, ClipboardList, Loader2 } from 'lucide-react';
import { getJudgeScoring } from '@/lib/scoringJudgeLinks';
import { formatSheetDate } from '@/lib/scoringSheetInfo';
import { compareClassNumbers } from '@/lib/showBillUtils';

const statusOf = (s) => {
  if (s.completed) return { text: 'Class completed', tone: 'bg-green-100 text-green-800' };
  if (s.horses === 0) return { text: 'Not started', tone: 'bg-muted text-muted-foreground' };
  return { text: `${s.done} of ${s.horses} horses done`, tone: 'bg-amber-100 text-amber-800' };
};

/**
 * A judge's own page, opened from the private link in their email (no login).
 * Phase 2: shows only this judge's classes and how far each one is.
 */
const JudgeScoringPage = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, data: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    getJudgeScoring(token)
      .then((data) => { if (!cancelled) setState({ loading: false, data, error: '' }); })
      .catch((err) => { if (!cancelled) setState({ loading: false, data: null, error: err.message }); });
    return () => { cancelled = true; };
  }, [token]);

  const { loading, data, error } = state;
  const sheets = [...(data?.sheets || [])].sort((a, b) =>
    compareClassNumbers(a.classNumber, b.classNumber) || String(a.date || '').localeCompare(String(b.date || '')));

  return (
    <div className="min-h-[100dvh] bg-muted/30">
      <Helmet><title>{data ? `${data.showName} - My score sheets` : 'My score sheets'}</title></Helmet>
      <div className="mx-auto max-w-3xl px-4 py-8">
        {loading ? (
          <div className="flex justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>
        ) : error ? (
          <div className="mx-auto max-w-md rounded-xl border bg-background p-6 text-center shadow-sm">
            <AlertCircle className="mx-auto mb-3 h-8 w-8 text-red-500" />
            <p className="text-base font-medium">{error}</p>
          </div>
        ) : (
          <>
            <h1 className="flex items-center gap-2 text-2xl font-semibold"><ClipboardList className="h-6 w-6" /> {data.showName}</h1>
            <p className="mb-5 mt-1 text-sm text-muted-foreground">
              Hello {data.judgeName}. {sheets.length === 0 ? 'You have no classes yet.' : `You have ${sheets.length} class${sheets.length === 1 ? '' : 'es'}. Tap a class to score it.`}
            </p>
            <div className="space-y-3">
              {sheets.map((s) => {
                const st = statusOf(s);
                return (
                  <button
                    type="button"
                    key={s.key}
                    onClick={() => navigate(`/judge-scoring/${token}/sheet?key=${encodeURIComponent(s.key)}`)}
                    className="flex w-full items-center gap-3 rounded-xl border bg-background p-4 text-left shadow-sm transition hover:border-primary hover:shadow"
                  >
                    <div className="w-12 shrink-0 text-center">
                      <div className="text-[10px] uppercase text-muted-foreground">Class</div>
                      <div className="text-lg font-semibold">{s.classNumber ?? '—'}</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{s.disciplineName}{s.goNumber ? ` · Go ${s.goNumber}` : ''}</div>
                      <div className="text-sm text-muted-foreground">
                        {[s.associationId, s.divisionName, s.date ? formatSheetDate(s.date) : ''].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${st.tone}`}>
                      {s.completed && <CheckCircle2 className="h-3.5 w-3.5" />} {st.text}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default JudgeScoringPage;
