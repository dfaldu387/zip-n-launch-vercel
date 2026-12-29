// Pure Bred / Half-Bred (and other sub-types) can share a class name. A score sheet key is built
// from names, so without this the two classes would use the same sheet.

/** One class (all its judges). Rows built by scoringClasses carry classKey. */
export const classIdOf = (r) => r.classKey || [r.associationId, r.disciplineName, r.divisionName, r.goNumber || 0].join('|');

// No sub-type first, then Pure Bred, then the rest: the first keeps the plain sheet key,
// so sheets scored before this rule stay where they are.
const rank = (subType) => (!subType ? 0 : /pure/i.test(subType) ? 1 : 2);
export const compareSubTypes = (a, b) => rank(a) - rank(b) || String(a || '').localeCompare(String(b || ''));

const nameOf = (d) => `${String(d.association_id || '').toUpperCase()}|${String(d.name || '').trim().toLowerCase()}`;
const titleCase = (s) => String(s).replace(/\b\w/g, (c) => c.toUpperCase());

/** Class names used by more than one sub-type, over every discipline list given. */
export const subTypeClashes = (...lists) => {
    const byName = new Map();
    lists.flatMap((l) => l || []).forEach((d) => {
        if (!byName.has(nameOf(d))) byName.set(nameOf(d), new Set());
        byName.get(nameOf(d)).add(d.sub_association_type || '');
    });
    return new Map([...byName].filter(([, set]) => set.size > 1).map(([k, set]) => [k, [...set].sort(compareSubTypes)]));
};

/** What one discipline's rows need: its sub-type, the key suffix and the label shown on screen. */
export const subTypeParts = (discipline, clashes) => {
    const subType = discipline.sub_association_type || null;
    const all = clashes.get(nameOf(discipline));
    return {
        subType,
        keySuffix: all && all[0] !== (subType || '') ? `~${subType}~` : '',
        subLabel: all && subType ? titleCase(subType) : '',
    };
};

/** "Western Pleasure (Half-Bred)" when the label is needed to tell two classes apart. */
export const withSubLabel = (text, row) => (row?.subLabel ? `${text} (${row.subLabel})` : text);
