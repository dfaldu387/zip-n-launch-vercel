// Stalling / camping chart printer.
//
// Opens a clean, print-ready window showing each barn as a grid of stalls. What is
// written inside each box follows the LAYER the organizer picked on the Assign board
// — names, trainer/group, horses, shavings bags or pre-bedding — so the same screen
// can be shared as several different sheets ("one that shows all the names, one that
// shows how many bags of shavings, one that shows which stalls were pre-bedded").
//
// Each trainer / group block is outlined in that group's own colour and tagged with
// its name, matching the on-screen board.

import { ensureAllRvSpots, rvSpotsHaveRotation, rvHasStacks, rvRowCells, normalizeRvRotation, rvTiltDeg, RV_TILT_SCALE, RV_TILT_MARGIN_PX } from '@/lib/rvAssignment';
import { gridCols, computeGridLabels, labelValue, cellAppearance, isWalkway } from '@/lib/barnGrid';
import { buildLayerIndex, layerCell, layerById, layerLegend } from '@/lib/stallLayers';

// Ordered so the first 12 colours are all clearly distinct (no two greens / teals /
// reds) — spread across the wheel and varied in lightness. MUST stay identical to the
// PALETTE in components/housing/AssignBoard.jsx so a person reads the same colour on the
// board, the RV view and the printout.
const PALETTE = [
    '#2563eb', '#e11d48', '#16a34a', '#f59e0b', '#7c3aed',
    '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569',
    '#0d9488', '#a21caf', '#ca8a04', '#4f46e5', '#92400e',
];

const NO_GROUP = '__none__';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]
));

const rvCols = (area) => Number(area.layoutPerRow) > 0 ? Number(area.layoutPerRow) : Math.min(Math.max(1, Number(area.spotCount) || 1), 10);

// Hex + 2-digit alpha, so a faded (muted) stall still hints at its owner's colour —
// same rule the on-screen board uses.
const withAlpha = (hex, aa) => `${hex}${aa}`;

// Same rule the board uses: a manual group wins, else the trainer / ranch name, else
// the exhibitor's own name (a solo booking still prints as a named block of one).
const groupNameOf = (b) => {
    const manual = (b.stallGroup || '').trim();
    if (manual === NO_GROUP) return '';
    if (manual) return manual;
    const trainer = (b.trainerName || '').trim();
    if (trainer) return trainer;
    return (b.exhibitorName || '').trim();
};

// Room labels shown in non-stall boxes; aisle/empty print blank for a clean chart.
// Widest strip printed in one piece; wider barns wrap into stacked strips.
const MAX_PRINT_COLS = 20;
const ROOM_LABELS = { office: 'Office', feed: 'Feed', wash: 'Wash', tack: 'Tack' };

function buildStallingChartHtml({
    barns = [], rvAreas = [], bookings = [], supplies = [],
    layer = ['number'], showName = 'Show', facility = '', dateRange = '',
    perBarnPages = false,
}, autoPrint = false) {
    const layerIds = Array.isArray(layer) ? layer : [layer];
    // Stable color per booking that owns stalls (same order the board uses).
    const active = (bookings || []).filter(b => b && b.status !== 'cancelled');
    const stallBookings = active.filter(b => b.orderType !== 'live-supply');
    const colorByBooking = {};
    active.forEach((b, i) => { colorByBooking[b.id] = PALETTE[i % PALETTE.length]; });
    const bookingById = Object.fromEntries((bookings || []).map(b => [b.id, b]));

    // Groups → one colour and one name each, plus bookingId → groupId, so the printed
    // chart outlines and tags each block exactly like the Assign board.
    const groupKeys = [];
    const groupLabel = {};
    for (const b of stallBookings) {
        const name = groupNameOf(b);
        if (!name) continue;
        const k = name.toLowerCase();
        if (!groupKeys.includes(k)) { groupKeys.push(k); groupLabel[k] = name; }
    }
    const colorByGroup = {};
    groupKeys.forEach((k, i) => { colorByGroup[k] = PALETTE[i % PALETTE.length]; });
    const groupIdByBooking = {};
    stallBookings.forEach(b => { const n = groupNameOf(b); if (n) groupIdByBooking[b.id] = n.toLowerCase(); });

    // The numbers/names the checked fields write inside each box.
    const index = buildLayerIndex({ bookings, barns, supplies });
    const layerLabel = layerIds.map(id => layerById(id).label).join(' + ');

    // Inset box-shadow drawing the group outline only on the boundary sides, in the
    // group's own colour so two touching blocks never look like one. The 1px border
    // sits outside that shadow, so recolour the boundary sides too — otherwise the
    // block is ringed in the exhibitor's colour and reads as the wrong group.
    const outlineStyle = (sides, color) => {
        if (!sides) return '';
        const p = [];
        const b = [];
        // A white inner line beside the group colour so the outline still reads on top
        // of a dark, solid-filled box (identical to the board's outlineShadow).
        if (sides.top) { p.push(`inset 0 3px 0 0 ${color}`, `inset 0 4px 0 0 rgba(255,255,255,0.75)`); b.push(`border-top-color:${color}`); }
        if (sides.bottom) { p.push(`inset 0 -3px 0 0 ${color}`, `inset 0 -4px 0 0 rgba(255,255,255,0.75)`); b.push(`border-bottom-color:${color}`); }
        if (sides.left) { p.push(`inset 3px 0 0 0 ${color}`, `inset 4px 0 0 0 rgba(255,255,255,0.75)`); b.push(`border-left-color:${color}`); }
        if (sides.right) { p.push(`inset -3px 0 0 0 ${color}`, `inset -4px 0 0 0 rgba(255,255,255,0.75)`); b.push(`border-right-color:${color}`); }
        return p.length ? `box-shadow:${p.join(', ')};${b.join(';')};` : '';
    };

    // Build the HTML for one box (stall or RV spot). RV spots carry no `type` and no
    // layer, so they render as free/taken with their number.
    const cellHtml = (unit, { outline = '', useLayer = false } = {}) => {
        const type = unit.type || 'stall';
        if (type === 'roadway') return '<div class="cell room road">Road</div>';
        if (type !== 'stall') {
            // Blocked shows its number; office/feed/wash/tack show their name; aisle &
            // empty print blank so walkways don't clutter the chart.
            // A colour-coded Empty box prints as a block of colour with its word in the middle
            // (overflow visible so a long word spans its neighbours).
            const look = cellAppearance(unit);
            if (look) {
                const fillCss = look.fill ? `background:${look.fill};border-color:${look.fill};` : '';
                const inkCss = look.ink ? `color:${look.ink};` : '';
                return `<div class="cell room painted" style="${fillCss}${inkCss}${look.label ? 'z-index:1;' : ''}">${look.label ? `<span class="plabel">${esc(look.label)}</span>` : ''}</div>`;
            }
            const label = type === 'blocked' ? esc(unit.number) : esc(ROOM_LABELS[type] || '');
            return `<div class="cell room">${label}</div>`;
        }
        const owner = unit.bookingId ? bookingById[unit.bookingId] : null;
        const amps = unit.amps ? `<span class="num2">${esc(unit.amps)}A</span>` : '';
        if (!owner) return `<div class="cell free"><span class="num">${esc(unit.number)}</span>${amps}</div>`;

        const base = colorByBooking[owner.id] || '#2563eb';
        const info = useLayer ? layerCell(layerIds, { unit, index }) : { lines: [], num: '', tone: 'booked' };
        // Match the on-screen board: fill the box with the owner's colour and print the
        // name in white so the chart reads the same everywhere. Pre-bedded stalls are
        // amber; a stall with nothing to show on this layer fades to a light wash of the
        // owner's colour with dark text.
        const warm = info.tone === 'warm';
        const pale = info.tone === 'muted';
        const fill = warm ? '#f59e0b' : pale ? withAlpha(base, '55') : base;
        const firstLine = info.lines?.[0];
        const main = esc(firstLine ? firstLine.text : (info.num || unit.number));
        // Hierarchy: main field, exhibitor sub-line (Trainer layer), any further checked
        // fields stacked below, then the stall number last — matches the on-screen board.
        const subExhibitor = firstLine?.subExhibitor ? `<span class="num3">${esc(firstLine.subExhibitor)}</span>` : '';
        const extraLines = (info.lines || []).slice(1).map(l => `<span class="num3">${esc(l.text)}</span>`).join('');
        const sub = info.num ? `<span class="num2">${esc(info.num)}</span>` : '';
        const cls = `cell taken${pale ? ' pale' : ''}`;
        return `<div class="${cls}" style="background:${fill};border-color:${fill};${outline}">
            <span class="name">${main}</span>
            ${subExhibitor}
            ${extraLines}
            ${sub}
            ${amps}
        </div>`;
    };

    const containerBlock = (name, cols, units, rowLabels = [], colLabels = [], useLayer = false, hideName = false, roadsAfter = []) => {
        const total = units.filter(u => (u.type || 'stall') === 'stall').length;
        const assigned = units.filter(u => (u.type || 'stall') === 'stall' && u.bookingId).length;
        // Spots stacked below / beside another are not part of the rows (see rvAssignment.js).
        const stacked = rvHasStacks(units);
        const cellRows = stacked ? rvRowCells(units, cols) : null;
        const rowCount = stacked ? cellRows.length : Math.ceil(units.length / cols);
        const { rowLabels: defRows, colLabels: defCols } = computeGridLabels(units, cols);
        const gOf = (j) => (j >= 0 && j < units.length && units[j]?.bookingId) ? groupIdByBooking[units[j].bookingId] : null;
        // A row of nothing but aisle / empty boxes prints as one thin walkway strip,
        // the same as on screen — a band of tall blank boxes just wastes the page.
        const isWalkwayRow = (ri) => {
            const row = units.slice(ri * cols, ri * cols + cols);
            return row.length > 0 && row.every(isWalkway);
        };
        // One grid for columns [c0, c1). A very wide barn (say 100 columns) is cut into
        // several strips of at most MAX_PRINT_COLS columns, stacked down the page, so
        // every box stays big enough to read instead of shrinking to a sliver.
        const stripGrid = (c0, c1) => {
            const width = c1 - c0;
            // Header row: a blank corner then one column label per column.
            let cells = `<div class="hcell corner"></div>`;
            for (let ci = c0; ci < c1; ci++) cells += `<div class="hcell">${esc(labelValue(colLabels, defCols, ci))}</div>`;
            for (let ri = 0; ri < rowCount; ri++) {
                if (useLayer && isWalkwayRow(ri)) {
                    cells += `<div class="hcell rlabel thin">${esc(labelValue(rowLabels, defRows, ri))}</div>`;
                    cells += `<div class="aisle" style="grid-column:span ${width}"></div>`;
                    continue;
                }
                cells += `<div class="hcell rlabel">${esc(labelValue(rowLabels, defRows, ri))}</div>`;
                for (let ci = c0; ci < c1; ci++) {
                    const idx = ri * cols + ci;
                    const unit = units[idx];
                    if (!unit) { cells += `<div class="cell free"></div>`; continue; }
                    const gid = unit.bookingId ? groupIdByBooking[unit.bookingId] : null;
                    let outline = '';
                    if (gid) {
                        const sides = {
                            top: gOf(idx - cols) !== gid,
                            bottom: gOf(idx + cols) !== gid,
                            left: ci === c0 || gOf(idx - 1) !== gid,
                            right: ci === c1 - 1 || gOf(idx + 1) !== gid,
                        };
                        // Group identity is carried by the coloured block + the top legend
                        // (Robert's pick — a long name never fit inside one narrow box), so we
                        // draw only the group outline here, no on-box name tag.
                        outline = outlineStyle(sides, colorByGroup[gid]);
                    }
                    cells += cellHtml(unit, { outline, useLayer });
                }
                // RV areas: a roadway strip between rows (set in the RV editor).
                if (ri < rowCount - 1 && roadsAfter.includes(ri)) {
                    cells += `<div class="hcell"></div><div class="road" style="grid-column:span ${width}">Roadway</div>`;
                }
            }
            return `<div class="grid" style="grid-template-columns:26px repeat(${width}, 1fr)">${cells}</div>`;
        };
        // An RV area with a turned spot prints as free rows, like the editor and the public chart:
        // upright 52x104 (one wide, two long), sideways 104x52, no gaps. Column labels are left out (columns no longer line up).
        // Areas with no turned spot keep the fixed grid above, unchanged.
        if (rvSpotsHaveRotation(units) || stacked) {
            let rowsHtml = '';
            const toBox = (unit) => {
                    const size = normalizeRvRotation(unit.rotation) === 90 ? 'side' : 'up';
                    let html = cellHtml(unit, { useLayer }).replace('class="cell', `class="cell ${size}`);
                    const deg = rvTiltDeg(unit);
                    // Turn the text back the other way so it reads upright inside the tilted box.
                    if (deg) html = html.replace(/^(<div class="cell[^>]*>)([\s\S]*)<\/div>$/, (m, open, inner) => `${open}<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;max-width:100%;transform:rotate(${-deg}deg)">${inner}</div></div>`);
                    // A 45 / -45 spot is drawn tilted and a little smaller, in side room of its own.
                    return deg ? `<div style="flex:none;margin:0 ${RV_TILT_MARGIN_PX}px;transform:rotate(${deg}deg) scale(${RV_TILT_SCALE})">${html}</div>` : html;
            };
            const rows = stacked ? cellRows : Array.from({ length: rowCount }, (_, ri) => units.slice(ri * cols, ri * cols + cols).map(u => [u]));
            for (let ri = 0; ri < rowCount; ri++) {
                const boxes = rows[ri].map(group => {
                    if (group.length === 1) return toBox(group[0]);
                    const below = [group[0], ...group.slice(1).filter(x => x.stackDir !== 'beside')];
                    const beside = group.slice(1).filter(x => x.stackDir === 'beside');
                    return `<div style="display:flex;align-items:flex-start;flex:none"><div style="display:flex;flex-direction:column">${below.map(toBox).join('')}</div>${beside.map(toBox).join('')}</div>`;
                }).join('');
                rowsHtml += `<div class="frow"><div class="hcell rlabel">${esc(labelValue(rowLabels, defRows, ri))}</div>${boxes}</div>`;
                if (ri < rowCount - 1 && roadsAfter.includes(ri)) rowsHtml += `<div class="road froad">Roadway</div>`;
            }
            return `<section class="barn">
            ${hideName ? '' : `<h2>${esc(name)} <span class="meta">${assigned}/${total} assigned</span></h2>`}
            <div class="freerows">${rowsHtml}</div>
        </section>`;
        }
        const strips = [];
        for (let c0 = 0; c0 < cols; c0 += MAX_PRINT_COLS) strips.push(stripGrid(c0, Math.min(cols, c0 + MAX_PRINT_COLS)));
        return `<section class="barn">
            ${hideName ? '' : `<h2>${esc(name)} <span class="meta">${assigned}/${total} assigned</span></h2>`}
            ${strips.join('')}
        </section>`;
    };

    // A single-barn chart (the common case) shows the barn name big at the top-right
    // of the page instead of above the grid — Robert: "move West Pavilion up to the
    // top right". Multi-barn charts keep the name above each grid so they stay labelled.
    const barnList = barns || [];
    const singleBarn = barnList.length === 1;
    const barnBlocks = barnList
        .map(barn => containerBlock(barn.name, gridCols(barn), barn.stalls || [], barn.rowLabels || [], barn.colLabels || [], true, singleBarn))
        .join('');

    let venueLabel = '';
    if (singleBarn && barnList[0]) {
        const st = (barnList[0].stalls || []).filter(u => (u.type || 'stall') === 'stall');
        const t = st.length;
        const a = st.filter(u => u.bookingId).length;
        venueLabel = `<div class="venue"><span class="venue-name">${esc(barnList[0].name)}</span><span class="venue-meta">${a}/${t} assigned</span></div>`;
    }

    const rvMat = ensureAllRvSpots(rvAreas);
    const rvBlocks = rvMat
        .filter(a => (a.spots || []).length > 0)
        .map(a => containerBlock(`${a.name} (RV / camping)`, rvCols(a), a.spots, a.rowLabels || [], a.colLabels || [], false, false, a.layoutRoadsAfter || []))
        .join('');

    // A simple legend of who owns a stall or an RV spot (name → color).
    const ownsStall = (b) => (barns || []).some(barn => (barn.stalls || []).some(s => s.bookingId === b.id));
    const ownsRv = (b) => rvMat.some(a => (a.spots || []).some(s => s.bookingId === b.id));
    const legendItems = active
        .filter(b => ownsStall(b) || ownsRv(b))
        .map(b => `<span class="lg"><i style="background:${colorByBooking[b.id]}"></i>${esc(b.exhibitorName || '—')}</span>`)
        .join('');

    const subtitle = [facility, dateRange].filter(Boolean).map(esc).join(' · ');
    const note = layerLegend(layerIds);

    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(showName)} — Stalling Chart (${esc(layerLabel)})</title>
    <style>
        *{box-sizing:border-box}
        body{font-family:system-ui,Arial,sans-serif;color:#111;padding:24px;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .head{display:flex;justify-content:space-between;align-items:flex-start;gap:24px}
        .venue{text-align:right;flex-shrink:0}
        .venue-name{display:block;font-size:28px;font-weight:800;line-height:1.1;color:#0f172a}
        .venue-meta{display:block;font-size:13px;color:#777;margin-top:3px}
        h1{font-size:30px;margin:0 0 3px}
        .sub{color:#555;font-size:15px;margin:0 0 5px}
        .layer{display:inline-block;font-size:14px;font-weight:700;color:#0f172a;background:#e2e8f0;border-radius:999px;padding:3px 12px;margin:5px 0}
        .note{color:#64748b;font-size:13px;margin:3px 0 0;max-width:80ch}
        .legend{display:flex;flex-wrap:wrap;gap:16px;margin:14px 0 22px;font-size:15px}
        .lg{display:inline-flex;align-items:center;gap:7px}
        .lg i{width:16px;height:16px;border-radius:3px;display:inline-block}
        .barn{margin:0 0 26px;break-inside:avoid}
        .barn h2{font-size:26px;font-weight:800;text-align:right;margin:0 0 10px;border-bottom:2px solid #ddd;padding-bottom:6px}
        .barn h2 .meta{font-weight:normal;color:#777;font-size:14px;margin-left:8px}
        .grid{display:grid;gap:6px;max-width:100%}
        .hcell{display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:700;color:#475569;font-family:ui-monospace,monospace}
        .hcell.corner{background:transparent}
        .hcell.rlabel{min-height:58px}
        .hcell.rlabel.thin{min-height:0}
        .road{height:16px;align-self:center;background:#fde68a;border:1px solid #fbbf24;border-radius:3px;text-align:center;font-size:9px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#92400e;line-height:14px}
        .aisle{height:16px;align-self:center;background:#e2e8f0;border:1px dashed #cbd5e1;border-radius:3px}
        .cell{position:relative;min-height:58px;border:1px solid #cbd5e1;border-radius:5px;padding:4px;display:flex;flex-direction:column;align-items:center;justify-content:center;overflow:hidden}
        .cell .num{font-size:13px;font-family:ui-monospace,monospace;color:#475569;font-weight:700}
        .cell .num2{font-size:11px;font-family:ui-monospace,monospace;color:#64748b;font-weight:700;margin-top:2px}
        .cell .num3{font-size:10px;font-family:ui-monospace,monospace;color:#64748b;font-weight:600;margin-top:1px}
        .grid + .grid{margin-top:16px;page-break-inside:avoid}
        .freerows{display:flex;flex-direction:column;gap:0;page-break-inside:avoid}
        .frow{display:flex;align-items:flex-start;gap:0}
        .frow .rlabel{width:26px;flex:none;align-self:center}
        .cell.up{width:52px;height:104px;min-height:0;flex:none}
        .cell.side{width:104px;height:52px;min-height:0;flex:none}
        .freerows .froad{margin-left:32px;align-self:stretch}
        .cell.room.road{background:#fde68a;border-color:#f59e0b;color:#92400e;font-weight:700;font-size:11px;text-transform:uppercase}
        .cell.taken{padding-bottom:6px}
        .cell.taken .name{font-size:14px;font-weight:700;text-align:center;line-height:1.15;word-break:break-word;color:#fff}
        .cell.taken .num2{color:rgba(255,255,255,0.85)}
        .cell.taken .num3{color:rgba(255,255,255,0.9)}
        .cell.taken.pale .name{color:#0f172a}
        .cell.taken.pale .num2{color:#475569}
        .cell.taken.pale .num3{color:#475569}
        .cell.free{background:#f8fafc}
        .cell.room.painted{overflow:visible;border-radius:0;font-family:inherit;text-transform:none}
        .cell.room.painted .plabel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);white-space:nowrap;font-size:12px;font-weight:700}
        .cell.room{background:#f1f5f9;color:#94a3b8;font-size:11px;justify-content:center;font-family:ui-monospace,monospace;text-transform:uppercase}
        .footer{text-align:center;margin-top:26px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:13px;font-weight:600;color:#64748b}
        @media print{ body{padding:0} .barn{margin-bottom:16px} }
        /* One barn per page: start every barn after the first on a fresh page. */
        @media print{ body.perbarn .barn + .barn{ break-before:page; page-break-before:always; } }
    </style></head><body class="${perBarnPages ? 'perbarn' : ''}">
        <div class="head">
            <div class="head-left">
                <h1>${esc(showName)} — Stalling Chart</h1>
                ${subtitle ? `<p class="sub">${subtitle}</p>` : ''}
                <div class="layer">Showing: ${esc(layerLabel)}</div>
                ${note ? `<p class="note">${esc(note)}</p>` : ''}
            </div>
            ${venueLabel}
        </div>
        ${legendItems ? `<div class="legend">${legendItems}</div>` : ''}
        ${barnBlocks}
        ${rvBlocks}
        ${!barnBlocks && !rvBlocks ? '<p>Nothing to show yet.</p>' : ''}
        <div class="footer">Stalling Managed Through EquiPatterns.com</div>
        ${autoPrint ? '<script>window.onload=function(){window.focus();window.print();}<\/script>' : ''}
    </body></html>`;

    return html;
}

// Open a clean print window (browser print / Save-as-PDF).
export function printStallingChart(opts) {
    const html = buildStallingChartHtml(opts, true);
    const w = window.open('', '_blank');
    if (!w) return false;
    w.document.write(html);
    w.document.close();
    return true;
}

// Build the chart PDF (does NOT save). Renders the clean chart HTML off-screen (in an
// isolated iframe so its styles don't touch the app), snapshots it with html2canvas,
// and lays it out. With perBarnPages + ≥2 blocks, each barn/RV block gets its own page,
// enlarged to fill the sheet; otherwise the whole chart is fit onto one page. Returns
// { pdf, safeName } or null on failure. Both Download and Print reuse this so the
// printed sheets are IDENTICAL to the downloaded PDF (the browser's HTML print can't
// scale a tall barn to fit a page, which is why we print the PDF instead).
async function renderChartPdf(opts) {
    // html2canvas (~200 KB) and jsPDF (~350 KB) are only needed once someone
    // prints or downloads a chart, so they load here instead of with the
    // Housing page. printStallingChart() above needs neither.
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
    ]);

    const html = buildStallingChartHtml(opts, false);

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.left = '-10000px';
    iframe.style.top = '0';
    iframe.style.width = '1100px';   // fixed render width → predictable, readable layout
    iframe.style.height = '100px';
    iframe.style.border = '0';
    iframe.style.background = '#ffffff';
    document.body.appendChild(iframe);

    try {
        const doc = iframe.contentDocument || iframe.contentWindow.document;
        doc.open();
        doc.write(html);
        doc.close();

        // Let the browser lay out (and load web fonts) before snapshotting.
        await new Promise((r) => setTimeout(r, 350));

        const body = doc.body;
        const fullW = Math.max(body.scrollWidth, 1100);
        const fullH = body.scrollHeight;
        iframe.style.height = fullH + 'px';
        const safeName = (opts.showName || 'Show').replace(/[^\w\- ]+/g, '').trim() || 'Show';

        // One barn per page: snapshot each barn/RV block on its own landscape page,
        // enlarged to fill the sheet for readability (Robert: "each barn on a single
        // page"). Only kicks in when there are ≥2 blocks — a single barn already fits
        // one page the normal way (and keeps the title/legend header with it).
        const blocks = Array.from(doc.querySelectorAll('.barn'));
        if (opts.perBarnPages && blocks.length > 1) {
            const pdf = new jsPDF('l', 'pt', 'letter');
            const pageW = pdf.internal.pageSize.getWidth();
            const pageH = pdf.internal.pageSize.getHeight();
            const margin = 24;
            const titleH = 22;
            const availW = pageW - margin * 2;
            const availH = pageH - margin * 2 - titleH;
            for (let i = 0; i < blocks.length; i++) {
                const el = blocks[i];
                const w = Math.max(el.scrollWidth, 1);
                const h = Math.max(el.scrollHeight, 1);
                const c = await html2canvas(el, {
                    scale: 2, backgroundColor: '#ffffff',
                    width: w, height: h, windowWidth: w, windowHeight: h,
                });
                if (i > 0) pdf.addPage('letter', 'l');
                // Small page title so each sheet is self-identifying.
                pdf.setFontSize(13);
                pdf.setTextColor(15, 23, 42);
                pdf.text(`${opts.showName || 'Show'} — Stalling Chart`, margin, margin + 12);
                const scale = Math.min(availW / c.width, availH / c.height); // enlarge to fit
                const drawW = c.width * scale;
                const drawH = c.height * scale;
                const x = (pageW - drawW) / 2;
                const y = margin + titleH + Math.max(0, (availH - drawH) / 2);
                pdf.addImage(c.toDataURL('image/png'), 'PNG', x, y, drawW, drawH);
            }
            return { pdf, safeName };
        }

        const canvas = await html2canvas(body, {
            scale: 2,
            backgroundColor: '#ffffff',
            width: fullW,
            height: fullH,
            windowWidth: fullW,
            windowHeight: fullH,
        });

        const imgW = canvas.width;
        const imgH = canvas.height;
        // Orientation that best fits the chart's shape.
        const orientation = imgW >= imgH ? 'l' : 'p';
        const pdf = new jsPDF(orientation, 'pt', 'letter');
        const pageW = pdf.internal.pageSize.getWidth();
        const pageH = pdf.internal.pageSize.getHeight();
        const margin = 18;
        const availW = pageW - margin * 2;
        const availH = pageH - margin * 2;
        // Single-page fit: shrink (never enlarge) so the whole chart lands on one page.
        const scale = Math.min(availW / imgW, availH / imgH);
        const drawW = imgW * scale;
        const drawH = imgH * scale;
        const x = (pageW - drawW) / 2;
        // Center vertically too so a short chart doesn't float at the top with a
        // big white band below it (Robert: "center stall chart … for max visibility").
        const y = Math.max(margin, (pageH - drawH) / 2);

        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, y, drawW, drawH);
        return { pdf, safeName };
    } catch (e) {
        console.error('Failed to build stalling chart PDF:', e);
        return null;
    } finally {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }
}

// Download the chart as a PDF (one barn per page when perBarnPages is set).
export async function downloadStallingChartPdf(opts) {
    const r = await renderChartPdf(opts);
    if (!r) return false;
    r.pdf.save(`${r.safeName} - Stalling Chart.pdf`);
    return true;
}

// Print the chart via the SAME PDF engine, so each barn lands cleanly on its own page
// (unlike browser HTML print, which can't scale a tall barn to fit). Opens the PDF in a
// new tab with the print dialog queued.
export async function printStallingChartPdf(opts) {
    const r = await renderChartPdf(opts);
    if (!r) return false;
    r.pdf.autoPrint();
    const url = r.pdf.output('bloburl');
    const w = window.open(url, '_blank');
    if (!w) { // popup blocked — fall back to a direct download so nothing is lost
        r.pdf.save(`${r.safeName} - Stalling Chart.pdf`);
    }
    return true;
}
