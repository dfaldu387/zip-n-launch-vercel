// Where a pattern book and its show's Schedule no longer match, and how new classes
// reach the book. Pattern groups are never changed here: a new class arrives
// ungrouped, and nothing is ever removed from the book.

const keyOf = (d) => d?.id ?? d?.name;
const idOf = (d) => (typeof d === 'string' ? d : (d?.baseId ?? d?.id ?? null));

const nameOf = (d) => String(d?.name || '').trim().toLowerCase();

/**
 * The same discipline on the other side. Ids win; the Schedule and the book can
 * hold one discipline under different ids, so then the name decides. `own` is the
 * list `wanted` comes from: a name never steals another discipline's id match.
 */
export const findSameDiscipline = (list, wanted, own = []) => {
  const byId = (list || []).find((d) => keyOf(d) === keyOf(wanted));
  if (byId) return byId;
  if (!nameOf(wanted)) return undefined;
  const ownKeys = new Set(own.map(keyOf));
  const sameName = (list || []).filter((d) => nameOf(d) === nameOf(wanted) && !ownKeys.has(keyOf(d)));
  if (sameName.length < 2) return sameName[0];
  const mine = classesOf(wanted);
  return sameName.find((d) => [...classesOf(d).keys()].some((id) => mine.has(id)));
};

/** classId -> { assocId, key } for the classes ticked in a discipline (key is null if only listed). */
const classesOf = (discipline) => {
  const out = new Map();
  Object.entries(discipline?.divisions || {}).forEach(([assocId, keys]) => {
    Object.entries(keys || {}).forEach(([key, on]) => { if (on) out.set(`${assocId}-${key}`, { assocId, key }); });
  });
  (discipline?.divisionOrder || []).forEach((entry) => {
    const id = idOf(entry);
    if (id && !out.has(id)) out.set(id, { assocId: null, key: null });
  });
  return out;
};

const groupedIds = (discipline) => new Set((discipline?.patternGroups || []).flatMap((g) => (g.divisions || []).map(idOf)));

const bookClassIds = (discipline) => new Set([...classesOf(discipline).keys(), ...groupedIds(discipline)]);

/** "AQHA-Amateur - Amateur" -> "Amateur", "AQHA-custom-Mini" -> "Mini". */
export const classLabel = (classId, info) => {
  const raw = info?.key ?? String(classId).replace(/^[^-]+-/, '');
  const parts = raw.replace(/^custom-/i, '').split(' - ').map((p) => p.trim());
  // "Youth - Youth 13 & Under" already names its group, so the group is not repeated.
  return parts.filter((p, i) => !parts.slice(i + 1).some((later) => later.includes(p))).join(' - ');
};

/**
 * Add the Schedule classes the book has never been offered. `known` lists the
 * 'discipline|classId' keys already offered, so a class someone removed from the
 * book on purpose is not brought back.
 * Returns { disciplines (null when nothing was added), known, added: [{ discipline, className }] }.
 */
export const addNewScheduleClasses = (showDisciplines, bookDisciplines, known = []) => {
  const seen = new Set(known);
  const added = [];
  if (!Array.isArray(showDisciplines) || !Array.isArray(bookDisciplines)) return { disciplines: null, known, added };

  const disciplines = bookDisciplines.map((book) => {
    const show = findSameDiscipline(showDisciplines, book, bookDisciplines);
    if (!show) return book;
    const have = bookClassIds(book);
    let next = book;
    classesOf(show).forEach((info, classId) => {
      const mapKey = `${keyOf(book)}|${classId}`;
      const offered = seen.has(mapKey);
      seen.add(mapKey);
      if (offered || have.has(classId)) return;
      next = { ...next, divisionOrder: [...(next.divisionOrder || []), classId] };
      if (info.key !== null) {
        next.divisions = { ...(next.divisions || {}), [info.assocId]: { ...(next.divisions?.[info.assocId] || {}), [info.key]: true } };
      }
      ['divisionDates', 'divisionGos', 'divisionPrintTitles'].forEach((field) => {
        if (show[field]?.[classId] !== undefined) next[field] = { ...(next[field] || {}), [classId]: show[field][classId] };
      });
      const custom = (show.customDivisions || []).find((c) => c.assocId === info.assocId && info.key === `custom-${c.name}`);
      if (custom) next.customDivisions = [...(next.customDivisions || []), custom];
      added.push({ discipline: book.name || keyOf(book), className: classLabel(classId, info) });
    });
    return next;
  });

  return { disciplines: added.length > 0 ? disciplines : null, known: [...seen], added };
};

/**
 * Everything that still differs. Reading only.
 *   missing       - in the Schedule, not in the book
 *   removed       - in the book, no longer in the Schedule
 *   newDisciplines / extraDisciplines - whole disciplines on one side only
 *   ungrouped     - book classes waiting to be put in a pattern group
 *   showDates     - { show, book } when the show's own dates differ
 */
export const findScheduleMismatches = (showPd, bookPd) => {
  const result = { missing: [], removed: [], newDisciplines: [], extraDisciplines: [], ungrouped: [], showDates: null };
  const isPatternClass = (d) => !['timed', 'additional'].includes(d?.discipline_group);
  const show = (showPd?.disciplines || []).filter(isPatternClass);
  const book = (bookPd?.disciplines || []).filter(isPatternClass);
  if (show.length === 0 || book.length === 0) return result;

  show.forEach((s) => {
    const b = findSameDiscipline(book, s, show);
    if (!b) { result.newDisciplines.push(s.name || keyOf(s)); return; }
    const have = bookClassIds(b);
    const wanted = classesOf(s);
    wanted.forEach((info, classId) => {
      if (!have.has(classId)) result.missing.push({ discipline: b.name, className: classLabel(classId, info) });
    });
    if (wanted.size === 0) return;
    const grouped = groupedIds(b);
    const grouping = !!b.pattern && grouped.size > 0;
    classesOf(b).forEach((info, classId) => {
      if (!wanted.has(classId)) result.removed.push({ discipline: b.name, className: classLabel(classId, info) });
      else if (grouping && !grouped.has(classId)) result.ungrouped.push({ discipline: b.name, className: classLabel(classId, info) });
    });
  });
  book.forEach((b) => { if (!findSameDiscipline(show, b, book)) result.extraDisciplines.push(b.name || keyOf(b)); });

  const range = (pd) => [pd?.startDate, pd?.endDate].map((d) => String(d || '').slice(0, 10));
  const [showRange, bookRange] = [range(showPd), range(bookPd)];
  if (showRange[0] && bookRange[0] && showRange.join() !== bookRange.join()) {
    result.showDates = { show: showRange, book: bookRange };
  }
  return result;
};

/**
 * One line per class and Go: from the first date seen to the newest one. A class that
 * ended up back on its first date is dropped.
 */
export const mergeDateMoves = (earlier = [], latest = []) => {
  const byClass = new Map();
  [...earlier, ...latest].forEach((move) => {
    const key = `${move.discipline}|${move.className}|${move.go}`;
    const first = byClass.get(key);
    byClass.set(key, first ? { ...move, from: first.from } : move);
  });
  return [...byClass.values()].filter((move) => move.from !== move.to);
};

export const hasMismatch = (m) => !!m && (
  !!m.showDates || [m.missing, m.removed, m.newDisciplines, m.extraDisciplines, m.ungrouped].some((list) => list.length > 0)
);
