import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ScoringSheetPage from '@/pages/ScoringSheetPage';
import { getJudgeScoring } from '@/lib/scoringJudgeLinks';
import { createJudgeDb } from '@/lib/judgeDb';
import { setScoringBackend } from '@/lib/scoringDb';

/**
 * One score sheet on a judge's own page (private link, no login). It is the same score sheet
 * screen the show manager uses; only its database is switched to the judge database, which asks
 * the judge-scoring function for everything and is limited to this judge's own sheets.
 */
const JudgeSheetPage = () => {
  const { token } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const key = params.get('key');
  const homePath = `/judge-scoring/${token}`;
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setScoringBackend(createJudgeDb(token, homePath));
    setReady(true);
    return () => { setScoringBackend(null); };
  }, [token, homePath]);

  useEffect(() => {
    let cancelled = false;
    getJudgeScoring(token)
      .then((data) => { if (!cancelled) setState({ loading: false, data, error: '' }); })
      .catch((err) => { if (!cancelled) setState({ loading: false, data: null, error: err.message }); });
    return () => { cancelled = true; };
  }, [token]);

  const { data } = state;
  const judgeContext = useMemo(() => {
    const sheet = data?.sheets?.find((s) => s.key === key);
    return sheet ? { showId: data.showId, showName: data.showName, sheet, homePath } : null;
  }, [data, key, homePath]);

  if (state.loading || !ready) {
    return <div className="flex min-h-[100dvh] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;
  }
  if (state.error || !judgeContext) {
    return (
      <div className="mx-auto mt-16 max-w-md rounded-xl border bg-background p-6 text-center shadow-sm">
        <AlertCircle className="mx-auto mb-3 h-8 w-8 text-red-500" />
        <p className="text-base font-medium">{state.error || 'This score sheet was not found in your classes.'}</p>
        {!state.error && <Button className="mt-4" onClick={() => navigate(homePath)}>Back to my classes</Button>}
      </div>
    );
  }
  return <ScoringSheetPage judgeContext={judgeContext} />;
};

export default JudgeSheetPage;
