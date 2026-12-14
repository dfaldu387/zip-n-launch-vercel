// Operational contacts for a show: who gets which email.
//
// Saved on the show as project_data.notificationContacts, a flat list:
//   { id, phase: 'pre' | 'at', kind: 'stalls' | 'rv' | 'supply' | 'grounds',
//     supplyId?: string, name, email, phone }
//
// Stall and RV contacts get reference emails only. Supply and Grounds contacts
// are the ones who will later get a private one-tap link (Phase 3 / 4).
// No prices or payment fields are ever stored here.

export const PHASES = [
    { id: 'pre', label: 'Pre-show' },
    { id: 'at', label: 'At-show' },
];

// Rows shown for each phase. Supply rows are added from the show's own supply items.
export const FIXED_ROWS = {
    pre: [
        { kind: 'stalls', label: 'Stalls', note: 'Reference email only' },
        { kind: 'rv', label: 'RV', note: 'Reference email only' },
    ],
    at: [
        { kind: 'grounds', label: 'Grounds', note: 'Gets the grounds request emails' },
    ],
};

export const newContactId = () =>
    (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `c_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export const isValidEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || '').trim());

export const normalizeContacts = (list) =>
    (Array.isArray(list) ? list : [])
        .filter(c => c && c.id && c.phase && c.kind)
        .map(c => ({
            id: c.id,
            phase: c.phase,
            kind: c.kind,
            ...(c.supplyId ? { supplyId: c.supplyId } : {}),
            name: c.name || '',
            email: c.email || '',
            phone: c.phone || '',
        }));

// Contacts that belong to one row of the screen.
export const contactsForRow = (contacts, phase, kind, supplyId) =>
    (contacts || []).filter(c =>
        c.phase === phase && c.kind === kind && (kind !== 'supply' || c.supplyId === supplyId));

export const makeContact = (phase, kind, supplyId) => ({
    id: newContactId(),
    phase,
    kind,
    ...(kind === 'supply' ? { supplyId } : {}),
    name: '',
    email: '',
    phone: '',
});

// A row is ready to save when it has a valid email. Empty rows are dropped on save.
export const prepareForSave = (contacts) => {
    const kept = [];
    const problems = [];
    for (const c of normalizeContacts(contacts)) {
        const blank = !c.name.trim() && !c.email.trim() && !c.phone.trim();
        if (blank) continue;
        if (!isValidEmail(c.email)) { problems.push(c); continue; }
        kept.push({ ...c, name: c.name.trim(), email: c.email.trim(), phone: c.phone.trim() });
    }
    return { kept, problems };
};

// ── Private links ──
// Supply and Grounds contacts get a private link (no password). The secret is kept in
// project_data.notificationSecrets[contactId], never on the contact itself, so the
// contact list can be shown more widely later without exposing the credential.
export const contactNeedsLink = (c) => c?.kind === 'supply' || c?.kind === 'grounds';

export const newNotifySecret = () => {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
};

const toB64Url = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64Url = (s) => {
    const b64 = String(s).replace(/-/g, '+').replace(/_/g, '/');
    return atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
};

export const buildNotifyToken = (showId, contactId, secret) => toB64Url(`${showId}:${contactId}:${secret}`);

export const parseNotifyToken = (token) => {
    try {
        const [showId, contactId, secret] = fromB64Url(token).split(':');
        return showId && contactId && secret ? { showId, contactId, secret } : null;
    } catch {
        return null;
    }
};

export const buildNotifyUrl = ({ origin, showId, contactId, secret }) =>
    `${origin}/notify/${buildNotifyToken(showId, contactId, secret)}`;

// Next secrets map for a saved contact list: keeps every existing secret (a link
// already sent keeps working), makes one for each new link contact, drops secrets of
// contacts that were removed.
export const syncSecrets = (contacts, existing) => {
    const have = existing || {};
    const next = {};
    for (const c of contacts || []) {
        if (!contactNeedsLink(c)) continue;
        next[c.id] = have[c.id] || newNotifySecret();
    }
    return next;
};
