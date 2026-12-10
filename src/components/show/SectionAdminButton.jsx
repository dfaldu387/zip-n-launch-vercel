import React, { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { getShowAccess, countSectionAdmins } from '@/lib/showAccess';
import ManageAccessDialog from '@/components/show/ManageAccessDialog';

// Section keys that are not in the Manage Access picker take the admins of the section that opens them.
const DIALOG_SECTION = { publicBranding: 'housing' };

/**
 * "Who can open this section" button for the top of a tool page. Click: the people with
 * access, and (owner / Full Admin) add or remove Section Admins right there.
 * Renders nothing for someone who is not part of the show.
 */
const SectionAdminButton = ({ showId, sectionKey }) => {
  const { user, isAdmin } = useAuth();
  const [show, setShow] = useState(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!showId || !user) return undefined;
    let cancelled = false;
    supabase
      .from('projects')
      .select('id, project_name, user_id, admins')
      .eq('id', showId)
      .maybeSingle()
      .then(({ data }) => { if (!cancelled) setShow(data || null); });
    return () => { cancelled = true; };
  }, [showId, user?.id]);

  if (!show) return null;
  const access = getShowAccess(show, user);
  if (access.role === 'none' && !isAdmin) return null;
  const key = DIALOG_SECTION[sectionKey] || sectionKey;

  return (
    <>
      <button
        type="button"
        title="Who can open this section — click to view or add admins"
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:border-blue-300 hover:text-blue-600"
      >
        <Users className="h-4 w-4" />
        <span>Admins</span>
        <span className="rounded bg-muted px-1.5 text-xs">{countSectionAdmins(show, key)}</span>
      </button>
      <ManageAccessDialog
        show={show}
        open={open}
        focusSection={key}
        readOnly={!access.canManage}
        onClose={() => setOpen(false)}
        onSaved={(admins) => setShow((prev) => ({ ...prev, admins }))}
      />
    </>
  );
};

export default SectionAdminButton;
