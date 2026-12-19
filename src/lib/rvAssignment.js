// Pure helpers for assigning RV / camping SPOTS — the RV parallel of
// stallAssignment.js. RV areas store a quantity (`spotCount`); to place campers
// on a chart we materialize that into individual spots (R1, R2, …), each able to
// carry a `bookingId`. Spot ids are DETERMINISTIC (`${areaId}::spot::${n}`) so an
// assignment survives a reload even before the spots array is persisted.
// All functions are non-mutating.

import { sequenceFrom } from '@/lib/numberSequence';

// Turn an RV area's grid into a spots[] array, preserving what is already
// pinned to a spot. Spots are matched by their stable id — the visible number can
// be typed over (`customNumber`, e.g. 1001), so it is not a safe key. A spot with
// nothing typed is named R1, R2, … by its position.
// The grid size is `layoutCells` once the area has one (Robert 11-03: the camping type
// counts must not resize the grid). Older areas have none yet, so they follow spotCount.
export function ensureRvSpots(area) {
    const hasGrid = area?.layoutCells !== undefined && area?.layoutCells !== null && area?.layoutCells !== '';
    const count = Math.max(0, Number(hasGrid ? area.layoutCells : area?.spotCount) || 0);
    const priorList = area?.spots || [];
    const byId = new Map(priorList.map(s => [s.id, s]));
    // Older saves may not carry the deterministic id; fall back to the default name.
    const byDefaultName = new Map(priorList.filter(s => !s.customNumber).map(s => [s.number, s]));
    const spots = Array.from({ length: count }, (_, i) => {
        const n = i + 1;
        const id = `${area.id}::spot::${n}`;
        const prior = byId.get(id) || byDefaultName.get(`R${n}`) || null;
        const typed = String(prior?.customNumber ?? '').trim();
        return {
            ...(prior || {}),
            id,
            number: typed || `R${n}`,
            bookingId: prior?.bookingId || null,
        };
    });
    return { ...area, spots };
}

// ── Custom spot numbers (a facility that labels its own sites, e.g. 1001, 1002) ──
// Each returns a NEW spots[] for the area, ready for onUpdate('spots', …).

// Type one spot's number. Empty text clears it (back to R1, R2…).
export function setRvCustomNumber(area, spotId, value) {
    const typed = String(value ?? '').trim();
    const { spots } = ensureRvSpots(area);
    if (!spots.some(s => s.id === spotId)) return null;
    return ensureRvSpots({
        ...area,
        spots: spots.map(s => {
            if (s.id !== spotId) return s;
            const { customNumber, ...rest } = s;
            return typed ? { ...rest, customNumber: typed } : rest;
        }),
    }).spots;
}

// Number every spot from a start value: "1001" → 1001, 1002…  "A101" → A101, A102…
// Roadway / Empty / Blocked spots are skipped, so the real spots count up with no gaps.
export function fillRvSequence(area, start) {
    const labelAt = sequenceFrom(start);
    if (!labelAt) return null;
    const { spots } = ensureRvSpots(area);
    let k = 0;
    return ensureRvSpots({ ...area, spots: spots.map(s => (s.type ? s : { ...s, customNumber: labelAt(k++) })) }).spots;
}

// Forget every typed number.
export function clearRvCustomNumbers(area) {
    const { spots } = ensureRvSpots(area);
    return ensureRvSpots({ ...area, spots: spots.map(({ customNumber, ...rest }) => rest) }).spots;
}

// Mark a spot 'empty' or 'blocked' (or back to a normal spot with null). The
// stalling board already skips any unit whose type is not 'stall', so such a spot
// can never be given to a booking. A booked spot is refused (returns null) — move
// the exhibitor first. Same idea as the barn layout's Empty / Blocked boxes.
export function setRvSpotType(area, spotId, type) {
    const { spots } = ensureRvSpots(area);
    const spot = spots.find(s => s.id === spotId);
    if (!spot || spot.bookingId) return null;
    return spots.map(s => {
        if (s.id !== spotId) return s;
        const { type: _drop, ...rest } = s;
        // Only an Empty spot keeps the colour and word it was drawn with.
        const base = type === 'empty' ? rest : (({ color: _col, label: _lab, ...r }) => r)(rest);
        // Empty / Blocked / Roadway spots are not sellable, so they leave their camping type —
        // and the 30A / 50A that the paint gave them (otherwise it shows on a spot with no type).
        if (type === 'empty' || type === 'blocked' || type === 'roadway') {
            const { campingTypeId: _ct, ...noType } = base;
            if (!s.campingTypeId) return { ...noType, type };
            const { amps: _a, ...clean } = noType;
            return { ...clean, type };
        }
        return base;
    });
}

// Colour-coded Empty spots (Robert 11-09): paint a spot as Empty with a colour (null = plain
// Empty). Its word is kept. Refused (null) when an exhibitor is on it.
export function paintRvEmpty(area, spotId, color) {
    const next = setRvSpotType(area, spotId, 'empty');
    if (!next) return null;
    return next.map(s => {
        if (s.id !== spotId) return s;
        const { color: _c, ...rest } = s;
        return color ? { ...rest, color } : rest;
    });
}

// Type (or clear) the word on an Empty spot. Only Empty spots carry a word.
export function setRvSpotLabel(area, spotId, text) {
    const label = String(text ?? '').trim().slice(0, 40);
    const { spots } = ensureRvSpots(area);
    return spots.map(s => {
        if (s.id !== spotId || s.type !== 'empty') return s;
        const { label: _l, ...rest } = s;
        return label ? { ...rest, label } : rest;
    });
}

// Power rating (amps) for one spot. Allowed even when booked - it describes the site, not the layout.
export function setRvSpotAmps(area, spotId, amps) {
    const { spots } = ensureRvSpots(area);
    if (!spots.some(s => s.id === spotId)) return null;
    return spots.map(s => {
        if (s.id !== spotId) return s;
        const { amps: _drop, ...rest } = s;
        return amps ? { ...rest, amps: String(amps) } : rest;
    });
}

// ── Spot rotation (Robert 12-16: horizontal and 45° spots, like Paso Robles' RV lots) ──
// A spot is drawn upright (0, the default and what every older save has) or turned to 90°
// (sideways), 45° or -45° (diagonal parking). 0 is stored as NO field, so old layouts are
// byte-for-byte unchanged. Rotation is layout only: it never touches the number, type,
// camping type or booking, and it is allowed on a booked spot (the exhibitor keeps the spot).
export const RV_ROTATIONS = [0, 90, 45, -45];

export const normalizeRvRotation = (value) => {
    const n = Number(value);
    return RV_ROTATIONS.includes(n) ? n : 0;
};

// Size of a spot in half-spot grid squares: upright = 1 wide x 2 tall, sideways = 2 x 1.
// Two sideways spots stacked fill the same 2x2 block as two upright spots side by side.
// A diagonal spot keeps the upright footprint and is drawn tilted inside it.
export function rvSpotFootprint(spot) {
    return normalizeRvRotation(spot?.rotation) === 90 ? { w: 2, h: 1 } : { w: 1, h: 2 };
}

// What the Rotate tool does on each click: upright -> sideways -> 45 -> -45 -> upright.
export const nextRvRotation = (value) => {
    const i = RV_ROTATIONS.indexOf(normalizeRvRotation(value));
    return RV_ROTATIONS[(i + 1) % RV_ROTATIONS.length];
};

// A diagonal (45 / -45) spot keeps the upright footprint and is drawn tilted and a little
// smaller, with side room so its corners do not run into the next spot. Every view uses
// these same numbers, so the editor, public chart, print and Assign board agree.
export const RV_TILT_SCALE = 0.75;
export const RV_TILT_MARGIN_PX = 14;
// 45, -45 or 0 (not tilted).
export const rvTiltDeg = (spot) => {
    const r = normalizeRvRotation(spot?.rotation);
    return r === 45 || r === -45 ? r : 0;
};
// React style for the wrapper around a tilted spot; null when the spot is not tilted.
export const rvTiltStyle = (spot) => {
    const deg = rvTiltDeg(spot);
    return deg ? { margin: `0 ${RV_TILT_MARGIN_PX}px`, transform: `rotate(${deg}deg) scale(${RV_TILT_SCALE})` } : null;
};

// True when any spot in the list is turned. Charts draw such an area as free rows (each spot
// its own size); an area with no turned spot keeps the fixed grid it always had.
export const rvSpotsHaveRotation = (spots = []) => (spots || []).some(s => normalizeRvRotation(s?.rotation) !== 0);

// Turn one spot, or several at once (spotIds can be an id or a list), to `rotation`.
// Returns the new spots[], or null when none of the ids exist.
export function setRvSpotRotation(area, spotIds, rotation) {
    const ids = new Set([].concat(spotIds));
    const { spots } = ensureRvSpots(area);
    if (!spots.some(s => ids.has(s.id))) return null;
    const r = normalizeRvRotation(rotation);
    return spots.map(s => {
        if (!ids.has(s.id)) return s;
        const { rotation: _drop, ...rest } = s;
        return r ? { ...rest, rotation: r } : rest;
    });
}

// Copy the LAYOUT of one RV area onto another: spots per row, roadways, which spots are
// Empty / Blocked, and each spot's amps - matched by position (1st spot to 1st spot).
// Spot numbers and bookings on the target are left alone; a booked spot is never
// turned into Empty / Blocked.
export function copyRvLayout(source, target) {
    const from = ensureRvSpots(source).spots;
    const spots = ensureRvSpots(target).spots.map((spot, i) => {
        const src = from[i];
        const { type: _t, amps: _a, rotation: _r, stackOf: _so, stackDir: _sd, gap: _g, ...rest } = spot;
        const out = { ...rest };
        if (spot.bookingId) { if (spot.type) out.type = spot.type; }
        else if (src?.type) { out.type = src.type; if (src.gap) out.gap = true; }
        if (src?.amps) out.amps = src.amps;
        if (normalizeRvRotation(src?.rotation)) out.rotation = normalizeRvRotation(src.rotation);
        if (src?.stackOf) { out.stackOf = String(src.stackOf).replace(source.id, target.id); out.stackDir = src.stackDir === 'beside' ? 'beside' : 'below'; }
        return out;
    });
    return {
        layoutPerRow: Number(source.layoutPerRow) > 0 ? Number(source.layoutPerRow) : undefined,
        layoutRoadsAfter: [...(source.layoutRoadsAfter || [])],
        spots,
    };
}

// Spots that can really be sold: every grid spot except Roadway, Empty and Blocked ones.
// This is the area's total (header badge, booking cap, public chart) — not the typed type counts.
export const sellableRvSpotCount = (spots = []) => spots.filter(s => !s.type).length;

// Numbers used by more than one spot (ignoring case).
export function duplicateRvNumbers(spots = []) {
    const seen = new Map();
    for (const s of spots) {
        if (!s.number) continue;
        const key = String(s.number).toLowerCase();
        seen.set(key, (seen.get(key) || 0) + 1);
    }
    return new Set([...seen].filter(([, count]) => count > 1).map(([key]) => key));
}

// Materialize spots for every RV area.
export const ensureAllRvSpots = (rvAreas) => (rvAreas || []).map(ensureRvSpots);

// How many RV spots a booking asked for (across all rv line items).
export function getRequestedRvCount(booking) {
    if (!booking?.items) return 0;
    return booking.items.reduce((sum, it) => sum + (it.type === 'rv' ? (Number(it.qty) || 0) : 0), 0);
}

// Spots currently pinned to this booking (expects materialized areas with spots).
export function getAssignedRvSpotsForBooking(booking, rvAreas) {
    if (!booking?.id) return [];
    const result = [];
    for (const area of rvAreas || []) {
        for (const spot of area.spots || []) {
            if (spot.bookingId === booking.id) {
                result.push({ ...spot, areaId: area.id, areaName: area.name });
            }
        }
    }
    return result;
}

// Pin one spot to a booking (or clear with null). Returns NEW rvAreas.
// Stamps assignedAt (mirrors assignStallToBooking) so the exhibitor's
// reservation page can show when their camp spot was placed; reassigning
// resets the stamp to reflect the current spot, not history.
export function assignRvSpotToBooking(rvAreas, spotId, bookingId) {
    return (rvAreas || []).map(area => ({
        ...area,
        spots: (area.spots || []).map(spot =>
            spot.id === spotId
                ? { ...spot, bookingId: bookingId || null, assignedAt: bookingId ? new Date().toISOString() : null }
                : spot
        ),
    }));
}

// Clear a single spot.
export const unassignRvSpot = (rvAreas, spotId) => assignRvSpotToBooking(rvAreas, spotId, null);

// Batch-apply a set of {spotId, bookingId} placements in one pass — mirrors
// applyPlanToBarns in stallAssignment.js. Used to relocate a whole booking's
// (or group's) RV spots in a single save instead of one assign call per spot.
export function applyPlanToRvAreas(rvAreas, plan) {
    if (!plan?.length) return rvAreas;
    const bySpotId = new Map(plan.map(p => [p.spotId, p.bookingId]));
    const now = new Date().toISOString();
    return (rvAreas || []).map(area => ({
        ...area,
        spots: (area.spots || []).map(spot =>
            bySpotId.has(spot.id)
                ? { ...spot, bookingId: bySpotId.get(spot.id), assignedAt: now }
                : spot
        ),
    }));
}

// Clear EVERY spot pinned to a booking (mirrors unassignBookingStalls in
// stallAssignment.js) — used when a booking is cancelled or deleted, so its
// RV spots go back to available instead of staying stuck "taken" forever.
export function unassignBookingRvSpots(rvAreas, bookingId) {
    return (rvAreas || []).map(area => ({
        ...area,
        spots: (area.spots || []).map(spot =>
            spot.bookingId === bookingId ? { ...spot, bookingId: null, assignedAt: null } : spot
        ),
    }));
}

// ── Stacked spots (Robert 12-17: "add a box" under or beside a spot) ──
// A stacked spot lives at the END of spots[] and points at the spot it hangs on (`stackOf` =
// that spot's id, `stackDir` = 'below' | 'beside'). It is NOT part of the rows: rows are cut
// from the other spots only, so every older spot keeps its place and number, and the new
// spot simply takes the next free number (R36, R37...).
export const rvIsStacked = (spot) => !!spot?.stackOf;

export function splitRvStacks(spots = []) {
    return { base: spots.filter(s => !s.stackOf), extras: spots.filter(s => s.stackOf) };
}

// Rows of cells: each cell is [spot, ...spots stacked on it]. A plain area gives one-spot cells.
export function rvRowCells(spots = [], perRow = 10) {
    const { base, extras } = splitRvStacks(spots);
    const kids = new Map();
    extras.forEach(e => { kids.set(e.stackOf, [...(kids.get(e.stackOf) || []), e]); });
    const per = Math.max(1, Number(perRow) || 10);
    const rows = [];
    for (let i = 0; i < base.length; i += per) {
        rows.push(rvRowMinusSpareGaps(base.slice(i, i + per)).map(s => [s, ...(kids.get(s.id) || [])]));
    }
    return rows;
}

// A sideways spot is two upright spots wide, so it would push the rest of its row over (Robert 12-19).
// Clearing a spot leaves an invisible gap at the row's end (see clearRvSpots): that gap pays for the
// extra width. One gap is given up per sideways spot, so the row ends up as wide as its neighbours.
// A row with no gaps is left as it is. Works on one flat row of spots; returns the row without those gaps.
export function rvRowMinusSpareGaps(row = []) {
    let owed = row.filter(s => normalizeRvRotation(s?.rotation) === 90 && !s?.stackOf).length;
    if (!owed) return row;
    const out = [...row];
    for (let i = out.length - 1; i >= 0 && owed > 0; i--) {
        if (out[i]?.gap && !out[i].bookingId) { out.splice(i, 1); owed--; }
    }
    return out;
}

export const rvHasStacks = (spots = []) => (spots || []).some(rvIsStacked);

// Put a new spot below / beside each picked spot. New spots copy the picked spot's turn and
// (for Road / Empty / Blocked) its kind, never its booking, number or camping type.
// Returns the new spots[], or null when none of the ids exist.
export function addRvStackedSpots(area, spotIds, dir = 'below') {
    const ids = new Set([].concat(spotIds));
    const { spots } = ensureRvSpots(area);
    const picked = spots.filter(s => ids.has(s.id));
    if (!picked.length) return null;
    const added = [];
    const seen = new Set();
    picked.forEach((s) => {
        const rootId = s.stackOf || s.id;
        const key = `${s.id}|${dir}`;
        if (seen.has(key)) return;
        seen.add(key);
        // ensureRvSpots finds a spot's saved fields by id, so each new spot gets its positional id here.
        const next = { id: `${area.id}::spot::${spots.length + added.length + 1}`, bookingId: null, stackOf: rootId, stackDir: dir === 'beside' ? 'beside' : 'below' };
        if (normalizeRvRotation(s.rotation)) next.rotation = normalizeRvRotation(s.rotation);
        if (s.type) { next.type = s.type; if (s.color) next.color = s.color; }
        added.push(next);
    });
    return ensureRvSpots({ ...area, layoutCells: spots.length + added.length, spots: [...spots, ...added] }).spots;
}

// Re-key after a grid change: base spots first (in their new order), the stacked ones after,
// each pointing at its parent's NEW id. A stacked spot whose parent was removed goes too;
// that is refused (null) when an exhibitor is on it.
function rekeyWithStacks(areaId, base, extras) {
    const idOf = (i) => `${areaId}::spot::${i + 1}`;
    const map = new Map();
    base.forEach((s, i) => { if (s.id) map.set(s.id, idOf(i)); });
    const kept = [];
    for (const e of extras) {
        if (map.has(e.stackOf)) kept.push(e);
        else if (e.bookingId) return null;
    }
    const out = base.map((s, i) => ({ ...s, id: idOf(i) }));
    kept.forEach((e, k) => out.push({ ...e, id: idOf(base.length + k), stackOf: map.get(e.stackOf) }));
    return out;
}

// ── Grid growth (Robert 11-02: add rows / add columns; 11-09: on any of the four sides) ──
// Every function returns { spots, perRow, roadsAfter } for the caller to save, or null when it
// cannot be done. Spot ids are positional (`${areaId}::spot::${n}`), so after changing the grid
// we re-key every spot by its new position — each spot keeps its own booking, type, amps,
// colour, word and custom number. Roadways sit BETWEEN rows (index i = after row i), so they
// move with the rows when a row is added or removed at the top.
const perRowOf = (area) => Math.max(1, Number(area.layoutPerRow) || 10);
const roadsOf = (area) => [...(area.layoutRoadsAfter || [])];

// One more row of blank spots, at the bottom (default) or the top (everything moves down).
export function addRvRow(area, side = 'bottom') {
    const { base: spots, extras } = splitRvStacks(ensureRvSpots(area).spots);
    const perRow = perRowOf(area);
    // A new row takes the turn of the row it sits next to (the bottom row for 'bottom', the top row for 'top'),
    // spot by spot, so a row of sideways spots grows into another row of sideways spots (Robert 12-19).
    // Only turns are copied, never numbers, bookings, types or gaps. A short last row copies what it has.
    // Each new spot copies the spot straight above it (bottom) or below it (top). When the last row is short,
    // the first new spots finish that row, so "above" is worked out from each spot's own position.
    const blanks = Array.from({ length: perRow }, (_, i) => {
        const src = side === 'top' ? spots[i] : spots[spots.length + i - perRow];
        const rot = src && !src.gap ? normalizeRvRotation(src.rotation) : 0;
        return rot ? { bookingId: null, rotation: rot } : { bookingId: null };
    });
    if (side === 'top') {
        return { spots: rekeyWithStacks(area.id, [...blanks, ...spots], extras), perRow, roadsAfter: roadsOf(area).map(i => i + 1) };
    }
    return { spots: rekeyWithStacks(area.id, [...spots, ...blanks], extras), perRow, roadsAfter: roadsOf(area) };
}

// One more spot at the end of every row (right, default) or the start (left: everything moves
// right). Rows are rebuilt from the current width.
export function addRvColumn(area, side = 'right') {
    const { base: spots, extras } = splitRvStacks(ensureRvSpots(area).spots);
    const perRow = perRowOf(area);
    const out = [];
    for (let i = 0; i < spots.length; i += perRow) {
        const row = spots.slice(i, i + perRow);
        out.push(...(side === 'left' ? [{ bookingId: null }, ...row] : [...row, { bookingId: null }]));
    }
    return { spots: rekeyWithStacks(area.id, out, extras), perRow: Math.min(40, perRow + 1), roadsAfter: roadsOf(area) };
}

// ── Clear spots (Robert 12-19: "a Clear button so I can get rid of the leftover ends") ──
// Takes the picked spots OUT of the grid. In each row the spots that are left close up to the
// left; because every row is cut at the same width, the row's end is filled with invisible
// `gap` spots (type 'empty' + gap:true: never sold, drawn as nothing). The last row simply gets
// shorter, and a row that is nothing but gaps disappears (its roadway goes with it).
// A spot stacked on a cleared spot goes with it. Refused (null) when nothing is picked or an
// exhibitor is on any spot that would go. Returns { spots, perRow, roadsAfter } like removeRvRow.
export const rvIsGap = (spot) => !!spot?.gap;

export function clearRvSpots(area, spotIds) {
    const ids = new Set([].concat(spotIds));
    const { spots } = ensureRvSpots(area);
    const { base, extras } = splitRvStacks(spots);
    const picked = spots.filter(s => ids.has(s.id) && !s.gap);
    if (!picked.length) return null;
    const gone = new Set(picked.map(s => s.id));
    const goneExtras = extras.filter(e => gone.has(e.stackOf));
    if ([...picked, ...goneExtras].some(s => s.bookingId)) return null;
    goneExtras.forEach(e => gone.add(e.id));
    const keptExtras = extras.filter(e => !gone.has(e.id));

    const perRow = perRowOf(area);
    const out = [];
    const keptRows = []; // original row index of every row that survived
    for (let i = 0, r = 0; i < base.length; i += perRow, r++) {
        const row = base.slice(i, i + perRow);
        const isLast = i + perRow >= base.length;
        const real = row.filter(s => !gone.has(s.id) && !s.gap);
        if (!real.length) continue; // nothing but gaps / cleared spots: the row goes
        const pad = isLast ? 0 : row.length - real.length;
        out.push(...real, ...Array.from({ length: pad }, () => ({ bookingId: null, type: 'empty', gap: true })));
        keptRows.push(r);
    }
    const roadsAfter = [...new Set(roadsOf(area)
        .map(r => keptRows.filter(k => k <= r).length - 1)
        .filter(n => n >= 0 && n < keptRows.length - 1))].sort((a, b) => a - b);
    const next = rekeyWithStacks(area.id, out, keptExtras);
    return next ? { spots: next, perRow, roadsAfter } : null;
}

// When an area's spot count goes DOWN, drop the extra spots from the saved list — the public
// stalling chart and the printed chart read the saved list as-is. A spot with an exhibitor on
// it is never dropped: the list is cut only after the last booked spot.
export function trimRvSpots(area, count) {
    const all = area?.spots || [];
    const target = Math.max(0, Number(count) || 0);
    if (all.length <= target) return all;
    let lastBooked = -1;
    all.forEach((s, i) => { if (s.bookingId) lastBooked = i; });
    const keep = Math.max(target, lastBooked + 1);
    return ensureRvSpots({ ...area, spotCount: keep, layoutCells: keep }).spots;
}

// Take the bottom row (default) or the top row off the grid. Refused (null) when an exhibitor
// sits on one of its spots, or only one row is left.
export function removeRvRow(area, side = 'bottom') {
    const { base: spots, extras } = splitRvStacks(ensureRvSpots(area).spots);
    const perRow = perRowOf(area);
    if (spots.length <= perRow) return null;
    if (side === 'top') {
        if (spots.slice(0, perRow).some(s => s.bookingId)) return null;
        const roadsAfter = roadsOf(area).filter(i => i >= 1).map(i => i - 1);
        const top = rekeyWithStacks(area.id, spots.slice(perRow), extras);
        return top ? { spots: top, perRow, roadsAfter } : null;
    }
    const lastRow = spots.length % perRow || perRow;
    const kept = spots.slice(0, spots.length - lastRow);
    if (spots.slice(kept.length).some(s => s.bookingId)) return null;
    const rowsLeft = Math.ceil(kept.length / perRow);
    const trimmed = rekeyWithStacks(area.id, kept, extras);
    return trimmed ? { spots: trimmed, perRow, roadsAfter: roadsOf(area).filter(i => i < rowsLeft - 1) } : null;
}

// Take the last spot off every row (right, default) or the first (left). Refused (null) when
// an exhibitor sits on one of them.
export function removeRvColumn(area, side = 'right') {
    const { base: spots, extras } = splitRvStacks(ensureRvSpots(area).spots);
    const perRow = perRowOf(area);
    if (perRow <= 1) return null;
    const kept = [];
    for (let i = 0; i < spots.length; i += perRow) {
        const row = spots.slice(i, i + perRow);
        if (side === 'left') {
            if (row[0]?.bookingId) return null;
            kept.push(...row.slice(1));
        } else {
            if (row.length === perRow && row[perRow - 1].bookingId) return null;
            kept.push(...(row.length === perRow ? row.slice(0, perRow - 1) : row));
        }
    }
    const narrowed = rekeyWithStacks(area.id, kept, extras);
    return narrowed ? { spots: narrowed, perRow: perRow - 1, roadsAfter: roadsOf(area) } : null;
}
