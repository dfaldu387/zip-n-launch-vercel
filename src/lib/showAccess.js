// One place that answers "what is this person to this show?" and "find the
// pattern book of this show", so pages stop filtering by `user_id = me`
// (which hides everything from a show's admins).

import { withoutArchived } from '@/lib/archivedProjects';

import { SECTION_ALSO_OPENED_BY } from '@/lib/showSections';

const norm = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** The Manage Access entry (projects.admins) for this user, matched by user id or email. */
export const findMyAdminEntry = (show, user) => {
  const list = Array.isArray(show?.admins) ? show.admins : [];
  const email = norm(user?.email);
  return list.find((a) => (a.user_id && a.user_id === user?.id) || (email && norm(a.email) === email)) || null;
};

/**
 * { role: 'owner' | 'full_admin' | 'section_admin' | 'none', sections, canManage }
 * An admin entry with no `role` counts as Full Admin, same as Manage Access.
 * `canManage` = may open everything and add/remove admins (owner + Full Admin).
 */
export const getShowAccess = (show, user) => {
  if (!show || !user) return { role: 'none', sections: [], canManage: false };
  if (show.user_id && show.user_id === user.id) return { role: 'owner', sections: [], canManage: true };
  const entry = findMyAdminEntry(show, user);
  if (!entry) return { role: 'none', sections: [], canManage: false };
  if ((entry.role || 'full_admin') === 'full_admin') return { role: 'full_admin', sections: [], canManage: true };
  return { role: 'section_admin', sections: Array.isArray(entry.sections) ? entry.sections : [], canManage: false };
};

/** People who can open a section: Full Admins plus Section Admins given it (or a section that also opens it). */
export const countSectionAdmins = (show, key) => {
  const list = Array.isArray(show?.admins) ? show.admins : [];
  const keys = [key, ...(SECTION_ALSO_OPENED_BY[key] || [])];
  return list.filter((a) => (a.role || 'full_admin') === 'full_admin'
    || (a.sections || []).some((s) => keys.includes(s))).length;
};

// Results are posted by the owner and Full Admins. A Section Admin counts only when
// Results Entry, Patterns & Scoresheets or Scoring Portal is one of their sections. A site admin always may.
export const RESULTS_SECTIONS = ['results', 'patternsScoresheets', 'scoringPortal'];
export const canPostResults = (show, user, isSiteAdmin = false) => {
  if (isSiteAdmin) return true;
  const a = getShowAccess(show, user);
  if (a.canManage) return true;
  return a.role === 'section_admin' && a.sections.some((k) => RESULTS_SECTIONS.includes(k));
};

// A Section Admin marked "View only" in Manage Access can open the Scoring Portal and read every
// score, but cannot change scoring (the database refuses it too). The owner, Full Admins and site
// admins are never view-only.
export const isViewOnlyScoring = (show, user, isSiteAdmin = false) => {
  if (isSiteAdmin) return false;
  const a = getShowAccess(show, user);
  if (a.role !== 'section_admin') return false;
  return findMyAdminEntry(show, user)?.viewOnly === true;
};

const bookShowLink = (book) => {
  const pd = book?.project_data || {};
  return pd.linkedShowProjectId || pd.linkedProjectId || null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Pattern books linked to these show ids, whoever owns them (the database decides what you may read). */
export const fetchBooksLinkedToShows = async (supabase, showIds) => {
  const ids = [...new Set((showIds || []).filter((id) => UUID_RE.test(id || '')))];
  if (ids.length === 0) return [];
  const orFilter = ids
    .map((id) => `project_data->>linkedShowProjectId.eq.${id},project_data->>linkedProjectId.eq.${id}`)
    .join(',');
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .eq('project_type', 'pattern_book')
    .or(orFilter);
  if (error) {
    console.error('fetchBooksLinkedToShows error:', error);
    return [];
  }
  return data || [];
};

/**
 * The pattern book of one show. Looks at my own books first, then at any book
 * linked to the show (the owner's book, when I am an admin).
 */
export const fetchBookForShow = async (supabase, showId, userId) => {
  const books = await fetchBooksLinkedToShows(supabase, [showId]);
  const linked = books.filter((b) => bookShowLink(b) === showId);
  if (linked.length === 0) return null;
  // Same rule as before: a book of mine wins; otherwise the newest one.
  const mine = linked.find((b) => b.user_id === userId);
  if (mine) return mine;
  return linked.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
};

/**
 * Shows I administer but do not own (Manage Access), plus the pattern books
 * linked to them. Used by lists that used to see only my own rows.
 */
export const fetchAdminShowsAndBooks = async (supabase, userId) => {
  const { data, error } = await supabase.rpc('get_my_horse_shows');
  if (error) {
    console.error('get_my_horse_shows error:', error);
    return { shows: [], books: [] };
  }
  const others = (data || [])
    .filter((s) => s.user_id && s.user_id !== userId)
    .map((s) => ({ project_type: 'show', ...s }));
  const shows = await withoutArchived(supabase, others);
  const books = (await fetchBooksLinkedToShows(supabase, shows.map((s) => s.id))).filter((b) => b.mode !== 'archived');
  return { shows, books };
};
