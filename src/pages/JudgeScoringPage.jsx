import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { AlertCircle, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getJudgeScoring } from '@/lib/scoringJudgeLinks';
import { formatSheetDate } from '@/lib/scoringSheetInfo';
import { compareClassNumbers } from '@/lib/showBillUtils';
import { STATUS_FILTERS, filterJudgeClasses, pageOf } from '@/lib/judgeClassList';

const statusOf = (s) => {
  if (s.completed) return { text: 'Class completed', tone: 'bg-green-100 text-green-800' };
  if (s.horses === 0) return { text: 'Not started', tone: 'bg-muted text-muted-foreground' };
  return { text: `${s.done} of ${s.horses} horses done`, tone: 'bg-amber-100 text-amber-800' };
};

const START_VIEW = { search: '', status: '', date: '', page: 1 };

/**
 * A judge's own page, opened from the private link in their email (no login).
 * Phase 2: shows only this judge's classes and how far each one is.
 */
const JudgeScoringPage = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  // Kept for this tab, so coming back from a class lands on the same search and page.
  const viewKey = `judgeClassList:${token}`;
  const [view, setView] = useState(() => {
    try { return { ...START_VIEW, ...(JSON.parse(sessionStorage.getItem(viewKey)) || {}) }; } catch { return START_VIEW; }
  });
  useEffect(() => { sessionStorage.setItem(viewKey, JSON.stringify(view)); }, [viewKey, view]);
  // A new search or filter starts again at page 1.
  const change = (patch) => setView((v) => ({ ...v, page: 1, ...patch }));
  const goTo = (page) => { setView((v) => ({ ...v, page })); window.scrollTo({ top: 0 }); };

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
  const dates = [...new Set(sheets.map((s) => s.date).filter(Boolean))].sort();
  const found = filterJudgeClasses(sheets, view, formatSheetDate);
  const { items, page, pages } = pageOf(found, view.page);
  const filtering = !!(view.search || view.status || view.date);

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
            {sheets.length > 0 && (
              <div className="sticky top-0 z-10 -mx-1 mb-3 space-y-2 rounded-xl border bg-background p-3 shadow-sm">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input type="search" value={view.search} onChange={(e) => change({ search: e.target.value })}
                    placeholder="Search class number, discipline or division" aria-label="Search classes" className="h-11 pl-9 text-base" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {STATUS_FILTERS.map(([value, label]) => (
                    <button key={value} type="button" onClick={() => change({ status: value })} aria-pressed={view.status === value}
                      className={`rounded-full border px-3 py-1.5 text-sm ${view.status === value ? 'border-primary bg-primary/10 font-medium' : 'hover:bg-muted'}`}>{label}</button>
                  ))}
                  {dates.length > 1 && (
                    <select value={view.date} onChange={(e) => change({ date: e.target.value })} aria-label="Date"
                      className="h-9 rounded-lg border bg-background px-2 text-sm">
                      <option value="">All dates</option>
                      {dates.map((d) => <option key={d} value={d}>{formatSheetDate(d)}</option>)}
                    </select>
                  )}
                  {filtering && <button type="button" className="text-sm text-primary underline" onClick={() => change(START_VIEW)}>Clear</button>}
                </div>
              </div>
            )}
            {filtering && found.length === 0 && <p className="rounded-xl border bg-background p-6 text-center text-sm text-muted-foreground">No classes match.</p>}
            <div className="space-y-3">
              {items.map((s) => {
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
            {pages > 1 && (
              <div className="mt-4 flex items-center justify-between gap-2">
                <Button type="button" variant="outline" disabled={page <= 1} onClick={() => goTo(page - 1)}>
                  <ChevronLeft className="mr-1 h-4 w-4" /> Back
                </Button>
                <span className="text-sm text-muted-foreground">Page {page} of {pages} · {found.length} classes</span>
                <Button type="button" variant="outline" disabled={page >= pages} onClick={() => goTo(page + 1)}>
                  Next <ChevronRight className="ml-1 h-4 w-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default JudgeScoringPage;
