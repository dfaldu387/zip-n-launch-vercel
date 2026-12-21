import React, { useState, useEffect } from 'react';
import { Users, UserPlus, Shield, Crown, X, Mail, Plus, Loader2, ChevronDown, CheckCircle2, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { cn } from '@/lib/utils';
import { SHOW_SECTIONS, SECTION_ALSO_OPENED_BY } from '@/lib/showSections';

const sameEmail = (a, b) => (a || '').toLowerCase() === (b || '').toLowerCase();
const isFull = (a) => (a.role || 'full_admin') === 'full_admin';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Manage Access for one show. Used by the Horse Show Manager list (whole list)
 * and by each tool card on the show workspace (`focusSection` = that tool).
 *
 * show          the project row (needs id, project_name, user_id, admins)
 * focusSection  optional section key: show who can open that tool and add people to it
 * readOnly      view the list only (Section Admins)
 * onSaved       called with the saved admins array
 */
const ManageAccessDialog = ({ show, open, onClose, onSaved, focusSection = null, readOnly = false }) => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [pendingAdmins, setPendingAdmins] = useState([]);
  // The "add an admin" form: first name, last name, email. The email is checked against the
  // member list on the server; the list itself is never sent to the browser.
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [lookup, setLookup] = useState({ email: '', status: 'idle', userId: null }); // idle | checking | member | non | error
  const [isSaving, setIsSaving] = useState(false);
  // Which admin rows are open, and which admin is waiting for "Yes, remove" (Robert 2026-12-14:
  // no one-click delete, and rows open one by one instead of one long scrolling list).
  const [expanded, setExpanded] = useState({});
  const [confirmEmail, setConfirmEmail] = useState(null);

  const focusTitle = focusSection ? SHOW_SECTIONS.find((s) => s.key === focusSection)?.title : null;

  useEffect(() => {
    if (!open || !show) return;
    // Older entries (saved before role/sections existed) are Full Admins.
    setPendingAdmins(Array.isArray(show.admins) ? show.admins.map((a) => ({ role: 'full_admin', sections: [], ...a })) : []);
    setFirstName(''); setLastName(''); setEmailInput('');
    setLookup({ email: '', status: 'idle', userId: null });
    setExpanded({});
    setConfirmEmail(null);
    if (readOnly) return;
    // Someone invited earlier may have joined since: show them as a verified member now.
    const waiting = (Array.isArray(show.admins) ? show.admins : []).filter((a) => a.invited && !a.user_id && a.email);
    if (waiting.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const a of waiting) {
        const { data } = await supabase.rpc('check_member_email', { p_email: a.email });
        if (cancelled) return;
        if (data?.isMember && data.userId) {
          setPendingAdmins((prev) => prev.map((p) => (sameEmail(p.email, a.email) ? { ...p, user_id: data.userId, invited: false } : p)));
        }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, show?.id]);

  // Check the typed email (after a short pause so it is not asked on every key).
  useEffect(() => {
    const email = emailInput.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) { setLookup({ email, status: 'idle', userId: null }); return undefined; }
    setLookup({ email, status: 'checking', userId: null });
    let cancelled = false;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('check_member_email', { p_email: email });
      if (cancelled) return;
      if (error) setLookup({ email, status: 'error', userId: null });
      else setLookup({ email, status: data?.isMember ? 'member' : 'non', userId: data?.userId || null });
    }, 450);
    return () => { cancelled = true; clearTimeout(t); };
  }, [emailInput]);

  const ownerIsMe = !!show?.user_id && show.user_id === user?.id;
  const ownerName = ownerIsMe ? (user?.user_metadata?.full_name || user?.email) : null;

  const handleAdd = (u) => {
    // A newly added admin opens so the role can be picked right away.
    if (!focusSection) setExpanded((prev) => ({ ...prev, [(u.email || '').toLowerCase()]: true }));
    setPendingAdmins((prev) => {
      const existing = prev.find((a) => sameEmail(a.email, u.email));
      if (existing) {
        // Already a Section Admin elsewhere: give them this section too.
        if (focusSection && existing.role === 'section_admin' && !(existing.sections || []).includes(focusSection)) {
          return prev.map((a) => (a === existing ? { ...a, sections: [...(a.sections || []), focusSection] } : a));
        }
        return prev;
      }
      return [...prev, {
        user_id: u.user_id,
        email: u.email,
        full_name: u.full_name,
        // Not a member yet: saved as an invite. Access starts when they join with this email.
        ...(u.invited ? { invited: true } : {}),
        added_at: new Date().toISOString(),
        added_by: user.id,
        // From a tool card the new person is scoped to that tool only.
        role: focusSection ? 'section_admin' : 'full_admin',
        sections: focusSection ? [focusSection] : [],
      }];
    });
  };

  const handleRemove = (email) => {
    setConfirmEmail(null);
    setPendingAdmins((prev) => prev.filter((a) => !sameEmail(a.email, email)));
  };

  // From a tool card, "remove" only takes this tool away; if it was their last tool they leave the list.
  const handleRemoveFromSection = (email) => {
    setConfirmEmail(null);
    setPendingAdmins((prev) => prev.flatMap((a) => {
      if (!sameEmail(a.email, email)) return [a];
      const left = (a.sections || []).filter((s) => s !== focusSection);
      return left.length === 0 ? [] : [{ ...a, sections: left }];
    }));
  };

  const handleSetRole = (email, role) => setPendingAdmins((prev) => prev.map((a) => (
    sameEmail(a.email, email) ? { ...a, role, sections: role === 'full_admin' ? [] : a.sections, viewOnly: role === 'full_admin' ? false : !!a.viewOnly } : a
  )));

  const handleToggleViewOnly = (email) => setPendingAdmins((prev) => prev.map((a) => (
    sameEmail(a.email, email) ? { ...a, viewOnly: !a.viewOnly } : a
  )));

  const handleToggleSection = (email, key) => setPendingAdmins((prev) => prev.map((a) => {
    if (!sameEmail(a.email, email)) return a;
    const has = (a.sections || []).includes(key);
    return { ...a, sections: has ? a.sections.filter((s) => s !== key) : [...(a.sections || []), key] };
  }));

  const handleSave = async () => {
    setIsSaving(true);
    const previous = Array.isArray(show.admins) ? show.admins : [];
    // The database only lets the owner or a Full Admin through.
    const { error } = await supabase.rpc('set_show_admins', { p_show_id: show.id, p_admins: pendingAdmins });
    if (error) {
      toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
      setIsSaving(false);
      return;
    }
    toast({ title: 'Access updated', description: `${pendingAdmins.length} admin(s) saved.` });

    // Email only people who are new or whose role / sections changed.
    const grantedByName = user.user_metadata?.full_name || user.email;
    const toNotify = pendingAdmins.filter((a) => {
      const prev = previous.find((p) => sameEmail(p.email, a.email));
      if (!prev) return true;
      const prevSections = JSON.stringify((prev.sections || []).slice().sort());
      const nextSections = JSON.stringify((a.sections || []).slice().sort());
      return (prev.role || 'full_admin') !== a.role || prevSections !== nextSections;
    });
    if (toNotify.length > 0) {
      Promise.all(toNotify.map((a) => supabase.functions.invoke('send-admin-access-email', {
        body: {
          recipientEmail: a.email,
          recipientName: a.full_name,
          role: a.role,
          sectionTitles: (a.sections || []).map((key) => SHOW_SECTIONS.find((s) => s.key === key)?.title || key),
          showId: show.id,
          showName: show.project_name || 'Untitled Show',
          grantedByName,
        },
      }))).catch((err) => console.error('send-admin-access-email failed:', err));
    }
    onSaved?.(pendingAdmins);
    setIsSaving(false);
    onClose();
  };

  // ── list pieces ──
  const PersonLine = ({ a, children }) => (
    <div className="px-3 py-2 bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 rounded-md">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium truncate">{a.full_name || (a.invited ? 'No account yet (not a member)' : '(no name)')}</p>
          <p className="text-xs text-muted-foreground truncate flex items-center gap-1"><Mail className="h-3 w-3" /> {a.email}</p>
        </div>
        {children}
      </div>
    </div>
  );

  // Two steps: the X only asks "Remove this admin?"; nothing is removed until Yes is pressed.
  const RemoveButton = ({ email, onClick, title }) => (
    confirmEmail === email ? (
      <span className="flex items-center gap-1.5 shrink-0 text-[11px]">
        <span className="text-red-700 font-medium">Remove this admin?</span>
        <button type="button" onClick={onClick}
          className="px-2 py-0.5 rounded bg-red-600 text-white hover:bg-red-700">Yes</button>
        <button type="button" onClick={() => setConfirmEmail(null)}
          className="px-2 py-0.5 rounded border text-muted-foreground hover:bg-muted">No</button>
      </span>
    ) : (
      <button type="button" onClick={() => setConfirmEmail(email)} title={title}
        className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0">
        <X className="h-4 w-4" />
      </button>
    )
  );

  const fullAdmins = pendingAdmins.filter(isFull);
  // Some sections are also opened through other sections (Scoring Portal via Results Entry / Patterns & Scoresheets).
  const focusKeys = focusSection ? [focusSection, ...(SECTION_ALSO_OPENED_BY[focusSection] || [])] : [];
  const sectionPeople = focusSection ? pendingAdmins.filter((a) => !isFull(a) && (a.sections || []).some((s) => focusKeys.includes(s))) : [];

  const typedEmail = emailInput.trim().toLowerCase();
  const existingEntry = pendingAdmins.find((a) => sameEmail(a.email, typedEmail));
  // From a tool card, a Section Admin of another tool can still be given this one.
  const alreadyThere = !!existingEntry && !(focusSection && !isFull(existingEntry) && !(existingEntry.sections || []).some((s) => focusKeys.includes(s)));
  const lookupReady = lookup.email === typedEmail && (lookup.status === 'member' || lookup.status === 'non');
  const canAddTyped = !alreadyThere && lookupReady;

  const handleAddTyped = () => {
    if (!canAddTyped) return;
    const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
    if (lookup.status === 'member') {
      handleAdd({ user_id: lookup.userId, email: typedEmail, full_name: fullName || typedEmail });
    } else {
      handleAdd({ email: typedEmail, full_name: fullName || typedEmail, invited: true });
    }
    setFirstName(''); setLastName(''); setEmailInput('');
    setLookup({ email: '', status: 'idle', userId: null });
  };

  // New people who are not members: the Save button says it will also send the invite.
  const previousEmails = new Set((Array.isArray(show?.admins) ? show.admins : []).map((a) => (a.email || '').toLowerCase()));
  const newInvites = pendingAdmins.filter((a) => a.invited && !a.user_id && !previousEmails.has((a.email || '').toLowerCase()));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {/* Header and Save row stay fixed; only the middle scrolls, so Save Access never disappears. */}
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col gap-3 overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-blue-600" />
            {focusTitle ? `Admins — ${focusTitle}` : 'Manage Access'}
          </DialogTitle>
          <DialogDescription>
            {show?.project_name || 'Untitled Show'} — {readOnly ? 'who can open this show.' : 'admins can edit but cannot delete the show.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 flex-1 min-h-0 overflow-y-auto pr-1">
          {/* Owner — always has everything */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900">
            <Crown className="h-4 w-4 text-amber-600 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium truncate">{ownerName || 'Show owner'}</p>
              <p className="text-[11px] text-muted-foreground">Owner — full access to everything</p>
            </div>
          </div>

          {focusSection ? (
            <>
              <div>
                <h4 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                  <Shield className="h-4 w-4 text-muted-foreground" /> Full Admins ({fullAdmins.length})
                </h4>
                {fullAdmins.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic px-2 py-2">No Full Admins. They would have access to every section.</p>
                ) : (
                  <div className="space-y-2">
                    {fullAdmins.map((a) => <PersonLine key={a.email} a={a}><span className="text-[11px] text-muted-foreground shrink-0">All sections</span></PersonLine>)}
                  </div>
                )}
              </div>
              <div>
                <h4 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                  <Shield className="h-4 w-4 text-emerald-600" /> Section Admins for {focusTitle} ({sectionPeople.length})
                </h4>
                {sectionPeople.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic px-2 py-3 bg-muted/40 rounded-md">No one is assigned only to this section yet.</p>
                ) : (
                  <div className="space-y-2">
                    {sectionPeople.map((a) => (
                      <PersonLine key={a.email} a={a}>
                        {(a.sections || []).includes(focusSection)
                          ? (!readOnly && <RemoveButton email={a.email} title="Remove from this section" onClick={() => handleRemoveFromSection(a.email)} />)
                          : (
                            <span className="text-[11px] text-muted-foreground shrink-0 text-right">
                              via {(a.sections || []).filter((s) => focusKeys.includes(s)).map((s) => SHOW_SECTIONS.find((x) => x.key === s)?.title || s).join(', ')}
                            </span>
                          )}
                      </PersonLine>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div>
              <h4 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                <Shield className="h-4 w-4 text-muted-foreground" /> Current Admins ({pendingAdmins.length})
              </h4>
              {pendingAdmins.length === 0 ? (
                <p className="text-xs text-muted-foreground italic px-2 py-3 bg-muted/40 rounded-md">No admins yet. Add users below to share access.</p>
              ) : (
                <div className="space-y-2">
                  {pendingAdmins.map((a) => {
                    const key = (a.email || '').toLowerCase();
                    const open = !!expanded[key];
                    const summary = (isFull(a) ? 'Full Admin' : `Section Admin · ${(a.sections || []).length} section${(a.sections || []).length === 1 ? '' : 's'}${a.viewOnly ? ' · View only' : ''}`)
                      + (a.invited && !a.user_id ? ' · Invited' : '');
                    return (
                    <div key={a.email} className="px-3 py-2 bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 rounded-md">
                      <div className="flex items-center justify-between gap-2">
                        <button type="button" onClick={() => setExpanded((prev) => ({ ...prev, [key]: !open }))}
                          className="min-w-0 flex-1 flex items-center gap-2 text-left" aria-expanded={open}>
                          <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium truncate">{a.full_name || (a.invited ? 'No account yet (not a member)' : '(no name)')}</span>
                            <span className="block text-xs text-muted-foreground truncate"><Mail className="h-3 w-3 inline mr-1" />{a.email}</span>
                          </span>
                          <span className="text-[11px] text-blue-700 dark:text-blue-300 shrink-0">{summary}</span>
                        </button>
                        {!readOnly && a.source !== 'step8' && <RemoveButton email={a.email} title="Remove admin" onClick={() => handleRemove(a.email)} />}
                      </div>
                      {open && (<>
                      {a.source === 'step8' && (
                        <p className="text-[11px] text-muted-foreground mt-1">
                          Set in Step 8 (Admin / Second Admin / Owner) of the show. Change it there. Full access to everything.
                        </p>
                      )}
                      <div className="flex items-center gap-1 mt-2">
                        {['full_admin', 'section_admin'].map((role) => (
                          <button key={role} type="button" disabled={readOnly || a.source === 'step8'}
                            onClick={() => handleSetRole(a.email, role)}
                            className={cn('text-[11px] px-2 py-1 rounded-full border transition-colors',
                              (role === 'full_admin' ? isFull(a) : a.role === 'section_admin')
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white dark:bg-transparent text-muted-foreground border-blue-200 dark:border-blue-800')}>
                            {role === 'full_admin' ? 'Full Admin' : 'Section Admin'}
                          </button>
                        ))}
                      </div>
                      {a.role === 'section_admin' && (
                        <div className="flex flex-wrap gap-1 mt-2 pt-2 border-t border-blue-100 dark:border-blue-900">
                          {SHOW_SECTIONS.map((sec) => {
                            const checked = (a.sections || []).includes(sec.key);
                            return (
                              <button key={sec.key} type="button" disabled={readOnly}
                                onClick={() => handleToggleSection(a.email, sec.key)}
                                className={cn('text-[11px] px-2 py-1 rounded-full border transition-colors',
                                  checked ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-white dark:bg-transparent text-muted-foreground border-muted-foreground/30')}>
                                {sec.title}
                              </button>
                            );
                          })}
                          <label className="flex items-center gap-2 w-full mt-2 text-[11px] text-muted-foreground">
                            <input type="checkbox" className="h-3.5 w-3.5" disabled={readOnly} checked={!!a.viewOnly} onChange={() => handleToggleViewOnly(a.email)} />
                            <span><b>View only in the Scoring Portal</b> (can see all scores, cannot change them)</span>
                          </label>
                          {(a.sections || []).length === 0 && (
                            <p className="text-[11px] text-amber-600 w-full mt-1">Pick at least one section, or they won't be able to access anything.</p>
                          )}
                        </div>
                      )}
                      </>)}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {!readOnly && (
            <div>
              <h4 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                <UserPlus className="h-4 w-4 text-muted-foreground" />
                {focusTitle ? `Add a Section Admin for ${focusTitle}` : 'Add New Admin'}
              </h4>
              <div className="grid grid-cols-2 gap-2 mb-2">
                <Input placeholder="First name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
                <Input placeholder="Last name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
              </div>
              <div className="flex gap-2">
                <Input type="email" placeholder="Email address" value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddTyped(); } }} />
                <Button type="button" variant="outline" onClick={handleAddTyped} disabled={!canAddTyped} className="shrink-0">
                  <Plus className="h-4 w-4 mr-1" /> Add
                </Button>
              </div>
              {/* The answer for the typed email. Only "member or not" is ever shown, never a member list. */}
              <div className="mt-1.5 min-h-[20px] text-xs">
                {alreadyThere && EMAIL_RE.test(typedEmail) && (
                  <span className="text-muted-foreground">This person is already an admin.</span>
                )}
                {!alreadyThere && lookup.email === typedEmail && lookup.status === 'checking' && (
                  <span className="text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Checking membership…</span>
                )}
                {!alreadyThere && lookup.email === typedEmail && lookup.status === 'member' && (
                  <span className="text-emerald-700 font-medium flex items-center gap-1"><CheckCircle2 className="h-4 w-4" /> Verified member</span>
                )}
                {!alreadyThere && lookup.email === typedEmail && lookup.status === 'non' && (
                  <span className="text-amber-700 font-medium flex items-center gap-1">
                    <AlertCircle className="h-4 w-4" /> Non-member. Press Add, then "Save Access and Invite Member" to send them an invitation.
                  </span>
                )}
                {!alreadyThere && lookup.email === typedEmail && lookup.status === 'error' && (
                  <span className="text-red-600">Could not check this email. Try again.</span>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 pt-2 border-t">
          <Button variant="outline" onClick={onClose} disabled={isSaving}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly && (
            <Button onClick={handleSave} disabled={isSaving} className="bg-blue-500 hover:bg-blue-600 text-white">
              {isSaving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : (newInvites.length > 0 ? 'Save Access and Invite Member' : 'Save Access')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ManageAccessDialog;
