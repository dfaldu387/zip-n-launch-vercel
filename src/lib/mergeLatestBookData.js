// The Pattern Book Builder loads a book once and later saves its WHOLE copy back.
// When the show -> book sync (or another tab) wrote class days in between, that
// save erased them. mergeLatestBookData() runs right before the builder writes:
// it keeps what THIS session changed and takes the newest saved value for every
// class day this session did not touch.

const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const discKeyOf = (d) => d?.id ?? d?.name ?? null;

const findDisc = (list, disc) => {
  const key = discKeyOf(disc);
  if (key === null || !Array.isArray(list)) return null;
  return list.find((d) => discKeyOf(d) === key) || null;
};

// One map (divisionGos or divisionDates). Rules per class key:
//   same in both                          -> nothing to do
//   new in the newest copy (not loaded)   -> add it
//   this session left it as loaded        -> take the newest copy
//   this session changed it               -> keep this session's value
const mergeMap = (latestMap, mineMap, loadedMap) => {
  const out = { ...(mineMap || {}) };
  let changed = false;
  Object.keys(latestMap || {}).forEach((k) => {
    const l = latestMap[k];
    const m = mineMap?.[k];
    const base = loadedMap?.[k];
    if (sameJson(l, m)) return;
    if (m === undefined && base === undefined) {
      out[k] = l;
      changed = true;
    } else if (m !== undefined && sameJson(m, base)) {
      out[k] = l;
      changed = true;
    }
  });
  return { map: out, changed };
};

/**
 * @param {object} latest  project_data as saved right now
 * @param {object} mine    project_data this session is about to save
 * @param {Array}  loaded  the disciplines this session last loaded or saved
 * @returns {{ data: object, changed: boolean }}
 */
export const mergeLatestBookData = (latest, mine, loaded) => {
  if (!latest || typeof latest !== 'object' || !mine) return { data: mine, changed: false };
  let changed = false;

  const disciplines = (mine.disciplines || []).map((disc) => {
    const latestDisc = findDisc(latest.disciplines, disc);
    if (!latestDisc) return disc;
    const loadedDisc = findDisc(loaded, disc);
    const gos = mergeMap(latestDisc.divisionGos, disc.divisionGos, loadedDisc?.divisionGos);
    const dates = mergeMap(latestDisc.divisionDates, disc.divisionDates, loadedDisc?.divisionDates);
    if (!gos.changed && !dates.changed) return disc;
    changed = true;
    return { ...disc, divisionGos: gos.map, divisionDates: dates.map };
  });

  const data = { ...mine, disciplines };
  // The sync's own bookkeeping always comes from the newest copy, never an old one.
  if (latest.syncBaseline !== undefined && !sameJson(latest.syncBaseline, mine.syncBaseline)) {
    data.syncBaseline = latest.syncBaseline;
    changed = true;
  }
  return { data, changed };
};

/** Copy the class-day maps of `from` onto matching disciplines of `to` (state refresh after a merge). */
export const copyClassDayMaps = (from, to) => {
  if (!Array.isArray(to)) return to;
  return to.map((disc) => {
    const src = findDisc(from, disc);
    if (!src) return disc;
    return { ...disc, divisionGos: src.divisionGos, divisionDates: src.divisionDates };
  });
};
