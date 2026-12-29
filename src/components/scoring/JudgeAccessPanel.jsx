import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Mail, Power, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { isEmail, judgeNamesOf, loadJudgeLinks, refreshJudgeSheets, sendJudgeLink, setJudgeLinkActive } from '@/lib/scoringJudgeLinks';
import { listStaffJudges } from '@/lib/scoringClasses';

const sentText = (iso) => {
  try { return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return ''; }
};

/**
 * Scoring Portal > "Judge access": email each judge a private link so they can score on
 * their own tablet (the judge page itself comes in Phase 2). Send / Resend makes a new
 * link and the older one stops working. Turn off stops the saved link.
 */
const JudgeAccessPanel = ({ showId, rows, show, book }) => {
  const { toast } = useToast();
  const judges = useMemo(() => judgeNamesOf(rows), [rows]);
  const [open, setOpen] = useState(false);
  const [links, setLinks] = useState({});
  const [emails, setEmails] = useState({});
  const [busy, setBusy] = useState(null);
  const [loaded, setLoaded] = useState(false);
  // Email already typed in Officials & Staff, offered until one is saved with the link.
  const staffEmails = useMemo(() => Object.fromEntries(
    [...listStaffJudges(book?.project_data), ...listStaffJudges(show?.project_data)]
      .filter((j) => j.email).map((j) => [j.name, j.email]),
  ), [show, book]);

  useEffect(() => {
    if (!open || loaded || !showId) return undefined;
    let cancelled = false;
    loadJudgeLinks(showId)
      .then((l) => {
        if (cancelled) return;
        setLinks(l);
        setEmails(Object.fromEntries(Object.entries(l).map(([name, row]) => [name, row.email])));
        setLoaded(true);
        // The schedule may have changed since the link was sent: keep each judge's class list current.
        refreshJudgeSheets(showId, rows, l, book).catch(() => {});
      })
      .catch((err) => { console.error('Could not load judge links:', err); toast({ title: 'Could not load judge access', description: 'Please try again.', variant: 'destructive' }); });
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loaded, showId, toast]);

  if (judges.length === 0) return null;

  const refresh = async () => { setLinks(await loadJudgeLinks(showId)); };

  const send = async (name) => {
    setBusy(name);
    try {
      await sendJudgeLink(showId, name, emails[name] ?? staffEmails[name], rows, book);
      await refresh();
      toast({ title: 'Link sent', description: `${name} will get an email with a private link.` });
    } catch (err) {
      toast({ title: 'Could not send the link', description: err.message, variant: 'destructive' });
    } finally { setBusy(null); }
  };

  const toggle = async (name, active) => {
    setBusy(name);
    try {
      await setJudgeLinkActive(showId, name, active);
      await refresh();
      toast({ title: active ? 'Link turned on' : 'Link turned off', description: active ? 'The last link works again.' : `${name}'s link no longer works.` });
    } catch (err) {
      toast({ title: 'Could not change the link', description: err.message, variant: 'destructive' });
    } finally { setBusy(null); }
  };

  return (
    <div className="mb-4 rounded-xl border bg-muted/30">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium">
        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        <UserCheck className="h-4 w-4" /> Judge access
        <span className="text-xs font-normal text-muted-foreground">Email each judge a private link to score on their own tablet</span>
      </button>
      {open && (
        <div className="space-y-2 border-t px-3 py-3">
          {!loaded ? (
            <div className="flex justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : judges.map((name) => {
            const link = links[name];
            const email = emails[name] ?? staffEmails[name] ?? '';
            const off = link && !link.is_active;
            const isBusy = busy === name;
            return (
              <div key={name} className="flex flex-wrap items-center gap-2 rounded-lg bg-background px-3 py-2 shadow-sm">
                <span className="w-44 shrink-0 text-sm font-medium">{name}</span>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmails((prev) => ({ ...prev, [name]: e.target.value }))}
                  placeholder="judge@email.com"
                  className="h-8 w-64 text-sm"
                  aria-label={`Email for ${name}`}
                />
                <Button type="button" size="sm" className="h-8 gap-1" disabled={isBusy || !isEmail(email)} onClick={() => send(name)}>
                  {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                  {link?.sent_at ? 'Resend link' : 'Send link'}
                </Button>
                {link && (
                  <Button type="button" size="sm" variant="outline" className="h-8 gap-1" disabled={isBusy} onClick={() => toggle(name, !!off)}>
                    <Power className="h-3.5 w-3.5" /> {off ? 'Turn on' : 'Turn off'}
                  </Button>
                )}
                <span className="text-xs text-muted-foreground">
                  {!link?.sent_at ? 'Not sent' : off ? `Off (sent ${sentText(link.sent_at)})` : `Sent ${sentText(link.sent_at)}`}
                </span>
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground">Sending again makes a new link, and the older link stops working.</p>
        </div>
      )}
    </div>
  );
};

export default JudgeAccessPanel;
