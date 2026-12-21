// Per-user show dashboard setup: which tools are on the dashboard, favorites, and order.
// Stored in user_dashboard_prefs (one row per user, same for all of the user's shows).
//
// Shape:
//   { added: ['budgeting', ...], favorites: ['housing'], toolOrder: { 'Show Setup': ['feeStructure', ...] },
//     bucketOrder: ['Facility Management', ...] }
// `null` from loadDashboardPrefs means "never customized" (no row yet).

export const emptyPrefs = () => ({ added: [], favorites: [], toolOrder: {}, bucketOrder: [] });

const strList = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string'))] : []);

/** Clean anything read from the database so the rest of the app can trust the shape. */
export const normalizePrefs = (raw) => {
  const p = raw && typeof raw === 'object' ? raw : {};
  const toolOrder = {};
  if (p.toolOrder && typeof p.toolOrder === 'object') {
    Object.entries(p.toolOrder).forEach(([bucket, keys]) => { toolOrder[bucket] = strList(keys); });
  }
  const added = strList(p.added);
  // A favorite is always a dashboard tool.
  const favorites = strList(p.favorites).filter((k) => added.includes(k));
  return { added, favorites, toolOrder, bucketOrder: strList(p.bucketOrder) };
};

export const toggleAdded = (prefs, key) => {
  const on = prefs.added.includes(key);
  return {
    ...prefs,
    added: on ? prefs.added.filter((k) => k !== key) : [...prefs.added, key],
    // Removing a tool also drops its favorite mark.
    favorites: on ? prefs.favorites.filter((k) => k !== key) : prefs.favorites,
  };
};

export const toggleFavorite = (prefs, key) => {
  if (!prefs.added.includes(key)) return prefs;
  const on = prefs.favorites.includes(key);
  return { ...prefs, favorites: on ? prefs.favorites.filter((k) => k !== key) : [...prefs.favorites, key] };
};

/** Move one item up (-1) or down (+1) inside a list of keys; returns a new list. */
export const moveKey = (list, key, dir) => {
  const i = list.indexOf(key);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

/** Keys in the user's saved order; keys with no saved place go last in their default order. */
const applyOrder = (keys, saved = []) => [
  ...saved.filter((k) => keys.includes(k)),
  ...keys.filter((k) => !saved.includes(k)),
];

/** Tools of one bucket as shown: favorites first, then the saved order. */
export const orderTools = (keys, prefs, bucket) => {
  const ordered = applyOrder(keys, prefs?.toolOrder?.[bucket]);
  const favs = prefs?.favorites || [];
  return [...ordered.filter((k) => favs.includes(k)), ...ordered.filter((k) => !favs.includes(k))];
};

export const orderBuckets = (names, prefs) => applyOrder(names, prefs?.bucketOrder);

/**
 * Move a tool one place inside the list as shown. A favorite never moves below a
 * non-favorite (they stay on top), so moves only happen inside the same group.
 */
export const moveTool = (prefs, bucket, shownKeys, key, dir) => {
  const i = shownKeys.indexOf(key);
  const other = shownKeys[i + dir];
  if (i < 0 || other === undefined) return prefs;
  if (prefs.favorites.includes(key) !== prefs.favorites.includes(other)) return prefs;
  const moved = moveKey(shownKeys, key, dir);
  const rest = (prefs.toolOrder[bucket] || []).filter((k) => !moved.includes(k));
  return { ...prefs, toolOrder: { ...prefs.toolOrder, [bucket]: [...moved, ...rest] } };
};

export const moveBucket = (prefs, shownNames, name, dir) => {
  const moved = moveKey(shownNames, name, dir);
  if (moved === shownNames) return prefs;
  const rest = prefs.bucketOrder.filter((n) => !moved.includes(n));
  return { ...prefs, bucketOrder: [...moved, ...rest] };
};

/** Load this user's setup. Returns null when they have never customized. */
export const loadDashboardPrefs = async (supabase, userId) => {
  if (!userId) return null;
  const { data, error } = await supabase
    .from('user_dashboard_prefs')
    .select('prefs')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return data ? normalizePrefs(data.prefs) : null;
};

export const saveDashboardPrefs = async (supabase, userId, prefs) => {
  const { error } = await supabase
    .from('user_dashboard_prefs')
    .upsert({ user_id: userId, prefs: normalizePrefs(prefs), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
};
