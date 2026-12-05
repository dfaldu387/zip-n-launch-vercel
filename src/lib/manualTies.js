// Manual tiebreaker helpers. The judge sets the order of tied exhibitors by hand.
// The order is one list of entry ids; only the relative position of tied horses matters.

/** Tiebreak step for rankEntries. Put it last: it only settles ties the other steps left. */
export const manualStep = (order) => ({ type: 'manual', order: Array.isArray(order) ? order : [] });

/**
 * Groups of exhibitors that share a placing. `ranked` is a ranking made WITHOUT the manual step.
 * `describe(item)` returns { id, label }. Returns [{ placing, members: [{ id, label }] }],
 * members shown in their current manual order (horses not yet ordered keep their ranked order).
 */
export const tieGroups = (ranked, order, describe) => {
  const byPlacing = new Map();
  (ranked || []).forEach((item) => {
    if (item.placing === null || item.placing === undefined) return;
    if (!byPlacing.has(item.placing)) byPlacing.set(item.placing, []);
    byPlacing.get(item.placing).push(describe(item));
  });
  const pos = (id) => { const i = (order || []).indexOf(id); return i < 0 ? Infinity : i; };
  return [...byPlacing.entries()]
    .filter(([, members]) => members.length > 1)
    .map(([placing, members]) => ({
      placing,
      members: members.map((m, n) => ({ m, n })).sort((a, b) => (pos(a.m.id) - pos(b.m.id)) || (a.n - b.n)).map((x) => x.m),
    }));
};

/** Move one member up (-1) or down (+1) inside its tie group. Returns the new order list. */
export const moveInGroup = (order, group, id, dir) => {
  const ids = group.members.map((m) => m.id);
  const from = ids.indexOf(id);
  const to = from + dir;
  if (from < 0 || to < 0 || to >= ids.length) return order || [];
  [ids[from], ids[to]] = [ids[to], ids[from]];
  const rest = (order || []).filter((x) => !ids.includes(x));
  return [...rest, ...ids];
};

/** The choices for the First and Second tiebreaker. */
export const TIEBREAK_CHOICES = [
  { value: 'penalties', label: 'Overall penalty score' },
  { value: 'maneuvers', label: 'Maneuver scores' },
  { value: 'manual', label: 'Manual tie breaker' },
];
export const DEFAULT_TIEBREAK_SLOTS = ['penalties', 'maneuvers'];

/** The saved [First, Second] choice; classes saved before the dropdowns use the default. */
export const readTiebreakSlots = (saved, fallback = DEFAULT_TIEBREAK_SLOTS) => {
  const slots = Array.isArray(saved) ? saved.find((t) => t?.type === 'slots') : null;
  const valid = (v) => TIEBREAK_CHOICES.some((c) => c.value === v);
  return slots && valid(slots.first) && valid(slots.second) ? [slots.first, slots.second] : fallback;
};

/** Change one slot. Picking what the other slot already has swaps them, so they never match. */
export const setTiebreakSlot = (slots, index, value) => {
  const next = [...slots];
  const other = index === 0 ? 1 : 0;
  if (next[other] === value) next[other] = next[index];
  next[index] = value;
  return next;
};

/** Automatic steps for rankEntries, in the chosen order. "Manual" ends them: the judge decides from there. */
export const tiebreakSteps = (slots, maneuverOrder) => {
  const end = slots.indexOf('manual');
  return (end < 0 ? slots : slots.slice(0, end))
    .map((type) => (type === 'maneuvers' ? { type, order: maneuverOrder } : { type }));
};
