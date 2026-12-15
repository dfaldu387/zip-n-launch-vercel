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
            ...(c.personId ? { personId: c.personId } : {}),
            phase: c.phase,
            kind: c.kind,
            ...(c.supplyId ? { supplyId: c.supplyId } : {}),
            name: c.name || '',
            email: c.email || '',
            phone: c.phone || '',
            ...(c.relationship ? { relationship: c.relationship } : {}),
        }));

// ── People ──
// Robert 2026-12-14: add the PERSON first (name, email, phone, relationship to the show) and
// tick what they get. On disk it is still one record per tick, all sharing a `personId`, so the
// private link and the single combined email belong to the person.
// The pick key is "phase|kind|supplyId", e.g. "pre|stalls|", "at|grounds|", "at|supply|hay-1".
export const pickKey = (phase, kind, supplyId) => `${phase}|${kind}|${supplyId || ''}`;
export const parsePick = (key) => {
    const [phase, kind, supplyId] = String(key).split('|');
    return { phase, kind, supplyId: supplyId || undefined };
};

// The key a private link and its secret use: the person, or (older records) the record itself.
export const personKeyOf = (c) => c?.personId || c?.id;

// Flat saved records -> people. Older records (no personId) are grouped by e-mail address.
// `secrets` lets an older group keep the link it already has (its personId becomes the id
// of a record whose secret exists).
export const buildPeople = (contacts, secrets) => {
    const groups = new Map();
    for (const c of normalizeContacts(contacts)) {
        const email = c.email.trim().toLowerCase();
        const gk = c.personId ? `p:${c.personId}` : (email ? `e:${email}` : `i:${c.id}`);
        if (!groups.has(gk)) groups.set(gk, []);
        groups.get(gk).push(c);
    }
    const people = [];
    for (const recs of groups.values()) {
        const withPid = recs.find(r => r.personId);
        const withSecret = recs.find(r => secrets && secrets[r.id]);
        const pid = withPid ? withPid.personId : (withSecret ? withSecret.id : recs[0].id);
        const first = recs[0];
        const ids = {};
        for (const r of recs) ids[pickKey(r.phase, r.kind, r.supplyId)] = r.id;
        people.push({
            pid,
            name: first.name,
            email: first.email,
            phone: first.phone,
            relationship: recs.find(r => r.relationship)?.relationship || '',
            picks: Object.keys(ids),
            ids,
        });
    }
    return people;
};

export const makePerson = (picks = []) => ({
    pid: newContactId(), name: '', email: '', phone: '', relationship: '', picks, ids: {},
});

// People -> flat records to save. Returns { kept, problems }; blank people are dropped.
export const peopleToContacts = (people) => {
    const kept = [];
    const problems = [];
    for (const p of people || []) {
        const name = (p.name || '').trim();
        const email = (p.email || '').trim();
        const phone = (p.phone || '').trim();
        const relationship = (p.relationship || '').trim();
        const picks = p.picks || [];
        if (!name && !email && !phone && !relationship && picks.length === 0) continue;
        if (!isValidEmail(email)) { problems.push({ person: p, why: 'email' }); continue; }
        if (picks.length === 0) { problems.push({ person: p, why: 'picks' }); continue; }
        for (const k of picks) {
            const { phase, kind, supplyId } = parsePick(k);
            kept.push({
                id: p.ids?.[k] || newContactId(),
                personId: p.pid,
                phase, kind,
                ...(kind === 'supply' && supplyId ? { supplyId } : {}),
                name, email, phone,
                ...(relationship ? { relationship } : {}),
            });
        }
    }
    return { kept, problems };
};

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
        const key = personKeyOf(c);
        next[key] = next[key] || have[key] || newNotifySecret();
    }
    return next;
};
