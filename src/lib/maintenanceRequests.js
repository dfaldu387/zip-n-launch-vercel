// Grounds maintenance requests (Robert 2026-11-19, repair steps 2026-12-11). The office keeps the
// list in the `maintenance_requests` table (see supabase/migrations/20261120160000_maintenance_requests.sql
// and 20261212120000_grounds_requests_customer.sql).
//
// Repair path:  new -> acknowledged ("Received") -> out_for_repair -> done ("Repaired")
// "further_repairs" is the red line: set from out_for_repair or done, it keeps the request open.
// cancelled can be set from any open step.
// A request is private until the office switches "Show on Event page" on.

export const MAINTENANCE_STATUSES = [
  { key: 'new', label: 'New' },
  { key: 'acknowledged', label: 'Received' },
  { key: 'out_for_repair', label: 'Out for repair' },
  { key: 'further_repairs', label: 'Further repairs needed' },
  { key: 'done', label: 'Repaired' },
  { key: 'cancelled', label: 'Cancelled' },
];

export const statusLabel = (key) => MAINTENANCE_STATUSES.find((s) => s.key === key)?.label || key;

/** What the public Event page says (customers do not need the word "further"). */
export const publicStatusLabel = (key) => {
  if (key === 'new') return 'Reported';
  if (key === 'further_repairs') return 'Repair in progress';
  return statusLabel(key);
};

export const OPEN_STATUSES = ['new', 'acknowledged', 'out_for_repair', 'further_repairs'];
export const isOpenStatus = (status) => OPEN_STATUSES.includes(status);

/** The one-click button each status offers (null when there is nothing next). */
export const nextAction = (status) => {
  if (status === 'new') return { to: 'acknowledged', label: 'Received' };
  if (status === 'acknowledged') return { to: 'out_for_repair', label: 'Out for repair' };
  if (status === 'out_for_repair') return { to: 'done', label: 'Repaired' };
  if (status === 'further_repairs') return { to: 'out_for_repair', label: 'Out for repair' };
  return null;
};

/** The red "Further repairs necessary" button: offered while out for repair, or after it was marked repaired. */
export const canNeedFurtherRepairs = (status) => status === 'out_for_repair' || status === 'done';

/** The columns a status change must write (timestamps follow the status). */
export const statusPatch = (status, now = new Date().toISOString()) => {
  const patch = { status };
  if (status === 'acknowledged') patch.acknowledged_at = now;
  if (status === 'out_for_repair') patch.out_for_repair_at = now;
  if (status === 'done') patch.done_at = now;
  if (status === 'further_repairs') { patch.further_at = now; patch.done_at = null; }
  if (status === 'new') {
    patch.acknowledged_at = null; patch.out_for_repair_at = null; patch.done_at = null; patch.further_at = null;
  }
  return patch;
};

// Open work first (further repairs first, then urgent, oldest first), finished and cancelled last.
const RANK = { further_repairs: 0, new: 1, acknowledged: 2, out_for_repair: 3, done: 4, cancelled: 5 };
export const sortRequests = (list) =>
  [...list].sort((a, b) =>
    (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9)
    || (a.priority === 'urgent' ? 0 : 1) - (b.priority === 'urgent' ? 0 : 1)
    || String(a.created_at).localeCompare(String(b.created_at)) * (a.status === 'done' || a.status === 'cancelled' ? -1 : 1));

/** Counts for the filter chips: { all, open, new, acknowledged, out_for_repair, further_repairs, done, cancelled }. */
export const countByStatus = (list) => {
  const c = { all: list.length, open: 0, new: 0, acknowledged: 0, out_for_repair: 0, further_repairs: 0, done: 0, cancelled: 0 };
  list.forEach((r) => { if (c[r.status] !== undefined) c[r.status] += 1; });
  c.open = c.new + c.acknowledged + c.out_for_repair + c.further_repairs;
  return c;
};

/** Trim and limit the typed fields the same way the table does. Returns null when the issue is empty. */
export const cleanRequestInput = (input) => {
  const title = String(input?.title ?? '').trim().slice(0, 160);
  if (!title) return null;
  return {
    title,
    location: String(input?.location ?? '').trim().slice(0, 120),
    details: String(input?.details ?? '').trim().slice(0, 2000),
    reported_by: String(input?.reported_by ?? '').trim().slice(0, 120),
    contact: String(input?.contact ?? '').trim().slice(0, 120),
    priority: input?.priority === 'urgent' ? 'urgent' : 'normal',
  };
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Is the customer "Report a grounds problem" item showing on the Event page right now?
 * On only when the office switched it on AND today is between move-in and move-out
 * (both dates required). `today` is a local 'YYYY-MM-DD'. Mirrors grounds_requests_open() in the database.
 */
export const groundsRequestsOpen = (projectData, today) => {
  if (projectData?.publicPage?.groundsRequestsEnabled !== true) return false;
  const inDate = projectData?.stallingService?.moveInDate;
  const outDate = projectData?.stallingService?.moveOutDate;
  if (!ISO_DAY.test(inDate || '') || !ISO_DAY.test(outDate || '')) return false;
  return today >= inDate && today <= outDate;
};

/** Local calendar day as 'YYYY-MM-DD'. */
export const localToday = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Does a request belong under this Master List row? Same stall (barn + number), else same email. */
export const requestMatchesRow = (req, stallPlaces = [], email = '') => {
  const barn = String(req.barn_name || '').trim().toLowerCase();
  const num = String(req.stall_number || '').trim().toLowerCase();
  if (num && stallPlaces.some((s) => String(s.number).trim().toLowerCase() === num
      && (!barn || String(s.place || '').trim().toLowerCase() === barn))) return true;
  const e = String(req.requester_email || '').trim().toLowerCase();
  return !!e && e === String(email || '').trim().toLowerCase() && !num;
};
