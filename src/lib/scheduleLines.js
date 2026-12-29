// Schedule builder helpers on top of showBillUtils: the "AHA Pure Bred" tag, typed-over lines and
// numbers, arena order, and keeping the stored show bill in step with the choices made elsewhere.
import { getAllClassItems, parseDivisionId, renumberShowBill, syncGoClasses } from './showBillUtils';

const clone = (value) => JSON.parse(JSON.stringify(value));

// ── Sub-type and association tag ─────────────────────────────────

/** "Pure Bred", "Half-Bred"... or '' when the discipline has no sub-type. */
export function getSubTypeName(cls, associationsData) {
    const subType = cls?.discipline?.sub_association_type;
    if (!subType) return '';
    const assocId = cls.discipline.association_id || cls.assocId;
    const assoc = associationsData?.find(a => a.id === assocId);
    return assoc?.sub_association_info?.types?.find(t => t.id === subType)?.name || '';
}

// ── Parts of a class line ────────────────────────────────────────

/** The switches in Schedule Layout, in the order the parts print. */
export const LINE_PARTS = [
    { key: 'discipline', setting: 'showDiscipline', label: 'Discipline', example: 'Trail – Western' },
    { key: 'division', setting: 'showDivision', label: 'Division', example: 'Amateur' },
    { key: 'level', setting: 'showDivisionLevel', label: 'Division level', example: '(ATR)' },
    { key: 'go', setting: 'showGo', label: 'Go', example: '(Prelims)' },
    { key: 'association', setting: 'showAssociations', label: 'Association', example: 'AHA' },
    { key: 'subType', setting: 'showSubCategory', label: 'Sub-category', example: 'Pure Bred' },
];

/** Which parts print. Everything is on by default. */
export function lineParts(settings) {
    const parts = Object.fromEntries(LINE_PARTS.map(p => [p.key, settings?.[p.setting] !== false]));
    // "Show association badges" used to hide both; a show saved with it off keeps looking that way.
    if (settings?.showSubCategory === undefined) parts.subType = parts.association;
    return parts;
}

const ALL_PARTS = lineParts();

/** The class name with only the chosen parts. */
export function getClassName(cls, parts = ALL_PARTS) {
    if (!cls) return '';
    if (parts.discipline && parts.division && parts.level && parts.go) return cls.name;
    // A print title typed in Configure Classes is one piece; only the go can be left off it.
    if (cls.discipline?.divisionPrintTitles?.[cls.divisionId]) return parts.go ? cls.name : cls.baseName;
    const raw = parseDivisionId(cls.divisionId).divisionName.replace(/^custom-/, '');
    const cut = raw.indexOf(' - ');
    const division = cut === -1 ? '' : raw.slice(0, cut);
    const level = cut === -1 ? raw : raw.slice(cut + 3);
    const shownDivision = [parts.division && division, parts.level && level].filter(Boolean).join(' - ');
    const name = [parts.discipline && cls.disciplineName, shownDivision].filter(Boolean).join(' ');
    const go = parts.go ? cls.name.slice(cls.baseName.length) : '';
    // Never print an empty line
    return name ? `${name}${go}` : cls.name;
}

/** "AHA" or "AHA Pure Bred". */
export function getClassTag(cls, associationsData, parts = ALL_PARTS) {
    const assoc = associationsData?.find(a => a.id === cls?.assocId);
    return [parts.association && (assoc?.abbreviation || cls?.assocId), parts.subType && getSubTypeName(cls, associationsData)]
        .filter(Boolean).join(' ');
}

export const findClass = (allClassItems, classId) =>
    allClassItems.find(c => c.id === classId) || allClassItems.find(c => c.divisionId === classId);

const boxClasses = (item, allClassItems) => (item.classes || []).map(id => findClass(allClassItems, id)).filter(Boolean);

/** The tag printed after a box's line; '' once the line was typed over. */
export function getBoxTag(item, allClassItems, associationsData, parts = ALL_PARTS) {
    if (item.noTag) return '';
    return [...new Set(boxClasses(item, allClassItems).map(c => getClassTag(c, associationsData, parts)))].filter(Boolean).join(', ');
}

/** A box's first line. Typed or renamed lines stay as they are; automatic ones follow the parts. */
export function getBoxTitle(item, allClassItems, parts = ALL_PARTS) {
    const classes = boxClasses(item, allClassItems);
    const first = classes[0];
    if (classes.length === 1 && !item.noTag && !item.customTitle) {
        const second = ' (Second Go)';
        if (!item.title || item.title === first.name || item.title === first.baseName) return getClassName(first, parts);
        if (item.title === `${first.name}${second}`) return `${getClassName(first, parts)}${parts.go ? second : ''}`;
    }
    return item.title || getClassName(first, parts);
}

// Saved on the box for the public page, which has no association list. Only boxes with a
// sub-type get one, so other shows' public schedules look as before.
function syncBoxTags(showBill, allClassItems, associationsData, parts) {
    if (!associationsData?.length) return showBill;
    let changed = false;
    const days = showBill.days.map(day => ({
        ...day,
        arenas: (day.arenas || []).map(arena => ({
            ...arena,
            items: (arena.items || []).map(item => {
                if (item.type !== 'classBox') return item;
                const hasSubType = boxClasses(item, allClassItems).some(c => getSubTypeName(c, associationsData));
                const tag = hasSubType ? getBoxTag(item, allClassItems, associationsData, parts) : '';
                if (tag === (item.tag || '')) return item;
                changed = true;
                return { ...item, tag };
            }),
        })),
    }));
    return changed ? { ...showBill, days } : showBill;
}

// ── Arena order ──────────────────────────────────────────────────

/**
 * Move one arena to the top, up or down. `visibleIds` limits the move to the arenas on screen
 * (one day's), so "up" passes the arena shown above it.
 */
export function moveArena(arenas, arenaId, where, visibleIds) {
    const list = [...(arenas || [])];
    const from = list.findIndex(a => a.id === arenaId);
    if (from === -1) return arenas;
    const shown = list.filter(a => !visibleIds || visibleIds.includes(a.id));
    const at = shown.findIndex(a => a.id === arenaId);
    const target = where === 'top' ? shown[0] : shown[where === 'up' ? at - 1 : at + 1];
    if (!target || target.id === arenaId) return arenas;
    const to = list.findIndex(a => a.id === target.id);
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    return list;
}

/** Put each day's arenas in the order set in Arenas & Dates. Same object when already in order. */
export function orderShowBillArenas(showBill, arenas) {
    if (!showBill?.days) return showBill;
    const order = new Map((arenas || []).map((a, i) => [a.id, i]));
    const rank = (a) => order.get(a.id) ?? order.size;
    let changed = false;
    const days = showBill.days.map(day => {
        const current = day.arenas || [];
        const sorted = [...current].sort((a, b) => rank(a) - rank(b));
        if (sorted.every((a, i) => a === current[i])) return day;
        changed = true;
        return { ...day, arenas: sorted };
    });
    return changed ? renumberShowBill({ ...showBill, days }) : showBill;
}

// ── Numbering ────────────────────────────────────────────────────

// Numbers are stored on the boxes and read by results and the public page, so the numbering
// chosen in Schedule Layout has to be written to the show bill, not only to the preview.
function applyNumberSettings(showBill, layoutSettings) {
    if (!layoutSettings) return showBill;
    const mode = layoutSettings.numberingMode || 'global';
    const start = layoutSettings.startClassNumber || 1;
    const settings = showBill.settings || {};
    if (mode === (settings.numberingMode || 'global') && start === (settings.startClassNumber || 1)) return showBill;
    return renumberShowBill({ ...showBill, settings: { ...settings, numberingMode: mode, startClassNumber: start } });
}

/** Everything chosen outside the schedule, applied to it. Same object when nothing changed. */
export function syncShowBill(formData, associationsData) {
    if (!formData.showBill?.days) return formData.showBill;
    const classItems = getAllClassItems(formData);
    let next = syncGoClasses(formData.showBill, classItems);
    next = orderShowBillArenas(next, formData.arenas);
    next = applyNumberSettings(next, formData.layoutSettings);
    return syncBoxTags(next, classItems, associationsData, lineParts(formData.layoutSettings));
}

// ── Typed-over lines and numbers ─────────────────────────────────

const changeItem = (showBill, itemId, change) => {
    const next = clone(showBill);
    for (const day of next.days) {
        for (const arena of day.arenas) {
            const item = arena.items.find(i => i.id === itemId);
            if (item) {
                change(item);
                return next;
            }
        }
    }
    return showBill;
};

/**
 * Save a line as typed. A class box then prints exactly that text (no tag added); clearing
 * the text brings the automatic line back.
 */
export function editLine(showBill, itemId, text, allClassItems) {
    const value = text.trim();
    return changeItem(showBill, itemId, (item) => {
        if (item.type !== 'classBox') {
            if (value) item.title = value;
            return;
        }
        if (value) {
            item.title = value;
            item.customTitle = true;
            item.noTag = true;
            return;
        }
        delete item.customTitle;
        delete item.noTag;
        const first = boxClasses(item, allClassItems)[0];
        item.title = item.isSecondGo && first ? `${first.name} (Second Go)` : first?.name || '';
    });
}

/** Text of one class listed under a grouped box. Empty = automatic. */
export function editClassLine(showBill, itemId, classId, text) {
    const value = text.trim();
    return changeItem(showBill, itemId, (item) => {
        const labels = { ...(item.classLabels || {}) };
        if (value) labels[classId] = value;
        else delete labels[classId];
        item.classLabels = labels;
    });
}

/** Type a box's number by hand. Empty = automatic again. */
export function setCustomNumber(showBill, itemId, text) {
    const value = String(text).trim();
    const next = changeItem(showBill, itemId, (item) => {
        if (value) item.customNumber = value;
        else delete item.customNumber;
    });
    return next === showBill ? showBill : renumberShowBill(next);
}

export const countCustomNumbers = (showBill) =>
    (showBill?.days || []).flatMap(d => d.arenas || []).flatMap(a => a.items || []).filter(i => i.customNumber).length;

export function clearCustomNumbers(showBill) {
    const next = clone(showBill);
    next.days.forEach(d => d.arenas.forEach(a => a.items.forEach(i => { delete i.customNumber; })));
    return renumberShowBill(next);
}
