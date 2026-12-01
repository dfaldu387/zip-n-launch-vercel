// Placing order for "Live Scoring with Notes". Pure helpers, tested in scoringNotesOrder.test.js.

// Horses with a place_order come first (1, 2, 3...). Horses without one go after them, in the order
// they were added.
export const sortByPlaceOrder = (entries) =>
  [...(entries || [])].sort((a, b) => {
    const pa = Number(a.place_order) || Infinity;
    const pb = Number(b.place_order) || Infinity;
    if (pa !== pb) return pa < pb ? -1 : 1;
    return (Number(a.work_order) || 0) - (Number(b.work_order) || 0);
  });

export const UNPLACED_ZONE = 'unplaced-zone';
export const PLACED_ZONE = 'placed-zone';

const isPlaced = (x) => Number(x.place_order) > 0;

// Horses the judge has dragged into the placing order (1, 2, 3...), and the ones still waiting.
export const splitPlaced = (entries) => {
  const list = entries || [];
  return {
    placed: sortByPlaceOrder(list.filter(isPlaced)),
    unplaced: list.filter((x) => !isPlaced(x)).sort((a, b) => (Number(a.work_order) || 0) - (Number(b.work_order) || 0)),
  };
};

// One drop. activeId = the box dragged; overId = a box, or UNPLACED_ZONE / PLACED_ZONE.
// Returns { next, changes } (changes = only rows whose place_order changed, null = back to Unplaced),
// or null when nothing should change.
export const movePlacing = (entries, activeId, overId) => {
  const { placed, unplaced } = splitPlaced(entries);
  const active = (entries || []).find((x) => x.id === activeId);
  if (!active || activeId === overId) return null;
  const wasPlaced = isPlaced(active);
  const overPlacedIdx = placed.findIndex((x) => x.id === overId);
  const toUnplaced = overId === UNPLACED_ZONE || unplaced.some((x) => x.id === overId);

  let newPlaced;
  if (toUnplaced) {
    if (!wasPlaced) return null;
    newPlaced = placed.filter((x) => x.id !== activeId);
  } else {
    const without = placed.filter((x) => x.id !== activeId);
    const idx = overPlacedIdx >= 0 ? Math.min(overPlacedIdx, without.length) : without.length;
    newPlaced = [...without.slice(0, idx), active, ...without.slice(idx)];
  }

  const changes = [];
  const placeById = new Map();
  newPlaced.forEach((x, i) => {
    placeById.set(x.id, i + 1);
    if (Number(x.place_order) !== i + 1) changes.push({ id: x.id, place_order: i + 1 });
  });
  if (toUnplaced) changes.push({ id: activeId, place_order: null });
  if (changes.length === 0) return null;
  const next = entries.map((x) => (placeById.has(x.id)
    ? { ...x, place_order: placeById.get(x.id) }
    : (x.id === activeId && toUnplaced ? { ...x, place_order: null } : x)));
  return { next, changes };
};

// Give the list (already in its new order) the places 1..n. Returns the updated list and only the
// rows whose place actually changed, so a drop saves as few rows as possible.
export const reorderPlaces = (list) => {
  const changes = [];
  const next = list.map((x, i) => {
    const place = i + 1;
    if (Number(x.place_order) !== place) changes.push({ id: x.id, place_order: place });
    return { ...x, place_order: place };
  });
  return { next, changes };
};
