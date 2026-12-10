import React, { useState, useEffect } from 'react';
import { Users, UserPlus, Shield, Crown, X, Mail, Search, Plus, Loader2 } from 'lucide-react';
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

// Users list is the same for every show, so it is fetched once per page load.
let usersCache = null;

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
  const [allUsers, setAllUsers] = useState(usersCache || []);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [query, setQuery] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const focusTitle = focusSection ? SHOW_SECTIONS.find((s) => s.key === focusSection)?.title : null;

  useEffect(() => {
    if (!open || !show) return;
    // Older entries (saved before role/sections existed) are Full Admins.
    setPendingAdmins(Array.isArray(show.admins) ? show.admins.map((a) => ({ role: 'full_admin', sections: [], ...a })) : []);
    setQuery('');
    if (usersCache) { setAllUsers(usersCache); return; }
    if (readOnly) return;
    let cancelled = false;
    (async () => {
      setIsLoadingUsers(true);
      const { data, error } = await supabase.rpc('get_shareable_users');
      if (cancelled) return;
      if (!error && data) { usersCache = data; setAllUsers(data); }
      else if (error) toast({ title: 'Failed to load users', description: error.message, variant: 'destructive' });
      setIsLoadingUsers(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, show?.id]);

  const ownerUser = allUsers.find((u) => u.user_id === show?.user_id);

  const handleAdd = (u) => {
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
        added_at: new Date().toISOString(),
        added_by: user.id,
        // From a tool card the new person is scoped to that tool only.
        role: focusSection ? 'section_admin' : 'full_admin',
        sections: focusSection ? [focusSection] : [],
      }];
    });
  };

  const handleRemove = (email) => setPendingAdmins((prev) => prev.filter((a) => !sameEmail(a.email, email)));

  // From a tool card, "remove" only takes this tool away; if it was their last tool they leave the list.
  const handleRemoveFromSection = (email) => {
    setPendingAdmins((prev) => prev.flatMap((a) => {
      if (!sameEmail(a.email, email)) return [a];
      const left = (a.sections || []).filter((s) => s !== focusSection);
      return left.length === 0 ? [] : [{ ...a, sections: left }];
    }));
  };

  const handleSetRole = (email, role) => setPendingAdmins((prev) => prev.map((a) => (
    sameEmail(a.email, email) ? { ...a, role, sections: role === 'full_admin' ? [] : a.sections } : a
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
    toast({ title: 'Access updated', description: `${pendingAdmins.length} show manager(s) saved.` });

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

  const RemoveButton = ({ onClick, title }) => (
    <button type="button" onClick={onClick} title={title}
      className="p-1 rounded text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0">
      <X className="h-4 w-4" />
    </button>
  );

  const fullAdmins = pendingAdmins.filter(isFull);
  // Some sections are also opened through other sections (Scoring Portal via Results Entry / Patterns & Scoresheets).
  const focusKeys = focusSection ? [focusSection, ...(SECTION_ALSO_OPENED_BY[focusSection] || [])] : [];
  const sectionPeople = focusSection ? pendingAdmins.filter((a) => !isFull(a) && (a.sections || []).some((s) => focusKeys.includes(s))) : [];

  const q = query.trim().toLowerCase();
  const candidates = allUsers
    .filter((u) => {
      const entry = pendingAdmins.find((a) => sameEmail(a.email, u.email));
      if (!entry) return true;
      // From a tool card, a Section Admin of another tool can still be given this one.
      return !!focusSection && !isFull(entry) && !(entry.sections || []).some((s) => focusKeys.includes(s));
    })
    .filter((u) => !q || (u.full_name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q))
    .slice(0, 50);

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="h-5 w-5 text-blue-600" />
            {focusTitle ? `Admins — ${focusTitle}` : 'Manage Access'}
          </DialogTitle>
          <DialogDescription>
            {show?.project_name || 'Untitled Show'} — {readOnly ? 'who can open this show.' : 'show managers can edit but cannot delete the show.'}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Owner — always has everything */}
          <div className="flex items-center gap-2 px-3 py-2 rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900">
            <Crown className="h-4 w-4 text-amber-600 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium truncate">{ownerUser?.full_name || ownerUser?.email || 'Show owner'}</p>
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
                          ? (!readOnly && <RemoveButton title="Remove from this section" onClick={() => handleRemoveFromSection(a.email)} />)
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
                <Shield className="h-4 w-4 text-muted-foreground" /> Current Show Managers ({pendingAdmins.length})
              </h4>
              {pendingAdmins.length === 0 ? (
                <p className="text-xs text-muted-foreground italic px-2 py-3 bg-muted/40 rounded-md">No show managers yet. Add users below to share access.</p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {pendingAdmins.map((a) => (
                    <div key={a.email} className="px-3 py-2 bg-blue-50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 rounded-md">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{a.full_name || (a.invited ? 'No account yet (not a member)' : '(no name)')}</p>
                          <p className="text-xs text-muted-foreground truncate flex items-center gap-1"><Mail className="h-3 w-3" /> {a.email}</p>
                        </div>
                        {!readOnly && a.source !== 'step8' && <RemoveButton title="Remove show manager" onClick={() => handleRemove(a.email)} />}
                      </div>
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
                          {(a.sections || []).length === 0 && (
                            <p className="text-[11px] text-amber-600 w-full mt-1">Pick at least one section, or they won't be able to access anything.</p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {!readOnly && (
            <div>
              <h4 className="text-sm font-semibold mb-2 flex items-center gap-1.5">
                <UserPlus className="h-4 w-4 text-muted-foreground" />
                {focusTitle ? `Add a Section Admin for ${focusTitle}` : 'Add New Show Manager'}
              </h4>
              <div className="relative mb-2">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search by name or email..." value={query} onChange={(e) => setQuery(e.target.value)} className="pl-10" />
              </div>
              {isLoadingUsers ? (
                <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-blue-500" /></div>
              ) : (
                <div className="max-h-48 overflow-y-auto border rounded-md divide-y">
                  {candidates.length === 0 ? (
                    <div className="px-3 py-4 text-center space-y-2">
                      <p className="text-xs text-muted-foreground italic">
                        {q ? `No EquiPatterns member matches "${query}"` : 'No members available to add.'}
                      </p>
                    </div>
                  ) : candidates.map((u) => (
                    <button key={u.user_id} type="button" onClick={() => handleAdd(u)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 hover:bg-muted text-left transition-colors">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{u.full_name || '(no name)'}</p>
                        <p className="text-xs text-muted-foreground truncate">{u.email}</p>
                      </div>
                      <Plus className="h-4 w-4 text-blue-600 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
              <p className="text-[11px] text-muted-foreground mt-1.5">
                Only EquiPatterns members can be admins. Don't see them? Ask them to create their EquiPatterns account first, then search again.
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={isSaving}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly && (
            <Button onClick={handleSave} disabled={isSaving} className="bg-blue-500 hover:bg-blue-600 text-white">
              {isSaving ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving...</> : 'Save Access'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ManageAccessDialog;
