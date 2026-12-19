import React, { useMemo, useState, useRef, useLayoutEffect, useCallback } from 'react';
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, useDraggable, useDroppable, pointerWithin } from '@dnd-kit/core';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuCheckboxItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { nightsInRange, formatNightDates, nightlyStallInfo } from '@/lib/stallNights';
import { GripVertical, Home, Car, Check, MousePointerClick, X, Printer, ZoomIn, ZoomOut, Maximize2, PanelLeftClose, PanelLeftOpen, Users, Layers, Download, Loader2, Move, Trash2, ChevronDown, ChevronRight, Globe, Search, Eye } from 'lucide-react';
import {
    getRequestedStallCount, getAssignedStallsForBooking,
    assignStallToBooking, unassignStall, applyPlanToBarns,
} from '@/lib/stallAssignment';
import {
    ensureAllRvSpots, getRequestedRvCount, getAssignedRvSpotsForBooking,
    assignRvSpotToBooking, unassignRvSpot, applyPlanToRvAreas, rvSpotsHaveRotation, rvRowMinusSpareGaps, normalizeRvRotation, rvTiltStyle, rvTiltDeg, RV_TILT_MARGIN_PX,
} from '@/lib/rvAssignment';
import { printStallingChartPdf, downloadStallingChartPdf } from '@/lib/stallingChartPrint';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { gridCols, computeGridLabels, labelValue, renumberStalls, cellAppearance, isWalkway } from '@/lib/barnGrid';
import { STALL_LAYERS, PUBLIC_LAYER_IDS, buildLayerIndex, layerCell, layerLegend, layerById } from '@/lib/stallLayers';

// ── Assignment Board (Stalls AND RV) ──
// One screen with the booking list on the left and the chart on the right.
// A toggle switches between the stall chart and the RV / camping chart; the
// drag / click mechanics are identical. Stalls write stall.bookingId; RV spots
// write spot.bookingId — both flow to the same shared project_data.
//
// Three things make the stall chart readable at real barn sizes:
//   · zoom (S/M/L) and a Fit button that scales the whole grid into the page
//   · aisle rows collapse into a thin walkway strip instead of a wall of "aisl"
//   · a layer switch that changes only the TEXT inside each box (name, bags, …)

// Ordered so the first 12 colours are all clearly distinct (no two greens / teals /
// reds) — spread across the wheel and varied in lightness. MUST stay identical to the
// PALETTE in lib/stallingChartPrint.js so a person reads the same colour on the board,
// the RV view and the printout.
const PALETTE = [
    '#2563eb', '#e11d48', '#16a34a', '#f59e0b', '#7c3aed',
    '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569',
    '#0d9488', '#a21caf', '#ca8a04', '#4f46e5', '#92400e',
];

// Marker stored on a booking to say "keep this one out of every group", as opposed
// to `stallGroup` being empty which means "fall back to the trainer name".
const NO_GROUP = '__none__';

const rvCols = (area) => Number(area.layoutPerRow) > 0 ? Number(area.layoutPerRow) : Math.min(Math.max(1, Number(area.spotCount) || 1), 10);

// Which group a booking belongs to: an explicit manual group wins, otherwise the
// trainer / ranch name it booked under. A booking with neither returns '' and falls
// into the "On their own" list (see `solo` below) instead of becoming a fake
// one-person group that looked identical to a real trainer group on screen.
// NO_GROUP is the explicit "keep this one on its own" override and stays blank.
const groupNameOf = (b) => {
    const manual = (b.stallGroup || '').trim();
    if (manual === NO_GROUP) return '';
    if (manual) return manual;
    return (b.trainerName || '').trim();
};

// The trainer / group name the PUBLIC chart shows for a booking — same rule as
// get_public_stalling_chart(): manual group, else trainer, else the exhibitor's own name.
const publicTrainerOf = (b) => {
    const manual = (b.stallGroup || '').trim();
    if (manual === NO_GROUP) return '';
    return manual || (b.trainerName || '').trim() || (b.exhibitorName || '').trim();
};

// Left-rail search + assigned/unassigned filter, shared by every list the rail renders
// (grouped rows, "on their own" rows, and the RV to-assign/fully-assigned rows).
const matchesRailFilter = (r, query, status) => {
    if (status === 'unassigned' && r.assigned >= r.requested) return false;
    if (status === 'assigned' && r.assigned < r.requested) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    const hay = `${r.booking.exhibitorName || ''} ${r.booking.trainerName || ''} ${r.booking.stallGroup || ''}`.toLowerCase();
    return hay.includes(q);
};

// Hex + alpha, so a stall with nothing to show under the current layer still hints
// at who owns it instead of going blank.
const withAlpha = (hex, aa) => `${hex}${aa}`;

// Box sizes. `px` must match the Tailwind width so the aisle strip and the fit
// calculation line up with the boxes exactly.
const SIZES = {
    sm: { cell: 'h-9 w-12', px: 48, main: 'text-[9px]', sub: 'text-[7px]', label: 'w-8 h-9', colLabel: 'w-12' },
    md: { cell: 'h-12 w-16', px: 64, main: 'text-[10px]', sub: 'text-[8px]', label: 'w-8 h-12', colLabel: 'w-16' },
    lg: { cell: 'h-16 w-20', px: 80, main: 'text-xs', sub: 'text-[9px]', label: 'w-8 h-16', colLabel: 'w-20' },
};
const SIZE_ORDER = ['sm', 'md', 'lg'];
// An RV area with a turned spot is drawn like the RV editor: upright = tall, sideways = wide
// (the same box turned). Areas with no turned spot keep SIZES.cell. w / h are the pixel sizes.
const SHAPES = {
    sm: { up: { cls: 'h-12 w-9', w: 36, h: 48 }, side: { cls: 'h-9 w-12', w: 48, h: 36 } },
    md: { up: { cls: 'h-16 w-12', w: 48, h: 64 }, side: { cls: 'h-12 w-16', w: 64, h: 48 } },
    lg: { up: { cls: 'h-20 w-16', w: 64, h: 80 }, side: { cls: 'h-16 w-20', w: 80, h: 64 } },
};

// A header cell you can type into. Holds a local buffer and commits on blur/Enter so
// we don't persist (and re-render the whole board) on every keystroke.
const LabelInput = ({ value, onCommit, className, title }) => {
    const [v, setV] = useState(value);
    React.useEffect(() => { setV(value); }, [value]);
    return (
        <input
            value={v}
            title={title}
            onChange={(e) => setV(e.target.value)}
            onBlur={() => { if (v !== value) onCommit(v); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            className={className}
        />
    );
};

// A draggable / clickable booking chip in the left rail.
const BookingChip = ({ booking, color, assigned, requested, selected, onSelect, groupOptions, onSetGroup, onMove, onRemove, moving, onHover, unitWord = 'stall' }) => {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `bk-${booking.id}`,
        data: { bookingId: booking.id },
    });
    const [groupPickerOpen, setGroupPickerOpen] = useState(false);
    const done = assigned >= requested;
    // Which nights this exhibitor booked (Robert: partial stays vs full stays). Flat items
    // are always the full stay; a nightly item with fewer picked nights than the show's
    // stay is "Partial". Old bookings have no saved dates, so they read as full stay.
    const stay = useMemo(() => {
        const type = unitWord === 'spot' ? 'rv' : 'stall';
        const fullNights = nightsInRange(booking.arrivalDate, booking.departureDate).length;
        const parts = [];
        let partial = false;
        for (const it of Array.isArray(booking.items) ? booking.items : []) {
            const qty = Number(it.qty) || 0;
            if (it.type !== type || qty <= 0) continue;
            if (it.feeType === 'flat') { parts.push(`${qty} flat`); continue; }
            const dates = Array.isArray(it.nightDates) ? it.nightDates : [];
            if (dates.length > 0) {
                const isPartial = fullNights > 0 && dates.length < fullNights;
                if (isPartial) partial = true;
                parts.push(`${qty} · ${formatNightDates(dates)}`);
            } else {
                parts.push(`${qty} nightly`);
            }
        }
        return { text: parts.join(' | '), partial, any: parts.length > 0 };
    }, [booking, unitWord]);
    const current = (booking.stallGroup || '').trim();
    const value = current === NO_GROUP ? NO_GROUP : (current || '__auto__');
    return (
        <div
            ref={setNodeRef}
            className={cn(
                'rounded-md border bg-background p-2 transition-all select-none',
                selected ? 'ring-2 ring-primary shadow-sm' : 'hover:bg-muted/50',
                isDragging && 'opacity-40'
            )}
            style={{ borderLeft: `4px solid ${color}` }}
            {...(onHover || {})}
        >
            <div className="flex items-center gap-2 cursor-pointer" onClick={() => onSelect(booking.id)}>
                <span {...attributes} {...listeners} className="cursor-grab touch-none text-muted-foreground" title="Drag onto a stall">
                    <GripVertical className="h-4 w-4" />
                </span>
                <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{booking.exhibitorName || '—'}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                        {booking.trainerName ? `${booking.trainerName} · ` : ''}
                        <span className="font-medium text-foreground/80 tabular-nums">{requested} {unitWord}{requested === 1 ? '' : 's'}</span>
                    </p>
                    {stay.any && (
                        <p className={cn('text-[10px] truncate', stay.partial ? 'text-amber-600 font-medium' : 'text-muted-foreground')}
                            title={stay.text}>
                            {stay.partial ? 'Partial · ' : 'Full stay · '}{stay.text}
                        </p>
                    )}
                </div>
                {/* Move / remove just THIS exhibitor's own stalls (not the whole group) —
                    only shown once they hold at least one, same rule as the group card. */}
                {assigned > 0 && onMove && (
                    <button type="button" title="Move this exhibitor's stalls" aria-label="Move this exhibitor's stalls"
                        className={cn('shrink-0 p-0.5', moving ? 'text-primary' : 'text-muted-foreground hover:text-primary')}
                        onClick={(e) => { e.stopPropagation(); onMove(); }}>
                        <Move className="h-3.5 w-3.5" />
                    </button>
                )}
                {assigned > 0 && onRemove && (
                    <button type="button" title="Remove this exhibitor's stalls" aria-label="Remove this exhibitor's stalls"
                        className="shrink-0 p-0.5 text-muted-foreground hover:text-red-600"
                        onClick={(e) => { e.stopPropagation(); onRemove(); }}>
                        <Trash2 className="h-3.5 w-3.5" />
                    </button>
                )}
                {/* Small inline toggle for the group picker below, instead of always showing
                    a full-width dropdown — keeps this row compact when you're not re-grouping. */}
                {onSetGroup && (
                    <button type="button" title="Change group" aria-label="Change group"
                        className="shrink-0 p-0.5 text-muted-foreground hover:text-primary"
                        onClick={(e) => { e.stopPropagation(); setGroupPickerOpen(o => !o); }}>
                        {groupPickerOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                    </button>
                )}
                <Badge variant="outline" className={cn('text-[10px] tabular-nums shrink-0 gap-0.5',
                    done ? 'border-emerald-500 text-emerald-600' : 'border-amber-500 text-amber-600')}
                    title={done ? `All ${requested} ${unitWord}${requested === 1 ? '' : 's'} assigned` : `${assigned} of ${requested} ${unitWord}s assigned`}>
                    {done ? <><Check className="h-3 w-3" />{requested}</> : `${assigned}/${requested}`}
                </Badge>
            </div>
            {/* Move this exhibitor into any group by hand — Robert's "take individuals
                and put them in the group". Auto = follow the trainer name they booked with. */}
            {onSetGroup && groupPickerOpen && (
                <Select value={value} onValueChange={(v) => { onSetGroup(booking.id, v); setGroupPickerOpen(false); }}>
                    <SelectTrigger className="h-6 text-[10px] mt-1.5 px-2" onClick={(e) => e.stopPropagation()}>
                        <SelectValue placeholder="Group" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="__auto__" className="text-xs">
                            Auto{booking.trainerName ? ` — ${booking.trainerName}` : ' — no trainer'}
                        </SelectItem>
                        {groupOptions.map(g => (
                            <SelectItem key={g} value={g} className="text-xs">{g}</SelectItem>
                        ))}
                        <SelectItem value={NO_GROUP} className="text-xs">On their own</SelectItem>
                    </SelectContent>
                </Select>
            )}
        </div>
    );
};

// Draw the group outline on only the sides where the neighbouring box belongs to a
// different group — the group's boundary. The outline uses the GROUP's own colour
// (so you can tell two touching groups apart) with a white inner line so it still
// reads on top of a dark booking fill.
const outlineShadow = (sides, color) => {
    if (!sides) return null;
    const p = [];
    if (sides.top) { p.push(`inset 0 3px 0 0 ${color}`); p.push('inset 0 4px 0 0 rgba(255,255,255,0.75)'); }
    if (sides.bottom) { p.push(`inset 0 -3px 0 0 ${color}`); p.push('inset 0 -4px 0 0 rgba(255,255,255,0.75)'); }
    if (sides.left) { p.push(`inset 3px 0 0 0 ${color}`); p.push('inset 4px 0 0 0 rgba(255,255,255,0.75)'); }
    if (sides.right) { p.push(`inset -3px 0 0 0 ${color}`); p.push('inset -4px 0 0 0 rgba(255,255,255,0.75)'); }
    return p.length ? p.join(', ') : null;
};

// The 1px cell border sits OUTSIDE that inset shadow, so on a boundary box it would
// ring the group's colour in the exhibitor's colour and the block reads as the wrong
// group. Recolour only the boundary sides; the inner sides keep the exhibitor colour.
const outlineBorders = (sides, color) => {
    if (!sides) return null;
    const s = {};
    if (sides.top) s.borderTopColor = color;
    if (sides.bottom) s.borderBottomColor = color;
    if (sides.left) s.borderLeftColor = color;
    if (sides.right) s.borderRightColor = color;
    return s;
};

// A single box (stall or RV spot) — both a drop target and a click target.
const UnitCell = ({
    unit, color, ownerName, isSelectedOwner, onClickUnit,
    groupOutline, groupColor, groupName, showGroupTag, size, cellText,
    spot, flashing, flashKey, partialNights, shape, unwind = 0,
}) => {
    const type = unit.type || 'stall';       // RV spots have no type → assignable
    const assignable = type === 'stall';
    const taken = assignable && !!unit.bookingId;
    const S = SIZES[size];
    // Box size: the normal one, or tall / wide in an RV area that has a turned spot.
    const cellCls = shape ? SHAPES[size][shape].cls : S.cell;

    const { setNodeRef, isOver } = useDroppable({
        id: `u-${unit.id}`,
        data: { unitId: unit.id },
        disabled: !assignable,
    });

    if (!assignable) {
        // Office / feed / wash / tack keep their name. Aisle and empty print nothing —
        // a quiet grey box, not the word "aisl" repeated across the row.
        // A spot cleared out of an RV row leaves an invisible gap that only keeps the row's width.
        if (unit.gap) return <div className={cn('shrink-0 -ml-px -mt-px', cellCls)} aria-hidden="true" />;
        const look = cellAppearance(unit);
        if (look) {
            // Colour-coded Empty box (or an old Office / Feed / Wash / Tack box): a solid
            // block of colour. The label may be wider than one box, so it spills over its
            // neighbours; boxes of the same colour have no line between them.
            return (
                <div
                    className={cn('relative shrink-0 border rounded-none -ml-px -mt-px select-none', cellCls, look.label && 'z-[1]')}
                    style={{ background: look.fill || undefined, borderColor: look.fill || undefined }}
                    title={look.label || undefined}
                >
                    {look.label && (
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center whitespace-nowrap text-[10px] font-semibold" style={{ color: look.ink || undefined }}>
                            {look.label}
                        </span>
                    )}
                </div>
            );
        }
        const quiet = type === 'aisle' || type === 'empty';
        return (
            <div className={cn(
                'shrink-0 flex items-center justify-center border rounded-none -ml-px -mt-px select-none font-mono text-muted-foreground/60',
                cellCls, S.sub,
                quiet ? 'bg-muted/30 border-dashed border-muted-foreground/20' : 'bg-muted/40'
            )}>
                {quiet ? '' : (type === 'blocked' ? unit.number : type.slice(0, 4))}
            </div>
        );
    }

    const shadow = groupOutline && groupColor ? outlineShadow(groupOutline, groupColor) : null;
    const tone = cellText?.tone || 'booked';
    // What colour the box gets painted. 'warm' = pre-bedded; 'muted' = the owner holds
    // this stall but has nothing to show on this layer, so fade their colour.
    const fill = !taken ? null
        : tone === 'warm' ? '#f59e0b'
            : tone === 'muted' ? withAlpha(color, '55')
                : color;
    const darkText = taken && tone === 'muted';

    return (
        <div
            ref={setNodeRef}
            onClick={() => onClickUnit(unit)}
            data-bid={taken ? unit.bookingId : undefined}
            title={taken
                ? `${unit.number} · ${ownerName}${groupName ? ` · ${groupName}` : ''}${partialNights ? ` · Nightly${partialNights.dates?.length ? ': ' + partialNights.text : ''}` : ''}`
                : `${unit.number} · available — click or drop to assign`}
            className={cn(
                'relative shrink-0 flex flex-col items-center justify-center border rounded-none -ml-px -mt-px font-mono font-semibold cursor-pointer select-none transition-all overflow-hidden',
                cellCls, S.main,
                isOver && 'ring-2 ring-primary z-10 scale-105',
                isSelectedOwner && 'ring-2 ring-primary z-10',
                shadow && 'z-10',
                spot === 'dim' && 'opacity-30',
                spot === 'on' && 'z-20 scale-110',
                !taken && 'bg-background hover:bg-primary/10'
            )}
            style={{
                ...(fill ? { backgroundColor: fill, color: darkText ? '#0f172a' : '#fff', borderColor: fill } : {}),
                ...(shadow ? { boxShadow: shadow } : {}),
                ...(shadow ? outlineBorders(groupOutline, groupColor) : {}),
                // Hover = steady white + dark double ring; flash = pulsing version of it.
                ...(spot === 'on' ? { boxShadow: '0 0 0 2px #fff, 0 0 0 4px #0f172a, 0 0 12px 3px rgba(255,255,255,.8)' } : {}),
                ...(flashing ? { animation: 'stallFlash 0.8s ease-in-out 4', position: 'relative', zIndex: 30 } : {}),
            }}
        >
            {/* The group's name, printed once at the top-left box of its block. */}
            {showGroupTag && groupName && (
                <span
                    className="absolute top-0 left-0 px-1 text-[7px] font-sans font-bold uppercase tracking-wide text-white rounded-br-sm max-w-full truncate"
                    style={{ background: groupColor }}
                >
                    {groupName}
                </span>
            )}
            {/* A tilted spot turns its text back the other way so it reads upright. */}
            <div className="flex flex-col items-center justify-center max-w-full" style={unwind ? { transform: `rotate(${-unwind}deg)` } : undefined}>
            <span className={cn('px-0.5 text-center leading-tight truncate max-w-full', showGroupTag && 'mt-1.5')}>
                {cellText?.lines?.length ? cellText.lines[0].text : (cellText?.num ?? unit.number)}
            </span>
            {/* Partial (nightly) stay: the nights, in amber, so it stands out from full stays. */}
            {taken && partialNights && size !== 'sm' && (
                <span className="absolute bottom-0 inset-x-0 bg-slate-900/90 text-amber-300 text-[8px] leading-[11px] py-px font-sans font-bold text-center truncate px-0.5">
                    {partialNights.text}
                </span>
            )}
            {/* RV power rating, set per spot in the RV editor. */}
            {unit.amps && size !== 'sm' && (
                <span className={cn(S.sub, 'opacity-80 leading-none')}>{unit.amps}A</span>
            )}
            {/* Hierarchy for the Trainer/Group layer: group name above (the main line),
                exhibitor here, stall number last — skipped in the smallest box size. */}
            {cellText?.lines?.[0]?.subExhibitor && size !== 'sm' && (
                <span className={cn(S.sub, 'opacity-90 leading-none truncate max-w-full')}>{cellText.lines[0].subExhibitor}</span>
            )}
            {/* Any further checked fields stack below (e.g. Trainer + Horses + Shavings together). */}
            {size !== 'sm' && cellText?.lines?.slice(1).map((l, i) => (
                <span key={i} className={cn(S.sub, 'opacity-90 leading-none truncate max-w-full')}>{l.text}</span>
            ))}
            {!!cellText?.lines?.length && !!cellText?.num && (
                <span className={cn(S.sub, 'opacity-70 leading-none')}>{cellText.num}</span>
            )}
            </div>
        </div>
    );
};

const DEFAULT_CHART_PUBLISH = { enabled: false, layers: ['number', 'name', 'trainer'], perBarnPages: true, showInventory: false };

const AssignBoard = ({
    bookings = [], barns = [], rvAreas = [], supplies = [], onApplyBarns, onApplyRvAreas, onSetBookingGroup, meta = {},
    chartPublish, onApplyChartPublish, publishStatus,
}) => {
    const { toast } = useToast();
    const [mode, setMode] = useState('stalls'); // 'stalls' | 'rv'
    const [selectedBookingId, setSelectedBookingId] = useState(null);
    const [selectedGroupId, setSelectedGroupId] = useState(null); // a whole group picked for autofill
    const [moveGroupId, setMoveGroupId] = useState(null); // a whole (already-assigned) group picked to relocate
    const [groupRemoval, setGroupRemoval] = useState(null); // pending whole-group removal awaiting confirmation
    const [moveBookingId, setMoveBookingId] = useState(null); // a single exhibitor's own stalls picked to relocate
    const [bookingRemoval, setBookingRemoval] = useState(null); // pending single-exhibitor removal awaiting confirmation
    const [activeBookingId, setActiveBookingId] = useState(null);
    const [size, setSize] = useState('md');
    const [fit, setFit] = useState(false);
    const [railOpen, setRailOpen] = useState(true);
    const [layers, setLayers] = useState(['number']); // checked fields shown inside each stall box (on-screen + print)
    const toggleLayer = (id) => setLayers(prev => {
        const next = prev.includes(id) ? prev.filter(l => l !== id) : [...prev, id];
        return next.length ? next : prev; // at least one field must stay checked
    });
    const [isDownloadingChart, setIsDownloadingChart] = useState(false);
    const [isPrintingChart, setIsPrintingChart] = useState(false);
    const [perBarnPages, setPerBarnPages] = useState(true); // print/download each barn on its own page
    const [publishDialogOpen, setPublishDialogOpen] = useState(false);
    const [removal, setRemoval] = useState(null); // pending stall/spot removal awaiting confirmation
    const [stealConfirm, setStealConfirm] = useState(null); // pending assign that would take a unit away from a DIFFERENT booking
    const [collapsedBarns, setCollapsedBarns] = useState(() => new Set()); // barn/RV-area ids hidden, so a show with many barns doesn't force scrolling past ones you're not touching
    const toggleBarnCollapsed = (id) => setCollapsedBarns(prev => {
        const next = new Set(prev);
        next.has(id) ? next.delete(id) : next.add(id);
        return next;
    });
    const [collapsedGroups, setCollapsedGroups] = useState(() => new Set()); // trainer/group ids folded shut, so a show with hundreds of stalls doesn't turn the left rail into a wall of rows
    const toggleGroupCollapsed = (id) => setCollapsedGroups(prev => {
        const next = new Set(prev);
        next.has(id) ? next.delete(id) : next.add(id);
        return next;
    });

    // Selecting a booking, selecting a group (to place), moving a whole group and moving
    // one exhibitor's own stalls are all mutually exclusive.
    // "Where are they on the map?" — a hover glow (temporary) and a click flash. Both work
    // off booking ids; the cells light up wherever those bookings hold stalls and every
    // other booked box dims a little so the highlighted ones jump out on a big map.
    const boardRef = useRef(null);
    const [hoverIds, setHoverIds] = useState(null);   // Set of booking ids under the mouse in the left rail
    const [flash, setFlash] = useState(null);          // { ids:Set, key:number } — pulses for a few seconds
    const flashTimer = useRef(null);
    const flashBookings = (ids, scroll = false) => {
        const set = new Set(ids);
        if (set.size === 0) return;
        setFlash({ ids: set, key: Date.now() });
        clearTimeout(flashTimer.current);
        flashTimer.current = setTimeout(() => setFlash(null), 3200);
        if (scroll) {
            // Open any collapsed barn that holds them, then bring the first stall into view.
            setCollapsedBarns(prev => {
                const hit = cfgRef.current.containers.filter(c => (c.units || []).some(u => set.has(u.bookingId))).map(c => c.id);
                if (!hit.some(id => prev.has(id))) return prev;
                const next = new Set(prev);
                hit.forEach(id => next.delete(id));
                return next;
            });
            setTimeout(() => {
                const els = [...(boardRef.current?.querySelectorAll('[data-bid]') || [])].filter(el => set.has(el.dataset.bid));
                els[0]?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
            }, 120);
        }
    };
    React.useEffect(() => () => clearTimeout(flashTimer.current), []);
    const hoverRows = (rows) => ({
        onMouseEnter: () => setHoverIds(new Set(rows.map(r => r.booking.id))),
        onMouseLeave: () => setHoverIds(null),
        // Re-light the group when the mouse drifts back from one of its exhibitor rows.
        onMouseMove: () => setHoverIds(prev => prev || new Set(rows.map(r => r.booking.id))),
    });

    const pickBooking = (id) => {
        setSelectedGroupId(null); setMoveGroupId(null); setMoveBookingId(null); setSelectedBookingId(id);
        flashBookings([id], true);
    };
    const pickGroup = (id) => {
        setSelectedBookingId(null); setMoveGroupId(null); setMoveBookingId(null); setSelectedGroupId(prev => prev === id ? null : id);
        const g = groupById[id];
        if (g) flashBookings(g.rows.filter(r => r.assigned > 0).map(r => r.booking.id), true);
    };
    const pickMoveGroup = (id) => {
        setSelectedBookingId(null); setSelectedGroupId(null); setMoveBookingId(null); setMoveGroupId(prev => prev === id ? null : id);
        const g = groupById[id];
        if (g) flashBookings(g.rows.map(r => r.booking.id), true);
    };
    const pickMoveBooking = (id) => {
        setSelectedBookingId(null); setSelectedGroupId(null); setMoveGroupId(null); setMoveBookingId(prev => prev === id ? null : id);
        flashBookings([id], true);
    };

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    );

    // RV areas materialized into individual spots (kept stable across reloads).
    const rvWithSpots = useMemo(() => ensureAllRvSpots(rvAreas), [rvAreas]);
    const partialByStall = useMemo(() => nightlyStallInfo(bookings, barns), [bookings, barns]);

    // One stable color per booking (same order as the print chart), so a person
    // reads the same color across the Stalls view, RV view and printout.
    const colorByBooking = useMemo(() => {
        const map = {};
        (bookings || []).filter(b => b && b.status !== 'cancelled')
            .forEach((b, i) => { map[b.id] = PALETTE[i % PALETTE.length]; });
        return map;
    }, [bookings]);

    const bookingById = useMemo(
        () => Object.fromEntries((bookings || []).map(b => [b.id, b])),
        [bookings]
    );

    // Everything a layer needs to write inside a box (names, bags, pre-bedding).
    const layerIndex = useMemo(
        () => buildLayerIndex({ bookings, barns, supplies }),
        [bookings, barns, supplies]
    );

    // Mode config — everything that differs between stalls and RV lives here.
    const cfg = useMemo(() => {
        if (mode === 'rv') {
            return {
                label: 'RV / camping', unitWord: 'spot', Icon: Car,
                containers: rvWithSpots.map(a => ({
                    id: a.id, name: a.name, cols: rvCols(a), units: a.spots || [], roadsAfter: a.layoutRoadsAfter || [],
                })),
                requested: getRequestedRvCount,
                assignedFor: (b) => getAssignedRvSpotsForBooking(b, rvWithSpots),
                assign: (unitId, bookingId) => onApplyRvAreas?.(assignRvSpotToBooking(rvWithSpots, unitId, bookingId)),
                unassign: (unitId) => onApplyRvAreas?.(unassignRvSpot(rvWithSpots, unitId)),
                emptyHint: 'No RV bookings yet. They appear here once exhibitors book RV / camping spots.',
                noContainers: 'No RV areas yet. Add an RV area in the Inventory or Fees tab first.',
            };
        }
        return {
            label: 'Stalls', unitWord: 'stall', Icon: Home,
            containers: (barns || []).map(b => ({
                id: b.id, name: b.name, cols: gridCols(b), units: b.stalls || [],
                rowLabels: b.rowLabels || [], colLabels: b.colLabels || [],
            })),
            requested: getRequestedStallCount,
            assignedFor: (b) => getAssignedStallsForBooking(b, barns),
            assign: (unitId, bookingId) => onApplyBarns?.(assignStallToBooking(barns, unitId, bookingId)),
            unassign: (unitId) => onApplyBarns?.(unassignStall(barns, unitId)),
            emptyHint: 'No stall bookings yet. They appear here once exhibitors book stalls.',
            noContainers: 'No barns yet. Add a barn in the Inventory tab first.',
        };
    }, [mode, barns, rvWithSpots, onApplyBarns, onApplyRvAreas]);
    const cfgRef = useRef(cfg);
    cfgRef.current = cfg;

    // Bookings needing THIS mode's units, and their assigned counts. At-show supply
    // re-orders hold no stalls, so they never appear on the board.
    const needRows = useMemo(() => (bookings || [])
        .filter(b => b && b.status !== 'cancelled' && b.orderType !== 'live-supply' && cfg.requested(b) > 0)
        .map(b => ({ booking: b, requested: cfg.requested(b), assigned: cfg.assignedFor(b).length })),
        [bookings, cfg]);

    const toAssign = needRows.filter(r => r.assigned < r.requested);
    const doneRows = needRows.filter(r => r.assigned >= r.requested);

    // Group the stall bookings. A manual `stallGroup` wins; otherwise the trainer /
    // ranch name they booked under. Bookings with neither stand on their own.
    const { groups, individuals } = useMemo(() => {
        if (mode !== 'stalls') return { groups: [], individuals: needRows };
        const map = new Map();
        const solo = [];
        needRows.forEach(r => {
            const name = groupNameOf(r.booking);
            const key = name.toLowerCase();
            if (!key) { solo.push(r); return; }
            if (!map.has(key)) map.set(key, { id: key, name, rows: [] });
            map.get(key).rows.push(r);
        });
        const groups = [...map.values()].map(g => ({
            ...g,
            totalRequested: g.rows.reduce((s, r) => s + r.requested, 0),
            totalAssigned: g.rows.reduce((s, r) => s + r.assigned, 0),
        }));
        return { groups, individuals: solo };
    }, [needRows, mode]);

    // Every REAL group name an exhibitor can be moved into — manual groups already in
    // use, plus every trainer name on the books (even one with no block yet). Deliberately
    // excludes the exhibitor-name fallback `groups` picks up for solo bookings, or every
    // solo exhibitor's own name would clutter this list as a fake "group".
    const groupOptions = useMemo(() => {
        const names = new Set();
        needRows.forEach(r => {
            const manual = (r.booking.stallGroup || '').trim();
            if (manual && manual !== NO_GROUP) names.add(manual);
            const t = (r.booking.trainerName || '').trim();
            if (t) names.add(t);
        });
        return [...names].sort((a, b) => a.localeCompare(b));
    }, [needRows]);

    // One stable colour per group, used for the left-rail dot, the chart outline and
    // the group name tag.
    const colorByGroup = useMemo(() => {
        const m = {};
        groups.forEach((g, i) => { m[g.id] = PALETTE[i % PALETTE.length]; });
        return m;
    }, [groups]);

    const groupIdByBooking = useMemo(() => {
        const m = {};
        groups.forEach(g => g.rows.forEach(r => { m[r.booking.id] = g.id; }));
        return m;
    }, [groups]);

    const groupById = useMemo(() => Object.fromEntries(groups.map(g => [g.id, g])), [groups]);
    const selectedGroup = groups.find(g => g.id === selectedGroupId) || null;

    // Left-rail search box + assigned/unassigned dropdown. Filters which rows show —
    // never changes the real grouping, so "Assign group" / "Move" / "Delete" still act
    // on the whole group even while a search narrows what's visible.
    const [railQuery, setRailQuery] = useState('');
    const [railStatus, setRailStatus] = useState('all'); // 'all' | 'unassigned' | 'assigned'
    const visibleGroups = useMemo(() => groups
        .map(g => ({ ...g, visibleRows: g.rows.filter(r => matchesRailFilter(r, railQuery, railStatus)) }))
        .filter(g => g.visibleRows.length > 0),
        [groups, railQuery, railStatus]);
    const visibleIndividuals = useMemo(() => individuals.filter(r => matchesRailFilter(r, railQuery, railStatus)), [individuals, railQuery, railStatus]);
    const visibleToAssign = useMemo(() => toAssign.filter(r => matchesRailFilter(r, railQuery, railStatus)), [toAssign, railQuery, railStatus]);
    const visibleDoneRows = useMemo(() => doneRows.filter(r => matchesRailFilter(r, railQuery, railStatus)), [doneRows, railQuery, railStatus]);
    const railHasResults = mode === 'stalls'
        ? (visibleGroups.length > 0 || visibleIndividuals.length > 0)
        : (visibleToAssign.length > 0 || visibleDoneRows.length > 0);
    const railFiltering = railQuery.trim() !== '' || railStatus !== 'all';

    const handleSetGroup = (bookingId, value) => {
        if (!onSetBookingGroup) return;
        // '__auto__' clears the manual override and falls back to the trainer name.
        onSetBookingGroup(bookingId, value === '__auto__' ? '' : value);
    };

    // Autofill a whole group starting at a stall: walk forward through the barn's boxes
    // from that point, dropping each still-needed member into the next free stall. One
    // batched save so the whole block lands at once.
    const fillGroupFrom = (group, barn, startIdx) => {
        const units = barn.stalls || [];
        const queue = [];
        // Biggest bookings first so the block stays tidy.
        [...group.rows].sort((a, b) => b.requested - a.requested).forEach(r => {
            const remaining = r.requested - r.assigned;
            for (let i = 0; i < remaining; i++) queue.push(r.booking.id);
        });
        if (queue.length === 0) { toast({ title: 'Group already fully assigned' }); return; }
        const plan = [];
        for (let i = startIdx; i < units.length && queue.length; i++) {
            const s = units[i];
            if ((s.type || 'stall') === 'stall' && !s.bookingId) {
                plan.push({ stallId: s.id, bookingId: queue.shift() });
            }
        }
        if (plan.length === 0) { toast({ title: 'No free stalls here', description: 'Pick an empty stall to start the group.' }); return; }
        onApplyBarns?.(applyPlanToBarns(barns, plan));
        flashBookings(plan.map(p => p.bookingId), true);
        setSelectedGroupId(null);
        if (queue.length > 0) {
            toast({ title: `Placed ${plan.length} of "${group.name}"`, description: `${queue.length} still need stalls — ran out of free boxes from here.`, variant: 'destructive' });
        } else {
            toast({ title: `Group "${group.name}" placed`, description: `${plan.length} stalls filled.` });
        }
    };

    // "Put the whole group into a row" — start at the first free stall of that row and
    // fill forward, spilling into the rows below if the group is bigger than one row.
    const fillGroupIntoRow = (group, containerId, rowIndex) => {
        const barn = (barns || []).find(b => b.id === containerId);
        if (!barn) return;
        const c = gridCols(barn);
        const units = barn.stalls || [];
        let startIdx = -1;
        for (let ci = 0; ci < c; ci++) {
            const idx = rowIndex * c + ci;
            const s = units[idx];
            if (s && (s.type || 'stall') === 'stall' && !s.bookingId) { startIdx = idx; break; }
        }
        if (startIdx === -1) { toast({ title: 'That row is full', description: 'Pick a row with at least one free stall.', variant: 'destructive' }); return; }
        fillGroupFrom(group, barn, startIdx);
    };

    // Clear every stall/spot a set of bookings currently holds. Shared by whole-group
    // removal (stalls only) and single-exhibitor removal (stalls or RV).
    const clearBookingIds = (bookingIds) => mode === 'rv'
        ? rvWithSpots.map(a => ({
            ...a,
            spots: (a.spots || []).map(s => bookingIds.has(s.bookingId) ? { ...s, bookingId: null } : s),
        }))
        : (barns || []).map(b => ({
            ...b,
            stalls: (b.stalls || []).map(s => bookingIds.has(s.bookingId) ? { ...s, bookingId: null } : s),
        }));

    // Write a cleared barns/rvAreas array back to the right side of the shared
    // project_data, whichever mode is active.
    const applyContainers = (next) => mode === 'rv' ? onApplyRvAreas?.(next) : onApplyBarns?.(next);

    // Relocate one or more bookings that are already (partly or fully) on the chart:
    // free every stall they currently hold, then re-place their FULL requested counts
    // starting at the clicked stall. All-or-nothing — a move only searches FORWARD from
    // the clicked stall (same rule as placing a new group), so it never sees the room it
    // just freed up behind that point. If forward space runs short, committing anyway
    // would silently strand exhibitors with no stall at all, so nothing is changed and
    // everyone stays exactly where they were. Shared by "move a whole group" (rows =
    // every exhibitor in it) and "move one exhibitor's own stalls" (rows = just them).
    const moveRowsTo = (rows, label, container, startIdx) => {
        const bookingIds = new Set(rows.map(r => r.booking.id));
        const cleared = clearBookingIds(bookingIds);
        // Each queue entry is one unit to place. RV bookings that ordered a specific camping
        // type carry its id, so they only land on spots painted with that type.
        const queue = [];
        const typeIds = new Set((rvWithSpots || []).flatMap(a => (a.campingTypes || []).map(t => t.id)));
        [...rows].sort((a, b) => b.requested - a.requested).forEach(r => {
            let typed = 0;
            if (mode === 'rv') {
                for (const it of r.booking.items || []) {
                    if (it.type !== 'rv' || !typeIds.has(it.refId)) continue;
                    for (let i = 0; i < (Number(it.qty) || 0); i++) { queue.push({ bookingId: r.booking.id, typeId: it.refId }); typed++; }
                }
            }
            for (let i = typed; i < r.requested; i++) queue.push({ bookingId: r.booking.id, typeId: null });
        });
        const total = queue.length;
        const unitsField = mode === 'rv' ? 'spots' : 'stalls';
        const targetContainer = cleared.find(c => c.id === container.id);
        const units = targetContainer?.[unitsField] || [];
        const plan = [];
        for (let i = startIdx; i < units.length && queue.length; i++) {
            const u = units[i];
            if ((u.type || 'stall') !== 'stall' || u.bookingId) continue;
            const at = queue.findIndex(q => !q.typeId || q.typeId === u.campingTypeId);
            if (at === -1) continue; // free, but not the camping type anyone here ordered
            plan.push({ id: u.id, bookingId: queue.splice(at, 1)[0].bookingId });
        }
        if (queue.length > 0) {
            toast({
                title: 'Not enough room from there',
                description: `"${label}" needs ${total} ${cfg.unitWord}${total === 1 ? '' : 's'}; only ${plan.length} are free forward from that spot. Nothing was moved — pick a ${cfg.unitWord} further along, or with more empty ${cfg.unitWord}s ahead of it.`,
                variant: 'destructive',
            });
            return false;
        }
        if (mode === 'rv') {
            onApplyRvAreas?.(applyPlanToRvAreas(cleared, plan.map(p => ({ spotId: p.id, bookingId: p.bookingId }))));
        } else {
            onApplyBarns?.(applyPlanToBarns(cleared, plan.map(p => ({ stallId: p.id, bookingId: p.bookingId }))));
        }
        flashBookings([...bookingIds], true);
        toast({ title: `"${label}" moved`, description: `${plan.length} ${cfg.unitWord}${plan.length === 1 ? '' : 's'} relocated.` });
        return true;
    };

    const moveGroupTo = (group, barn, startIdx) => {
        if (moveRowsTo(group.rows, group.name, barn, startIdx)) setMoveGroupId(null);
    };

    const moveBookingTo = (row, barn, startIdx) => {
        if (moveRowsTo([row], row.booking.exhibitorName || 'This exhibitor', barn, startIdx)) setMoveBookingId(null);
    };

    const requestRemoveGroup = (group) => {
        setGroupRemoval({ groupId: group.id, name: group.name, count: group.totalAssigned, exhibitorCount: group.rows.length });
    };

    const confirmRemoveGroup = () => {
        if (!groupRemoval) return;
        const group = groupById[groupRemoval.groupId];
        if (group) {
            const bookingIds = new Set(group.rows.map(r => r.booking.id));
            applyContainers(clearBookingIds(bookingIds));
        }
        setGroupRemoval(null);
    };

    const requestRemoveBooking = (row) => {
        setBookingRemoval({ bookingId: row.booking.id, name: row.booking.exhibitorName || 'This exhibitor', count: row.assigned });
    };

    const confirmRemoveBooking = () => {
        if (!bookingRemoval) return;
        applyContainers(clearBookingIds(new Set([bookingRemoval.bookingId])));
        setBookingRemoval(null);
    };

    // Which booking currently owns a unit (null if free).
    const unitOwner = (unitId) => {
        for (const c of cfg.containers) {
            const u = (c.units || []).find(x => x.id === unitId);
            if (u) return u.bookingId || null;
        }
        return null;
    };

    // The unit object itself (for its number, when a confirmation needs to name it).
    const findUnit = (unitId) => {
        for (const c of cfg.containers) {
            const u = (c.units || []).find(x => x.id === unitId);
            if (u) return u;
        }
        return null;
    };

    // A booking that ordered stalls in more than one barn (e.g. 1 in Barn A +
    // 1 in Barn B) can still be assigned however the organizer likes — nothing
    // blocks putting both in Barn A. But pricing now follows wherever a stall
    // REALLY ends up (see buildStallRows in src/lib/bookingPricing.js), so
    // this is just a heads-up the moment that barn's own ordered qty would be
    // exceeded, not a block.
    const stallOrderMismatchHint = (unitId, bookingId) => {
        const barn = (barns || []).find(b => (b.stalls || []).some(s => s.id === unitId));
        const b = bookingById[bookingId];
        if (!barn || !b) return null;
        const stallItems = (b.items || []).filter(it => it.type === 'stall');
        if (stallItems.length <= 1) return null; // nothing to compare a single-barn order against
        const orderedHere = stallItems
            .filter(it => it.refId === barn.id)
            .reduce((s, it) => s + (Number(it.qty) || 0), 0);
        const alreadyHere = getAssignedStallsForBooking(b, barns).filter(s => s.barnId === barn.id).length;
        if (alreadyHere < orderedHere) return null;
        const summary = stallItems.map(it => `${Number(it.qty) || 0}× ${it.name || it.refId}`).join(', ');
        return `${b.exhibitorName || 'This booking'} ordered: ${summary}. Placing another here bills at ${barn.name}'s rate.`;
    };

    // RV twin of the barn hint: a booking that ordered a specific camping type should
    // sit on spots painted with that type. A heads-up, not a block.
    const rvTypeMismatchHint = (unitId, bookingId) => {
        const b = bookingById[bookingId];
        const areas = rvWithSpots || [];
        const area = areas.find(a => (a.spots || []).some(s => s.id === unitId));
        const spot = area?.spots.find(s => s.id === unitId);
        if (!b || !spot) return null;
        const typeIds = new Set(areas.flatMap(a => (a.campingTypes || []).map(t => t.id)));
        const typeItems = (b.items || []).filter(it => it.type === 'rv' && typeIds.has(it.refId));
        if (typeItems.length === 0) return null; // ordered by area, nothing to compare
        const orderedHere = typeItems.filter(it => it.refId === spot.campingTypeId)
            .reduce((n, it) => n + (Number(it.qty) || 0), 0);
        const alreadyHere = getAssignedRvSpotsForBooking(b, areas).filter(s => s.campingTypeId === spot.campingTypeId).length;
        if (spot.campingTypeId && alreadyHere < orderedHere) return null;
        const summary = typeItems.map(it => `${Number(it.qty) || 0}× ${it.name || it.refId}`).join(', ');
        const spotTypes = area.campingTypes || [];
        const ti = spotTypes.findIndex(t => t.id === spot.campingTypeId);
        const thisType = ti >= 0 ? (spotTypes[ti].label || `Type ${ti + 1}`) : null;
        return `${b.exhibitorName || 'This booking'} ordered: ${summary}. This spot is ${thisType ? `${area.name} · ${thisType}` : 'not set to a camping type'}.`;
    };

    // Enforce the booking's cap: never assign more units than the booking was
    // booked for. To add more, the booking must be updated on the Bookings tab
    // first. Reassigning a unit the booking already owns doesn't change its count,
    // so it's always allowed.
    const doAssign = (unitId, bookingId) => {
        const b = bookingById[bookingId];
        const req = b ? cfg.requested(b) : 0;
        const have = b ? cfg.assignedFor(b).length : 0;
        if (req > 0 && have >= req) {
            toast({
                title: `${cfg.unitWord.charAt(0).toUpperCase() + cfg.unitWord.slice(1)} limit reached`,
                description: `${b?.exhibitorName || 'This booking'} is booked for ${req} ${cfg.unitWord}${req === 1 ? '' : 's'} — already assigned. Update the booking to add more.`,
                variant: 'destructive',
            });
            return;
        }
        if (mode === 'stalls') {
            const hint = stallOrderMismatchHint(unitId, bookingId);
            if (hint) toast({ title: 'Different barn than ordered', description: hint });
        }
        if (mode === 'rv') {
            const hint = rvTypeMismatchHint(unitId, bookingId);
            if (hint) toast({ title: 'Different camping type than ordered', description: hint });
        }
        cfg.assign(unitId, bookingId);
        flashBookings([bookingId]);
    };

    // A click or drag onto a unit that already belongs to a DIFFERENT booking used to
    // silently hand it over — the previous owner just lost it with no warning, showed
    // up short a stall, and nobody knew until they looked. Same two-step confirm as
    // removing a unit, so taking someone else's stall is always a deliberate choice.
    const tryAssign = (unitId, bookingId) => {
        const owner = unitOwner(unitId);
        if (owner === bookingId) { cfg.assign(unitId, bookingId); return; }
        if (owner) {
            const unit = findUnit(unitId);
            setStealConfirm({
                unitId,
                bookingId,
                number: unit?.number,
                fromName: bookingById[owner]?.exhibitorName || 'another booking',
                toName: bookingById[bookingId]?.exhibitorName || 'this booking',
            });
            return;
        }
        doAssign(unitId, bookingId);
    };

    const confirmSteal = () => {
        if (stealConfirm) doAssign(stealConfirm.unitId, stealConfirm.bookingId);
        setStealConfirm(null);
    };

    const handleUnitClick = (unit) => {
        // One exhibitor's own stalls/spots are picked to be relocated → same rule as a
        // group move, just scoped to their single row. Works in both Stalls and RV mode.
        if (moveBookingId) {
            const row = needRows.find(r => r.booking.id === moveBookingId);
            if (!row) { setMoveBookingId(null); return; }
            if ((unit.type || 'stall') !== 'stall') return;
            if (unit.bookingId && unit.bookingId !== moveBookingId) {
                toast({ title: `Start on an empty ${cfg.unitWord}`, description: `Click a free ${cfg.unitWord} (or one already theirs) for the new spot.` });
                return;
            }
            const unitsField = mode === 'rv' ? 'spots' : 'stalls';
            const sourceList = mode === 'rv' ? rvWithSpots : barns;
            const container = (sourceList || []).find(c => (c[unitsField] || []).some(u => u.id === unit.id));
            if (!container) return;
            moveBookingTo(row, container, (container[unitsField] || []).findIndex(u => u.id === unit.id));
            return;
        }
        // A whole group is picked to be relocated → clear its old stalls and refill from here.
        if (mode === 'stalls' && moveGroupId) {
            const group = groupById[moveGroupId];
            if (!group) { setMoveGroupId(null); return; }
            if ((unit.type || 'stall') !== 'stall') return;
            const groupBookingIds = new Set(group.rows.map(r => r.booking.id));
            if (unit.bookingId && !groupBookingIds.has(unit.bookingId)) {
                toast({ title: 'Start on an empty stall', description: 'Click a free stall (or one already in this group) for the new spot.' });
                return;
            }
            const barn = (barns || []).find(b => (b.stalls || []).some(s => s.id === unit.id));
            if (!barn) return;
            moveGroupTo(group, barn, (barn.stalls || []).findIndex(s => s.id === unit.id));
            return;
        }
        // A whole group is selected → autofill it from this stall.
        if (mode === 'stalls' && selectedGroup) {
            if ((unit.type || 'stall') !== 'stall') return;
            if (unit.bookingId) { toast({ title: 'Start on an empty stall', description: 'Click a free stall to place the group.' }); return; }
            const barn = (barns || []).find(b => (b.stalls || []).some(s => s.id === unit.id));
            if (!barn) return;
            fillGroupFrom(selectedGroup, barn, (barn.stalls || []).findIndex(s => s.id === unit.id));
            return;
        }
        const owner = unit.bookingId || null;
        if (owner && owner === selectedBookingId) { requestUnassign(unit); return; }    // toggle off (confirm)
        if (selectedBookingId) { tryAssign(unit.id, selectedBookingId); return; }       // assign / reassign (capped)
        if (owner) { requestUnassign(unit); return; }                                    // clear when nothing selected (confirm)
        toast({ title: 'Pick a booking first', description: `Select a name on the left, then click ${cfg.unitWord}s to assign.` });
    };

    // Two-step removal: taking a stall/spot away from a booking is easy to do by
    // accident, so ask before clearing it (mirrors the locked-booking behaviour).
    const requestUnassign = (unit) => {
        const ownerName = (unit.bookingId && bookingById[unit.bookingId]?.exhibitorName) || 'this booking';
        setRemoval({ unitId: unit.id, number: unit.number, ownerName });
    };

    // Save a custom row/column label onto its barn (stalls only). Sparse arrays are
    // fine — unset slots fall back to the A,B,C / 1,2,3 defaults.
    // Under row numbering the stall names are BUILT from these labels, so the barn
    // must be renumbered whenever one changes. (A no-op in continuous mode.)
    const withRenumber = (b) => ({ ...b, stalls: renumberStalls(b.stalls || [], b, gridCols(b)) });

    const setBarnLabel = (barnId, field, index, value) => {
        const next = (barns || []).map(b => {
            if (b.id !== barnId) return b;
            const arr = [...(b[field] || [])];
            arr[index] = value;
            return withRenumber({ ...b, [field]: arr });
        });
        onApplyBarns?.(next);
    };

    const resetBarnLabels = (barnId) => {
        const next = (barns || []).map(b =>
            b.id === barnId ? withRenumber({ ...b, rowLabels: [], colLabels: [] }) : b,
        );
        onApplyBarns?.(next);
    };

    const handleDragEnd = (event) => {
        const { active, over } = event;
        setActiveBookingId(null);
        if (!over) return;
        const bookingId = active.data.current?.bookingId;
        const unitId = over.data.current?.unitId;
        if (bookingId && unitId) tryAssign(unitId, bookingId);
    };

    const activeBooking = activeBookingId ? bookingById[activeBookingId] : null;
    const bumpSize = (dir) => {
        setFit(false);
        setSize(cur => SIZE_ORDER[Math.min(SIZE_ORDER.length - 1, Math.max(0, SIZE_ORDER.indexOf(cur) + dir))]);
    };

    const ModeToggle = () => (
        <div className="inline-flex gap-1.5">
            {[
                { id: 'stalls', label: 'Assign Stalls', Icon: Home, on: 'bg-blue-600 border-blue-600 text-white', off: 'hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300' },
                { id: 'rv', label: 'Assign RV / Camping', Icon: Car, on: 'bg-emerald-600 border-emerald-600 text-white', off: 'hover:border-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300' },
            ].map(m => (
                <button key={m.id} type="button" onClick={() => { setMode(m.id); setSelectedBookingId(null); setSelectedGroupId(null); setMoveGroupId(null); setMoveBookingId(null); }}
                    className={cn('flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-sm font-semibold transition-colors',
                        mode === m.id ? cn(m.on, 'shadow-sm') : cn('bg-background text-muted-foreground', m.off))}>
                    <m.Icon className="h-4 w-4" /> {m.label}
                </button>
            ))}
        </div>
    );

    return (
        <DndContext sensors={sensors} collisionDetection={pointerWithin}
            onDragStart={(e) => setActiveBookingId(e.active.data.current?.bookingId)}
            onDragEnd={handleDragEnd}>

            {/* Toolbar: mode · layer · zoom · print */}
            <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                    <Button variant="ghost" size="icon" className="h-8 w-8" title={railOpen ? 'Hide the name list' : 'Show the name list'}
                        onClick={() => setRailOpen(o => !o)}>
                        {railOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}
                    </Button>
                    <ModeToggle />
                    {mode === 'stalls' && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5">
                                    <Layers className="h-3.5 w-3.5 text-primary shrink-0" />
                                    {layers.length === 1 ? layerById(layers[0]).label : `${layers.length} fields shown`}
                                    <ChevronDown className="h-3 w-3 opacity-60" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-56">
                                <DropdownMenuLabel className="text-xs">What each stall shows</DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {STALL_LAYERS.map(l => (
                                    <DropdownMenuCheckboxItem
                                        key={l.id}
                                        checked={layers.includes(l.id)}
                                        onCheckedChange={() => toggleLayer(l.id)}
                                        onSelect={(e) => e.preventDefault()}
                                        className="text-xs"
                                        title={l.hint}
                                    >
                                        {l.label}
                                    </DropdownMenuCheckboxItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
                <div className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="h-8 w-8" title="Smaller boxes" disabled={size === 'sm' && !fit} onClick={() => bumpSize(-1)}>
                        <ZoomOut className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="outline" size="icon" className="h-8 w-8" title="Bigger boxes" disabled={size === 'lg' && !fit} onClick={() => bumpSize(1)}>
                        <ZoomIn className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant={fit ? 'default' : 'outline'} size="sm" className="h-8 text-xs gap-1.5" title="Shrink the chart until the whole barn fits the page"
                        onClick={() => setFit(f => !f)}>
                        <Maximize2 className="h-3.5 w-3.5" /> Fit
                    </Button>
                    {(barns || []).length > 1 && (
                        <Button variant={perBarnPages ? 'default' : 'outline'} size="sm" className="h-8 text-xs gap-1.5 shrink-0 ml-1"
                            title="Put each barn on its own page when printing / downloading"
                            onClick={() => setPerBarnPages(v => !v)}>
                            <Layers className="h-3.5 w-3.5" /> 1 barn / page
                        </Button>
                    )}
                    <Button variant="outline" size="sm" className="h-8 text-xs shrink-0 ml-1" disabled={isPrintingChart}
                        title={perBarnPages ? 'Print with each barn on its own page' : 'Print the whole chart'}
                        onClick={async () => {
                            setIsPrintingChart(true);
                            try {
                                await printStallingChartPdf({
                                    barns, rvAreas: rvWithSpots, bookings, supplies,
                                    layer: mode === 'stalls' ? layers : ['number'],
                                    showName: meta.showName || 'Show',
                                    facility: meta.facility || '',
                                    dateRange: meta.dateRange || '',
                                    perBarnPages,
                                });
                            } finally {
                                setIsPrintingChart(false);
                            }
                        }}>
                        {isPrintingChart
                            ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Preparing…</>
                            : <><Printer className="h-3.5 w-3.5 mr-1.5" /> Print Chart</>}
                    </Button>
                    <Button variant="outline" size="sm" className="h-8 text-xs shrink-0" disabled={isDownloadingChart}
                        title={perBarnPages ? 'Download a PDF with each barn on its own page' : 'Download the whole chart as a one-page PDF'}
                        onClick={async () => {
                            setIsDownloadingChart(true);
                            try {
                                const ok = await downloadStallingChartPdf({
                                    barns, rvAreas: rvWithSpots, bookings, supplies,
                                    layer: mode === 'stalls' ? layers : ['number'],
                                    showName: meta.showName || 'Show',
                                    facility: meta.facility || '',
                                    dateRange: meta.dateRange || '',
                                    perBarnPages,
                                });
                                if (!ok) toast({ title: 'Download failed', description: 'Could not build the chart PDF.', variant: 'destructive' });
                            } finally {
                                setIsDownloadingChart(false);
                            }
                        }}>
                        {isDownloadingChart
                            ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Building…</>
                            : <><Download className="h-3.5 w-3.5 mr-1.5" /> Download PDF</>}
                    </Button>
                    <Button variant={chartPublish?.enabled ? 'default' : 'outline'} size="sm" className="h-8 text-xs shrink-0 gap-1.5"
                        title="Choose what shows on the public Event page"
                        onClick={() => setPublishDialogOpen(true)}>
                        <Globe className="h-3.5 w-3.5" /> {chartPublish?.enabled ? 'Published' : 'Publish Chart'}
                    </Button>
                </div>
            </div>

            {/* Publish status at a glance — what visitors can see on the public Event page,
                per side, without having to open the Publish Chart popup. */}
            <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-xs mb-2">
                <span className="flex items-center gap-1.5 text-muted-foreground"><Globe className="h-3.5 w-3.5" /> Public chart:</span>
                {[
                    { key: 'showStalls', label: 'Stalls', Icon: Home },
                    { key: 'showRv', label: 'RV / Camping', Icon: Car },
                ].map(s => {
                    const live = !!chartPublish?.enabled && chartPublish?.[s.key] !== false;
                    return (
                        <span key={s.key} className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-medium',
                            live ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'text-muted-foreground')}>
                            <span className={cn('h-1.5 w-1.5 rounded-full', live ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
                            {s.label}: {live ? 'Published' : 'Hidden'}
                        </span>
                    );
                })}
                <button type="button" className="text-primary hover:underline" onClick={() => setPublishDialogOpen(true)}>Change</button>
                {chartPublish?.enabled && publishStatus && publishStatus !== 'published' && (
                    <span className="text-amber-600">Housing is still {publishStatus} — visitors can't see the chart until it's Published.</span>
                )}
            </div>

            <div className="flex items-start gap-2 text-xs text-muted-foreground mb-3">
                <MousePointerClick className="h-4 w-4 shrink-0 mt-0.5 text-primary" />
                <p>
                    Select a name{mode === 'stalls' ? ' (or "Assign group" for a whole trainer block)' : ''}, then click {cfg.unitWord}s to assign — or drag a name onto one. Click a filled {cfg.unitWord} to remove it.
                    {mode === 'stalls' && layerLegend(layers) && <span className="block mt-0.5 text-muted-foreground/80">{layerLegend(layers)}</span>}
                </p>
            </div>

            {needRows.length === 0 ? (
                <Card>
                    <CardContent className="py-12 text-center">
                        <cfg.Icon className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
                        <p className="text-muted-foreground">{cfg.emptyHint}</p>
                    </CardContent>
                </Card>
            ) : (
                <div className={cn('grid grid-cols-1 gap-4', railOpen && 'lg:grid-cols-12')}>
                    {/* Left rail — bookings, grouped (Stalls mode) */}
                    {railOpen && (
                        <div className="lg:col-span-4 space-y-3">
                            {moveBookingId && bookingById[moveBookingId] && (
                                <div className="rounded-md border border-primary bg-primary/5 p-2 text-xs">
                                    Moving <span className="font-semibold">{bookingById[moveBookingId].exhibitorName}</span>'s {cfg.unitWord}s — click an empty {cfg.unitWord} (or one already theirs) for the new spot.
                                </div>
                            )}
                            <div className="flex items-center gap-2">
                                <div className="relative flex-1 min-w-0">
                                    <Search className="h-3.5 w-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                                    <input
                                        value={railQuery}
                                        onChange={(e) => setRailQuery(e.target.value)}
                                        placeholder="Search by name…"
                                        className="w-full h-8 rounded-md border bg-background pl-7 pr-2 text-xs focus:outline-none focus:ring-2 focus:ring-primary"
                                    />
                                </div>
                                <Select value={railStatus} onValueChange={setRailStatus}>
                                    <SelectTrigger className="h-8 w-[112px] text-xs shrink-0">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">All</SelectItem>
                                        <SelectItem value="unassigned">Unassigned</SelectItem>
                                        <SelectItem value="assigned">Assigned</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                            {railFiltering && !railHasResults && (
                                <p className="text-xs text-muted-foreground text-center py-4">No matches — try a different name or filter.</p>
                            )}
                            {mode === 'stalls' ? (
                                <>
                                    {selectedGroup && (
                                        <div className="rounded-md border border-primary bg-primary/5 p-2 text-xs">
                                            Group <span className="font-semibold">{selectedGroup.name}</span> selected — click the first empty stall to place all{' '}
                                            <span className="font-semibold">{Math.max(0, selectedGroup.totalRequested - selectedGroup.totalAssigned)}</span> remaining stalls in a block,
                                            or pick a row from the <span className="font-semibold">Place in row</span> box above a barn.
                                        </div>
                                    )}
                                    {moveGroupId && groupById[moveGroupId] && (
                                        <div className="rounded-md border border-primary bg-primary/5 p-2 text-xs">
                                            Moving <span className="font-semibold">{groupById[moveGroupId].name}</span> — click an empty stall (or one already in this group) for its new spot. The old stalls free automatically.
                                        </div>
                                    )}
                                    {visibleGroups.map(g => {
                                        const remaining = g.totalRequested - g.totalAssigned;
                                        const done = remaining <= 0;
                                        const sel = selectedGroupId === g.id;
                                        const moving = moveGroupId === g.id;
                                        const closed = collapsedGroups.has(g.id);
                                        const filtered = g.visibleRows.length !== g.rows.length;
                                        return (
                                            <div key={g.id} className={cn('rounded-lg border p-2 space-y-1.5', (sel || moving) && 'ring-2 ring-primary')} style={{ borderLeft: `4px solid ${colorByGroup[g.id]}` }}
                                                {...hoverRows(g.rows)}>
                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                    <button type="button" onClick={() => toggleGroupCollapsed(g.id)}
                                                        className="min-w-0 text-left"
                                                        title={closed ? 'Show this group' : 'Hide this group'}>
                                                        <p className="text-sm font-semibold truncate flex items-center gap-1.5">
                                                            {closed ? <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
                                                            <span className="inline-block h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: colorByGroup[g.id] }} />
                                                            {g.name}
                                                        </p>
                                                        <p className="text-[11px] text-muted-foreground pl-5">
                                                            {filtered ? `${g.visibleRows.length} of ${g.rows.length}` : `${g.rows.length}`} exhibitor{g.rows.length > 1 ? 's' : ''} ·{' '}
                                                            <span className={cn(done ? 'text-emerald-600' : 'text-amber-600', 'font-medium tabular-nums')}>{g.totalAssigned}/{g.totalRequested}</span> stalls
                                                        </p>
                                                    </button>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        {!done && (
                                                            <Button variant={sel ? 'default' : 'outline'} size="sm" className="h-7 text-xs"
                                                                onClick={() => pickGroup(g.id)}>
                                                                {sel ? 'Selected' : (g.totalAssigned > 0 ? 'Assign rest' : 'Assign group')}
                                                            </Button>
                                                        )}
                                                        {g.totalAssigned > 0 && (
                                                            <>
                                                                <Button variant={moving ? 'default' : 'outline'} size="sm" className="h-7 text-xs gap-1"
                                                                    title="Relocate this whole group to a new spot"
                                                                    onClick={() => pickMoveGroup(g.id)}>
                                                                    <Move className="h-3.5 w-3.5" /> {moving ? 'Click new spot' : 'Move'}
                                                                </Button>
                                                                <Button variant="outline" size="sm" className="h-7 w-7 p-0 text-red-600 hover:text-red-700 hover:bg-red-50"
                                                                    title="Remove this whole group from the chart"
                                                                    onClick={() => requestRemoveGroup(g)}>
                                                                    <Trash2 className="h-3.5 w-3.5" />
                                                                </Button>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>
                                                {!closed && (
                                                    <div className="space-y-1 pl-1">
                                                        {g.visibleRows.map(r => (
                                                            <BookingChip key={r.booking.id} booking={r.booking} color={colorByBooking[r.booking.id]}
                                                                assigned={r.assigned} requested={r.requested}
                                                                selected={selectedBookingId === r.booking.id} onSelect={pickBooking}
                                                                groupOptions={groupOptions} onSetGroup={onSetBookingGroup ? handleSetGroup : null}
                                                                onMove={() => pickMoveBooking(r.booking.id)}
                                                                onRemove={() => requestRemoveBooking(r)}
                                                                moving={moveBookingId === r.booking.id}
                                                                onHover={hoverRows([r])} unitWord={cfg.unitWord} />
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                    {visibleIndividuals.length > 0 && (
                                        <div className="space-y-1.5">
                                            <p className="text-xs font-semibold uppercase text-muted-foreground flex items-center gap-1.5">
                                                <Users className="h-3.5 w-3.5" /> On their own ({visibleIndividuals.length}{railFiltering && visibleIndividuals.length !== individuals.length ? ` of ${individuals.length}` : ''})
                                            </p>
                                            {visibleIndividuals.map(r => (
                                                <BookingChip key={r.booking.id} booking={r.booking} color={colorByBooking[r.booking.id]}
                                                    assigned={r.assigned} requested={r.requested}
                                                    selected={selectedBookingId === r.booking.id} onSelect={pickBooking}
                                                    groupOptions={groupOptions} onSetGroup={onSetBookingGroup ? handleSetGroup : null}
                                                    onMove={() => pickMoveBooking(r.booking.id)}
                                                    onRemove={() => requestRemoveBooking(r)}
                                                    moving={moveBookingId === r.booking.id}
                                                                onHover={hoverRows([r])} unitWord={cfg.unitWord} />
                                            ))}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <>
                                    <div className="space-y-1.5">
                                        <p className="text-xs font-semibold uppercase text-muted-foreground">To assign ({visibleToAssign.length}{railFiltering && visibleToAssign.length !== toAssign.length ? ` of ${toAssign.length}` : ''})</p>
                                        {toAssign.length === 0 ? (
                                            <p className="text-xs text-emerald-600 flex items-center gap-1"><Check className="h-3.5 w-3.5" /> Everyone is assigned.</p>
                                        ) : visibleToAssign.map(r => (
                                            <BookingChip key={r.booking.id} booking={r.booking} color={colorByBooking[r.booking.id]}
                                                assigned={r.assigned} requested={r.requested}
                                                selected={selectedBookingId === r.booking.id} onSelect={pickBooking} groupOptions={[]}
                                                onMove={() => pickMoveBooking(r.booking.id)}
                                                onRemove={() => requestRemoveBooking(r)}
                                                moving={moveBookingId === r.booking.id}
                                                                onHover={hoverRows([r])} unitWord={cfg.unitWord} />
                                        ))}
                                    </div>
                                    {visibleDoneRows.length > 0 && (
                                        <div className="space-y-1.5">
                                            <p className="text-xs font-semibold uppercase text-muted-foreground">Fully assigned ({visibleDoneRows.length}{railFiltering && visibleDoneRows.length !== doneRows.length ? ` of ${doneRows.length}` : ''})</p>
                                            {visibleDoneRows.map(r => (
                                                <BookingChip key={r.booking.id} booking={r.booking} color={colorByBooking[r.booking.id]}
                                                    assigned={r.assigned} requested={r.requested}
                                                    selected={selectedBookingId === r.booking.id} onSelect={pickBooking} groupOptions={[]}
                                                    onMove={() => pickMoveBooking(r.booking.id)}
                                                    onRemove={() => requestRemoveBooking(r)}
                                                    moving={moveBookingId === r.booking.id}
                                                                onHover={hoverRows([r])} unitWord={cfg.unitWord} />
                                            ))}
                                        </div>
                                    )}
                                </>
                            )}
                            {(selectedBookingId || selectedGroupId || moveGroupId || moveBookingId) && (
                                <Button variant="outline" size="sm" className="h-7 text-xs w-full"
                                    onClick={() => { setSelectedBookingId(null); setSelectedGroupId(null); setMoveGroupId(null); setMoveBookingId(null); }}>
                                    <X className="h-3 w-3 mr-1" /> Clear selection
                                </Button>
                            )}
                        </div>
                    )}

                    {/* Right — charts */}
                    <div ref={boardRef} className={cn('space-y-4', railOpen && 'lg:col-span-8')}>
                        {/* Pulse for the "flash" highlight — two soft rings so it reads on light and dark. */}
                        <style>{`@keyframes stallFlash{0%,100%{box-shadow:0 0 0 0 rgba(255,255,255,0);transform:scale(1)}40%{box-shadow:0 0 0 2px #fff,0 0 0 5px #0f172a,0 0 16px 6px rgba(255,255,255,.9);transform:scale(1.12)}}`}</style>
                        {cfg.containers.length === 0 && (
                            <p className="text-sm text-muted-foreground">{cfg.noContainers}</p>
                        )}
                        {cfg.containers.map(container => (
                            <ContainerChart
                                key={container.id}
                                container={container}
                                isStalls={mode === 'stalls'}
                                size={size}
                                fit={fit}
                                layer={layers}
                                layerIndex={layerIndex}
                                Icon={cfg.Icon}
                                bookingById={bookingById}
                                partialByStall={partialByStall}
                                colorByBooking={colorByBooking}
                                colorByGroup={colorByGroup}
                                groupIdByBooking={groupIdByBooking}
                                groupById={groupById}
                                selectedBookingId={selectedBookingId}
                                selectedGroup={selectedGroup}
                                hoverIds={hoverIds}
                                flashIds={flash?.ids || null}
                                flashKey={flash?.key}
                                onClickUnit={handleUnitClick}
                                onSetLabel={setBarnLabel}
                                onResetLabels={resetBarnLabels}
                                onFillRow={fillGroupIntoRow}
                                collapsed={collapsedBarns.has(container.id)}
                                onToggleCollapsed={() => toggleBarnCollapsed(container.id)}
                            />
                        ))}
                    </div>
                </div>
            )}

            <DragOverlay>
                {activeBooking && (
                    <div className="flex items-center gap-2 rounded-md border bg-background p-2 shadow-lg cursor-grabbing"
                        style={{ borderLeft: `4px solid ${colorByBooking[activeBooking.id] || '#2563eb'}` }}>
                        <GripVertical className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm font-medium">{activeBooking.exhibitorName || '—'}</span>
                    </div>
                )}
            </DragOverlay>

            {/* Assigning a unit that belongs to someone else takes it away from them —
                confirm first instead of silently handing it over. */}
            <ConfirmationDialog
                isOpen={!!stealConfirm}
                onClose={() => setStealConfirm(null)}
                onConfirm={confirmSteal}
                title={`Give ${cfg.unitWord} ${stealConfirm?.number || ''} to ${stealConfirm?.toName || 'this booking'}?`}
                description={`This ${cfg.unitWord} is currently assigned to "${stealConfirm?.fromName || 'another booking'}". Assigning it to "${stealConfirm?.toName || 'this booking'}" removes it from them, leaving that booking short one.`}
                confirmText={`Reassign ${cfg.unitWord}`}
                cancelText="Cancel"
            />

            {/* Two-step removal — confirm before clearing a stall/spot from a booking. */}
            <ConfirmationDialog
                isOpen={!!removal}
                onClose={() => setRemoval(null)}
                onConfirm={() => { if (removal) cfg.unassign(removal.unitId); setRemoval(null); }}
                title={`Remove ${cfg.unitWord} ${removal?.number || ''}?`}
                description={`This ${cfg.unitWord} is assigned to "${removal?.ownerName || 'this booking'}". Removing it frees the ${cfg.unitWord} and leaves that booking short one.`}
                confirmText={`Remove ${cfg.unitWord}`}
                cancelText="Keep it"
            />

            {/* Whole-group removal — same two-step confirm, scaled up to every stall in the group. */}
            <ConfirmationDialog
                isOpen={!!groupRemoval}
                onClose={() => setGroupRemoval(null)}
                onConfirm={confirmRemoveGroup}
                title={`Remove group "${groupRemoval?.name || ''}" from the chart?`}
                description={`This frees ${groupRemoval?.count || 0} stall${groupRemoval?.count === 1 ? '' : 's'} across ${groupRemoval?.exhibitorCount || 0} exhibitor${groupRemoval?.exhibitorCount === 1 ? '' : 's'}. Their bookings stay — only the stall assignment is cleared.`}
                confirmText="Remove group"
                cancelText="Keep it"
            />

            {/* One exhibitor's own stalls, removed all at once instead of one at a time. */}
            <ConfirmationDialog
                isOpen={!!bookingRemoval}
                onClose={() => setBookingRemoval(null)}
                onConfirm={confirmRemoveBooking}
                title={`Remove "${bookingRemoval?.name || ''}"'s ${cfg.unitWord}s?`}
                description={`This frees ${bookingRemoval?.count || 0} ${cfg.unitWord}${bookingRemoval?.count === 1 ? '' : 's'} held by "${bookingRemoval?.name || 'this exhibitor'}". Their booking stays — only the assignment is cleared.`}
                confirmText={`Remove ${cfg.unitWord}s`}
                cancelText="Keep it"
            />

            <PublishChartDialog
                open={publishDialogOpen}
                onOpenChange={setPublishDialogOpen}
                value={chartPublish || DEFAULT_CHART_PUBLISH}
                onSave={onApplyChartPublish}
                barns={barns}
                rvAreas={rvWithSpots}
                bookings={bookings}
            />
        </DndContext>
    );
};

// What shows up on the public Event page — deliberately a SEPARATE choice from the
// internal on-screen/print layers above, and limited to fields safe for anyone to
// see (no horse counts, shavings or pre-bedding, which stay admin-only).
const PublishChartDialog = ({ open, onOpenChange, value, onSave, barns = [], rvAreas = [], bookings = [] }) => {
    const { toast } = useToast();
    // Older saves only have one showInventory flag that covered both — carry it over.
    // Likewise one `layers` list used to cover RV too: RV starts from a copy of it.
    const withDefaults = (v) => ({
        ...v,
        showStalls: v.showStalls !== false,
        showRv: v.showRv !== false,
        showStallInventory: v.showStallInventory ?? !!v.showInventory,
        showRvInventory: v.showRvInventory ?? !!v.showInventory,
        rvLayers: v.rvLayers || v.layers,
    });
    const [draft, setDraft] = useState(() => withDefaults(value));
    const [saving, setSaving] = useState(false);
    React.useEffect(() => { if (open) setDraft(withDefaults(value)); }, [open, value]);

    // `key` is 'layers' (stalls) or 'rvLayers' (RV / camping). One box always stays on.
    const toggle = (key, id) => setDraft(d => {
        const cur = d[key] || [];
        const next = cur.includes(id) ? cur.filter(l => l !== id) : [...cur, id];
        return { ...d, [key]: next.length ? next : cur };
    });

    const save = async () => {
        setSaving(true);
        try {
            // showInventory is kept (true if either count is on) so the SQL function
            // that predates the split still behaves until the new one is deployed.
            await onSave?.({ ...draft, showInventory: !!(draft.showStallInventory || draft.showRvInventory) });
            toast({
                title: draft.enabled ? 'Chart published' : 'Chart unpublished',
                description: draft.enabled
                    ? 'The stalling chart is now visible on the public Event page.'
                    : 'The stalling chart is hidden from the public Event page.',
            });
            onOpenChange(false);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2"><Globe className="h-4 w-4 text-primary" /> Publish Chart</DialogTitle>
                    <DialogDescription>
                        Share the stalling chart on the show's public Event page — separate from what you see here internally.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex items-center justify-between rounded-md border p-3">
                    <div>
                        <p className="text-sm font-medium">Show on the public Event page</p>
                        <p className="text-xs text-muted-foreground">Anyone visiting the event, no login needed.</p>
                    </div>
                    <Switch checked={draft.enabled} onCheckedChange={(v) => setDraft(d => ({ ...d, enabled: v }))} />
                </div>

                {/* Stalls and RV / Camping are switched on and off separately, each with its
                    own inventory count (Robert: "stalls and/or RV and/or both"). */}
                <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">What to show on the public chart</p>
                    {[
                        { key: 'showStalls', invKey: 'showStallInventory', label: 'Stalls', invLabel: 'Show stall inventory', Icon: Home },
                        { key: 'showRv', invKey: 'showRvInventory', label: 'RV / Camping', invLabel: 'Show RV inventory', Icon: Car },
                    ].map(s => {
                        const on = draft[s.key] !== false;
                        return (
                            <div key={s.key} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                                    <Checkbox checked={on} onCheckedChange={(v) => setDraft(d => ({ ...d, [s.key]: !!v }))} />
                                    <s.Icon className="h-3.5 w-3.5 text-muted-foreground" /> {s.label}
                                </label>
                                <label className={cn('flex items-center gap-2 text-xs cursor-pointer', !on && 'opacity-50 pointer-events-none')}>
                                    <Checkbox checked={on && !!draft[s.invKey]} onCheckedChange={(v) => setDraft(d => ({ ...d, [s.invKey]: !!v }))} />
                                    {s.invLabel}
                                </label>
                            </div>
                        );
                    })}
                    {draft.showStalls === false && draft.showRv === false && (
                        <p className="text-[11px] text-amber-600">Both are off — the public chart will be empty.</p>
                    )}
                </div>

                {/* One row per detail, one column per side — so names can be public for stalls
                    but hidden for camping (or the other way round). */}
                <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">What the public can see</p>
                    <div className="rounded-md border overflow-hidden">
                        <div className="grid grid-cols-[1fr_88px_88px] items-center bg-muted/40 px-3 py-1.5 text-[11px] font-medium text-muted-foreground">
                            <span />
                            <span className="flex items-center justify-center gap-1"><Home className="h-3 w-3" /> Stalls</span>
                            <span className="flex items-center justify-center gap-1"><Car className="h-3 w-3" /> RV / Camping</span>
                        </div>
                        {STALL_LAYERS.filter(l => PUBLIC_LAYER_IDS.includes(l.id)).map(l => (
                            <div key={l.id} className="grid grid-cols-[1fr_88px_88px] items-center border-t px-3 py-1.5 text-sm">
                                <span>{l.label}{l.id === 'number' && <span className="ml-1.5 text-[10px] text-muted-foreground">always shown</span>}</span>
                                {[
                                    { layersKey: 'layers', onKey: 'showStalls' },
                                    { layersKey: 'rvLayers', onKey: 'showRv' },
                                ].map(c => {
                                    const sideOn = draft[c.onKey] !== false;
                                    return (
                                        <span key={c.layersKey} className={cn('flex justify-center', !sideOn && 'opacity-40 pointer-events-none')}>
                                            {/* The public chart always prints the stall number (visitors need it to find
                                                their stall), so that row is a fixed tick instead of a box that did nothing. */}
                                            {l.id === 'number'
                                                ? <Checkbox checked disabled />
                                                : <Checkbox checked={sideOn && (draft[c.layersKey] || []).includes(l.id)} onCheckedChange={() => toggle(c.layersKey, l.id)} />}
                                        </span>
                                    );
                                })}
                            </div>
                        ))}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                        Horses, shavings and pre-bedding stay admin-only — they never appear on the public chart.
                    </p>
                </div>

                <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <Checkbox checked={draft.perBarnPages} onCheckedChange={(v) => setDraft(d => ({ ...d, perBarnPages: !!v }))} />
                    Show each barn / RV area as its own section
                </label>
                <p className="text-[11px] text-muted-foreground">
                    Inventory shows visitors how full the show is (e.g. "12 of 20 stalls booked"). Off by default.
                </p>

                <PublishPreview draft={draft} barns={barns} rvAreas={rvAreas} bookings={bookings} />

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
                    <Button onClick={save} disabled={saving}>
                        {saving ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Saving…</> : 'Save'}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
};

// A few real boxes from the first barn / RV area that has someone in it. With nothing
// assigned yet it falls back to made-up names, so the preview still shows what the
// settings do.
const EXAMPLE_UNITS = [
    { id: 'x1', number: '1', taken: true, exhibitor: 'Jane Rider', trainer: 'Sunny Ranch' },
    { id: 'x2', number: '2', taken: true, exhibitor: 'Tom Lee', trainer: 'Sunny Ranch' },
    { id: 'x3', number: '3', taken: true, exhibitor: 'Ana Ruiz', trainer: 'Oak Stables' },
    { id: 'x4', number: '4', taken: false, exhibitor: '', trainer: '' },
];

const pickPreviewSample = (containers, unitsOf, bookingById) => {
    const all = (containers || []).map(c => ({
        name: c.name,
        units: unitsOf(c).filter(u => (u.type || 'stall') === 'stall'),
    }));
    const src = all.find(c => c.units.some(u => u.bookingId)) || all[0];
    if (!src) return { name: '', units: EXAMPLE_UNITS, example: true, total: 0, taken: 0 };
    const first = Math.max(0, src.units.findIndex(u => u.bookingId));
    const units = src.units.slice(first, first + 4).map(u => {
        const b = u.bookingId ? bookingById[u.bookingId] : null;
        const live = b && b.status !== 'cancelled';
        return { id: u.id, number: u.number, taken: !!u.bookingId, exhibitor: live ? (b.exhibitorName || '') : '', trainer: live ? publicTrainerOf(b) : '' };
    });
    const hasNames = units.some(u => u.taken);
    const flat = all.flatMap(c => c.units);
    return {
        name: src.name,
        units: hasNames ? units : EXAMPLE_UNITS,
        example: !hasNames,
        total: flat.length,
        taken: flat.filter(u => u.bookingId).length,
    };
};

// What visitors will see, drawn from the popup's current (unsaved) choices. Mirrors
// PublicStallingChartPage: the trainer line, the exhibitor line (only when it differs
// from the trainer) and the stall number.
const PublishPreview = ({ draft, barns, rvAreas, bookings }) => {
    const [view, setView] = useState('stalls');
    const bookingById = useMemo(() => Object.fromEntries((bookings || []).map(b => [b.id, b])), [bookings]);
    const stalls = useMemo(() => pickPreviewSample(barns, (b) => b.stalls || [], bookingById), [barns, bookingById]);
    const rv = useMemo(() => pickPreviewSample(rvAreas, (a) => a.spots || [], bookingById), [rvAreas, bookingById]);

    const stallsOn = draft.showStalls !== false;
    const rvOn = draft.showRv !== false;
    const both = stallsOn && rvOn;
    const active = both ? view : (rvOn ? 'rv' : 'stalls');
    const isRv = active === 'rv';
    const sample = isRv ? rv : stalls;
    const layers = (isRv ? draft.rvLayers : draft.layers) || [];
    const showInv = isRv ? draft.showRvInventory : draft.showStallInventory;
    const colorOf = {};
    sample.units.forEach(u => { if (u.taken && !(u.trainer in colorOf)) colorOf[u.trainer] = PALETTE[Object.keys(colorOf).length % PALETTE.length]; });

    return (
        <div className="rounded-md border bg-muted/20 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Eye className="h-3.5 w-3.5" /> Preview — what visitors will see</p>
                {both && (
                    <div className="inline-flex rounded-full border bg-muted p-0.5">
                        {[{ id: 'stalls', label: 'Stalls' }, { id: 'rv', label: 'RV / Camping' }].map(v => (
                            <button key={v.id} type="button" onClick={() => setView(v.id)}
                                className={cn('rounded-full px-2.5 py-0.5 text-[11px] font-medium', active === v.id ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground')}>
                                {v.label}
                            </button>
                        ))}
                    </div>
                )}
            </div>

            {!stallsOn && !rvOn ? (
                <p className="text-xs text-amber-600">Both are off — visitors will see an empty chart.</p>
            ) : (
                <>
                    <div>
                        <p className="text-xs font-semibold">{sample.name || (isRv ? 'RV Area' : 'Barn')}{sample.example && <span className="ml-1.5 font-normal text-muted-foreground">(example — nothing assigned yet)</span>}</p>
                        {showInv && (
                            <p className="text-[11px] text-muted-foreground">
                                {isRv ? `${rv.taken} of ${rv.total} RV spots booked` : `${stalls.taken} of ${stalls.total} stalls booked`}
                            </p>
                        )}
                    </div>
                    <div className="flex gap-1 flex-wrap">
                        {sample.units.map(u => {
                            const color = u.taken ? colorOf[u.trainer] : null;
                            const trainer = layers.includes('trainer') ? u.trainer : '';
                            const exhibitor = layers.includes('name') ? u.exhibitor : '';
                            return (
                                <div key={u.id}
                                    className="h-12 w-[76px] rounded-sm border flex flex-col items-center justify-center overflow-hidden px-0.5 font-mono"
                                    style={color ? { background: color, borderColor: color, color: '#fff' } : { background: 'var(--background)' }}>
                                    {trainer && <span className="text-[9px] font-semibold leading-tight truncate max-w-full">{trainer}</span>}
                                    {exhibitor && exhibitor !== trainer && <span className="text-[8px] opacity-90 leading-tight truncate max-w-full">{exhibitor}</span>}
                                    <span className="text-[8px] opacity-80 leading-tight">{u.number}</span>
                                </div>
                            );
                        })}
                    </div>
                </>
            )}
            {!draft.enabled && <p className="text-[11px] text-muted-foreground">Not published yet — visitors will only see this once "Show on the public Event page" is on.</p>}
        </div>
    );
};

// One barn (or RV area) drawn as a grid, with its label gutters, its aisle strips and
// — when "Fit" is on — scaled down until the whole thing fits the page width.
const ContainerChart = ({
    container, isStalls, size, fit, layer, layerIndex, Icon,
    bookingById, colorByBooking, colorByGroup, groupIdByBooking, groupById, partialByStall,
    selectedBookingId, selectedGroup, hoverIds, flashIds, flashKey, onClickUnit, onSetLabel, onResetLabels, onFillRow,
    collapsed, onToggleCollapsed,
}) => {
    const wrapRef = useRef(null);
    const innerRef = useRef(null);
    const [scale, setScale] = useState(1);
    const [scaledHeight, setScaledHeight] = useState(null);
    const S = SIZES[size];
    const c = Math.max(1, container.cols);
    const units = container.units;
    const rowCount = Math.ceil(units.length / c);

    // Natural width of the grid = row-label gutter + one box per column.
    const naturalWidth = (isStalls ? 32 : 0) + c * S.px;
    // RV area with a turned spot: each spot is tall or wide, so rows are measured box by box.
    const rotated = !isStalls && rvSpotsHaveRotation(units);
    const shapeOf = (u) => (rotated ? (normalizeRvRotation(u.rotation) === 90 ? 'side' : 'up') : undefined);

    // `Fit` shrinks the grid with a CSS transform. A transform doesn't change layout
    // height, so we also pin the wrapper's height to the scaled height — otherwise a
    // shrunk chart leaves a tall band of empty space under it.
    const measure = useCallback(() => {
        if (!fit || collapsed) { setScale(1); setScaledHeight(null); return; }
        const w = wrapRef.current?.clientWidth || 0;
        // Measure the real grid width (labels + boxes) instead of trusting the estimate.
        const nw = innerRef.current?.offsetWidth || naturalWidth;
        const k = w && nw > w ? w / nw : 1;
        setScale(k);
        const h = innerRef.current?.offsetHeight || 0;
        setScaledHeight(h ? Math.ceil(h * k) : null);
    }, [fit, naturalWidth, collapsed]);

    useLayoutEffect(() => {
        measure();
        if (!fit || collapsed) return undefined;
        const ro = new ResizeObserver(measure);
        if (wrapRef.current) ro.observe(wrapRef.current);
        return () => ro.disconnect();
    }, [measure, fit, size, units.length, collapsed]);

    const { rowLabels: defRowLabels, colLabels: defColLabels } = useMemo(
        () => computeGridLabels(units, c), [units, c]
    );
    const grid = useMemo(
        () => Array.from({ length: rowCount }, (_, r) => {
            const row = units.slice(r * c, r * c + c);
            // A cleared spot's invisible gap pays for the width of a sideways spot in its row (see rvRowMinusSpareGaps).
            return !isStalls ? rvRowMinusSpareGaps(row) : row;
        }),
        [units, c, rowCount, isStalls]
    );
    const rotatedRoadWidth = rotated
        ? Math.max(...grid.map(row => row.reduce((n, u) => n + SHAPES[size][shapeOf(u)].w + (rvTiltStyle(u) ? 2 * RV_TILT_MARGIN_PX : 0), 0) - (row.length - 1)))
        : 0;
    const freeCount = units.filter(u => (u.type || 'stall') === 'stall' && !u.bookingId).length;

    // Rows that hold nothing but aisle / empty boxes collapse into one thin walkway
    // strip. Ten grey boxes reading "aisl" is noise, not information.
    // A colour-coded / labelled Empty box is a drawn area, so it keeps its own row.
    const isWalkwayRow = (row) => row.length > 0 && row.every(isWalkway);

    // Rows the organizer can drop a whole group into (rows with at least one free stall).
    const rowChoices = useMemo(() => {
        if (!isStalls || !selectedGroup) return [];
        const out = [];
        for (let ri = 0; ri < rowCount; ri++) {
            const row = grid[ri];
            const free = row.filter(u => (u.type || 'stall') === 'stall' && !u.bookingId).length;
            if (free > 0) out.push({ ri, label: labelValue(container.rowLabels, defRowLabels, ri) || `Row ${ri + 1}`, free });
        }
        return out;
    }, [isStalls, selectedGroup, grid, rowCount, container.rowLabels, defRowLabels]);

    const gOf = (j) => (j >= 0 && j < units.length && units[j]?.bookingId) ? groupIdByBooking[units[j].bookingId] : null;

    return (
        <div className="rounded-lg border p-3 bg-background/60">
            <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                <button type="button" onClick={onToggleCollapsed}
                    className="text-sm font-semibold flex items-center gap-1.5 hover:text-primary"
                    title={collapsed ? 'Show this barn' : 'Hide this barn'}>
                    {collapsed ? <ChevronRight className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
                    <Icon className="h-4 w-4 text-primary" /> {container.name}
                </button>
                <div className="flex items-center gap-2">
                    {/* "Put this group into a row and autofill it" */}
                    {!collapsed && rowChoices.length > 0 && (
                        <Select onValueChange={(v) => onFillRow(selectedGroup, container.id, Number(v))}>
                            <SelectTrigger className="h-7 text-xs w-[150px]">
                                <SelectValue placeholder={`Place ${selectedGroup.name} in row…`} />
                            </SelectTrigger>
                            <SelectContent>
                                {rowChoices.map(r => (
                                    <SelectItem key={r.ri} value={String(r.ri)} className="text-xs">
                                        Row {r.label} — {r.free} free
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                    <span className="text-xs text-muted-foreground">{freeCount} free</span>
                </div>
            </div>
            {isStalls && !collapsed && (
                <div className="flex items-center justify-between gap-2 mb-1.5">
                    <p className="text-[11px] text-muted-foreground">
                        ✏️ Click a <span className="font-medium text-foreground">row (A, B…)</span> or <span className="font-medium text-foreground">column (1, 2…)</span> label to rename it.
                    </p>
                    {((container.rowLabels || []).some(Boolean) || (container.colLabels || []).some(Boolean)) && (
                        <button type="button" onClick={() => onResetLabels(container.id)}
                            className="text-[11px] text-muted-foreground hover:text-primary underline shrink-0">
                            Reset labels
                        </button>
                    )}
                </div>
            )}
            {collapsed ? null : (
            <div ref={wrapRef} className={cn(fit ? 'overflow-hidden' : 'overflow-x-auto')}
                style={fit && scaledHeight ? { height: scaledHeight } : undefined}>
                <div ref={innerRef} className="flex w-max flex-col gap-0 origin-top-left" style={fit ? { transform: `scale(${scale})` } : undefined}>
                    {/* Column labels (1,2,3… default, click to rename) — stalls only */}
                    {isStalls && (
                        <div className="flex gap-0">
                            <div className="h-6 w-8 shrink-0" />
                            {Array.from({ length: c }).map((_, ci) => (
                                <LabelInput
                                    key={ci}
                                    value={labelValue(container.colLabels, defColLabels, ci)}
                                    title="Column label — click to rename"
                                    onCommit={(val) => onSetLabel(container.id, 'colLabels', ci, val)}
                                    className={cn('h-6 shrink-0 text-center text-[10px] font-semibold text-muted-foreground bg-transparent outline-none cursor-text rounded-sm border border-dashed border-muted-foreground/25 hover:border-primary hover:bg-primary/5 focus:border-primary focus:border-solid focus:bg-primary/10 focus:text-foreground', S.colLabel, ci > 0 && '-ml-px')}
                                />
                            ))}
                        </div>
                    )}
                    {grid.map((rowUnits, ri) => {
                        // A pure aisle row → one thin walkway strip. Its label is usually blank
                        // (the smart defaults skip aisle lines) but a typed one still shows.
                        if (isStalls && isWalkwayRow(rowUnits)) {
                            const rl = labelValue(container.rowLabels, defRowLabels, ri);
                            return (
                                <div key={ri} className="flex gap-0 items-center">
                                    <div className="w-8 shrink-0 text-center text-[10px] font-semibold text-muted-foreground">{rl}</div>
                                    {/* Boxes overlap by 1px (-ml-px) so their borders merge into one grid
                                        line; the strip has to subtract those overlaps or it overhangs. */}
                                    <div className="h-4 my-0.5 rounded-sm bg-muted-foreground/10 border border-dashed border-muted-foreground/20"
                                        style={{ width: c * S.px - (c - 1) }} title="Aisle / walkway" />
                                </div>
                            );
                        }
                        return (
                            <React.Fragment key={ri}>
                            <div className={cn('flex gap-0', rotated ? 'items-start' : 'items-stretch')}>
                                {/* Row label (A,B,C… default, click to rename) — stalls only */}
                                {isStalls && (
                                    <LabelInput
                                        value={labelValue(container.rowLabels, defRowLabels, ri)}
                                        title="Row label — click to rename"
                                        onCommit={(val) => onSetLabel(container.id, 'rowLabels', ri, val)}
                                        className={cn('shrink-0 text-center text-[10px] font-semibold text-muted-foreground bg-transparent outline-none cursor-text rounded-sm border border-dashed border-muted-foreground/25 hover:border-primary hover:bg-primary/5 focus:border-primary focus:border-solid focus:bg-primary/10 focus:text-foreground', S.label, ri > 0 && '-mt-px')}
                                    />
                                )}
                                {rowUnits.map((unit, ci) => {
                                    const owner = unit.bookingId ? bookingById[unit.bookingId] : null;
                                    // Group outline: a border on each side where the neighbouring box
                                    // belongs to a different group (the group's boundary).
                                    const gid = isStalls && unit.bookingId ? groupIdByBooking[unit.bookingId] : null;
                                    let sides = null;
                                    if (gid) {
                                        const idx = ri * c + ci;
                                        sides = {
                                            top: gOf(idx - c) !== gid,
                                            bottom: gOf(idx + c) !== gid,
                                            left: ci === 0 || gOf(idx - 1) !== gid,
                                            right: ci === c - 1 || gOf(idx + 1) !== gid,
                                        };
                                    }
                                    const tilt = rotated ? rvTiltStyle(unit) : null;
                                    const cell = (
                                        <UnitCell key={unit.id} unit={unit}
                                            size={size}
                                            shape={shapeOf(unit)}
                                            unwind={tilt ? rvTiltDeg(unit) : 0}
                                            cellText={isStalls
                                                ? layerCell(layer, { unit, index: layerIndex })
                                                : (unit.bookingId ? { lines: [{ text: owner?.exhibitorName || 'Booked' }], num: unit.number, tone: 'booked' } : null)}
                                            color={unit.bookingId ? (colorByBooking[unit.bookingId] || '#2563eb') : undefined}
                                            ownerName={owner?.exhibitorName || 'Booked'}
                                            isSelectedOwner={!!selectedBookingId && unit.bookingId === selectedBookingId}
                                            spot={hoverIds && unit.bookingId ? (hoverIds.has(unit.bookingId) ? 'on' : 'dim') : null}
                                            flashing={!!(flashIds && unit.bookingId && flashIds.has(unit.bookingId))}
                                            flashKey={flashKey}
                                            partialNights={isStalls ? partialByStall?.[unit.id] : undefined}
                                            groupOutline={sides}
                                            groupColor={gid ? colorByGroup[gid] : undefined}
                                            groupName={gid ? groupById[gid]?.name : undefined}
                                            showGroupTag={!!(sides && sides.top && sides.left && size !== 'sm')}
                                            onClickUnit={onClickUnit} />
                                    );
                                    // A 45° / -45° spot is drawn tilted inside its own space.
                                    return tilt ? <div key={unit.id} className="shrink-0" style={tilt}>{cell}</div> : cell;
                                })}
                            </div>
                            {/* RV areas: a roadway strip between rows (set in the RV editor). */}
                            {!isStalls && ri < rowCount - 1 && (container.roadsAfter || []).includes(ri) && (
                                <div className="flex items-center">
                                    <div className="my-1 h-4 rounded-sm bg-amber-200/70 border border-amber-400/60 text-[9px] font-semibold uppercase tracking-wider text-amber-800 text-center leading-[14px]"
                                        style={{ width: rotated ? rotatedRoadWidth : c * S.px - (c - 1) }}>Roadway</div>
                                </div>
                            )}
                            </React.Fragment>
                        );
                    })}
                </div>
            </div>
            )}
        </div>
    );
};

// Shared with the read-only delivery map so both screens colour a group identically.
export { PALETTE, groupNameOf };
export default AssignBoard;
