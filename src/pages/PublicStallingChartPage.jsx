import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Loader2, Home, Car, ArrowLeft, MapPin, Search, X, ChevronDown, Minus, Plus } from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { gridCols, computeGridLabels, labelValue, cellAppearance } from '@/lib/barnGrid';
import { rvSpotsHaveRotation, normalizeRvRotation, rvTiltStyle, rvTiltDeg, rvRowCells, rvHasStacks } from '@/lib/rvAssignment';

// Read-only public stalling / RV chart — a simplified, wayfinding-focused view of
// the same grid the organizer builds in Assign Stalls. What each box shows (and
// whether this page exists at all) is entirely decided by the organizer's Publish
// Chart settings; this page never receives anything beyond stall #, exhibitor and
// trainer/group — see get_public_stalling_chart().

// Same palette family used on the admin board/printout, so a returning organizer
// recognizes the colors, though exact matching isn't essential here.
const PALETTE = [
    '#2563eb', '#e11d48', '#16a34a', '#f59e0b', '#7c3aed',
    '#0891b2', '#db2777', '#65a30d', '#ea580c', '#475569',
    '#0d9488', '#a21caf', '#ca8a04', '#4f46e5', '#92400e',
];

const ROOM_LABELS = { office: 'Office', feed: 'Feed', wash: 'Wash', tack: 'Tack' };

// Search helpers. Only stall #, exhibitor and trainer/group are searchable — the
// same fields this page already shows — so no private details can leak via search.
const unitMatches = (u, q) => {
    if (!q || (u.type || 'stall') !== 'stall') return false;
    return [u.number, u.exhibitor, u.trainer].some(v => v != null && String(v).toLowerCase().includes(q));
};
const countMatches = (units, q) => (units || []).filter(u => unitMatches(u, q)).length;

const UnitGrid = ({ name, units, layoutCols, stallCount, rowLabels, colLabels, colorByGroup, roadsAfter = [], Icon = Home, query = '', wholeMatch = false, open = true, onToggle, zoom = 100, countText = '' }) => {
    const searching = !!query && !wholeMatch;
    const cols = gridCols({ layoutCols, stallCount });
    // A spot stacked below / beside another is not part of the rows (see rvAssignment.js).
    const free = rvSpotsHaveRotation(units) || rvHasStacks(units);
    const cellRows = free ? rvRowCells(units, cols) : null;
    const rowCount = free ? cellRows.length : Math.ceil(units.length / cols);
    const { rowLabels: defRows, colLabels: defCols } = computeGridLabels(units, cols);
    // An RV area with a turned spot is drawn as free rows, like the organizer's editor: upright
    // 48x96 (one wide, two long), sideways 96x48, no gaps. Column labels are left out there (the columns no longer line up).
    // Areas with no turned spot keep the fixed grid below, unchanged.
    const freeBox = (u) => (normalizeRvRotation(u.rotation) === 90 ? 'h-12 w-24 shrink-0' : 'h-24 w-12 shrink-0');

    // One box of the chart. `box` is its size classes: the fixed grid uses 'h-14 w-full'; a
    // free-row chart (an area with rotated spots) gives each spot its own width and height.
    const renderCell = (unit, ci, box, unwind = 0) => {
                                    const type = unit.type || 'stall';
                                    if (unit.gap) return <div key={ci} className={box} aria-hidden="true" />;
                                    if (type === 'roadway') {
                                        return (
                                            <div key={ci} className={cn(box, "rounded-sm border border-amber-400/60 bg-amber-200/70 flex items-center justify-center text-[9px] uppercase font-semibold text-amber-800 font-mono")}>
                                                Road
                                            </div>
                                        );
                                    }
                                    if (type !== 'stall') {
                                        // Colour-coded Empty box: a block of colour with its word in the middle.
                                        const look = cellAppearance(unit);
                                        if (look) {
                                            return (
                                                <div
                                                    key={ci}
                                                    className={cn('relative', box, 'border', look.label && 'z-[1]')}
                                                    style={{ background: look.fill || undefined, borderColor: look.fill || undefined }}
                                                >
                                                    {look.label && (
                                                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center whitespace-nowrap text-[11px] font-semibold" style={{ color: look.ink || undefined }}>{look.label}</span>
                                                    )}
                                                </div>
                                            );
                                        }
                                        return (
                                            <div key={ci} className={cn(box, "rounded-sm border border-dashed border-muted-foreground/20 bg-muted/30 flex items-center justify-center text-[9px] uppercase text-muted-foreground/60 font-mono")}>
                                                {type === 'blocked' ? unit.number : (ROOM_LABELS[type] || '')}
                                            </div>
                                        );
                                    }
                                    const color = unit.taken ? (colorByGroup[unit.groupKey || unit.id] || '#2563eb') : null;
                                    const isHit = searching && unitMatches(unit, query);
                                    return (
                                        <div
                                            key={ci}
                                            title={`${unit.number}${unit.exhibitor ? ' · ' + unit.exhibitor : ''}${unit.trainer ? ' · ' + unit.trainer : ''}`}
                                            className={cn(
                                                box, 'rounded-sm border flex flex-col items-center justify-center overflow-hidden px-0.5 font-mono transition-opacity',
                                                searching && !isHit && 'opacity-25',
                                                isHit && 'ring-2 ring-offset-1 ring-yellow-400 z-10',
                                            )}
                                            style={color ? { background: color, borderColor: color, color: '#fff' } : { background: 'var(--background)' }}
                                        >
                                            {/* A tilted spot turns its text back the other way so it reads upright. */}
                                            <div className="flex flex-col items-center max-w-full" style={unwind ? { transform: `rotate(${-unwind}deg)` } : undefined}>
                                                {unit.trainer && <span className="text-[9px] font-semibold leading-tight truncate max-w-full">{unit.trainer}</span>}
                                                {unit.exhibitor && unit.exhibitor !== unit.trainer && (
                                                    <span className="text-[8px] opacity-90 leading-tight truncate max-w-full">{unit.exhibitor}</span>
                                                )}
                                                <span className="text-[8px] opacity-80 leading-tight">{unit.number}</span>
                                                {unit.amps && <span className="text-[8px] opacity-80 leading-tight">{unit.amps}A</span>}
                                            </div>
                                        </div>
                                    );
    };

    return (
        <Card className="bg-secondary border-border">
            <CardHeader className={cn(!open && 'py-3')}>
                <button type="button" onClick={onToggle} aria-expanded={open} className="w-full text-left">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <Icon className="h-4 w-4 text-primary" /> {name}
                        {countText && <span className="text-xs font-normal text-muted-foreground">{countText}</span>}
                        <ChevronDown className={cn('h-5 w-5 ml-auto text-muted-foreground transition-transform', open && 'rotate-180')} />
                    </CardTitle>
                </button>
            </CardHeader>
            {open && <CardContent>
                {free ? (
                <div className="overflow-x-auto">
                    <div className="inline-flex flex-col gap-0" style={zoom !== 100 ? { zoom: zoom / 100 } : undefined}>
                        {Array.from({ length: rowCount }, (_, ri) => (
                            <React.Fragment key={ri}>
                                <div className="flex items-start gap-0">
                                    <div className="w-7 shrink-0 flex items-center justify-center self-center text-[11px] font-semibold text-muted-foreground font-mono">
                                        {labelValue(rowLabels, defRows, ri)}
                                    </div>
                                    {cellRows[ri].map((group) => {
                                        const one = (unit) => {
                                            const cell = renderCell(unit, unit.id, freeBox(unit), rvTiltDeg(unit));
                                            const tilt = rvTiltStyle(unit);
                                            return tilt ? <div key={unit.id} className="shrink-0" style={tilt}>{cell}</div> : cell;
                                        };
                                        if (group.length === 1) return one(group[0]);
                                        const below = [group[0], ...group.slice(1).filter(x => x.stackDir !== 'beside')];
                                        const beside = group.slice(1).filter(x => x.stackDir === 'beside');
                                        return (
                                            <div key={group[0].id} className="flex items-start shrink-0">
                                                <div className="flex flex-col">{below.map(one)}</div>
                                                {beside.map(one)}
                                            </div>
                                        );
                                    })}
                                </div>
                                {ri < rowCount - 1 && roadsAfter.includes(ri) && (
                                    <div className="h-4 rounded-sm bg-amber-200/70 border border-amber-400/60 text-[9px] font-semibold uppercase tracking-wider text-amber-800 text-center leading-[14px]">
                                        Roadway
                                    </div>
                                )}
                            </React.Fragment>
                        ))}
                    </div>
                </div>
                ) : (
                <div className="overflow-x-auto">
                    <div className="inline-grid gap-1" style={{ ...(zoom !== 100 ? { zoom: zoom / 100 } : {}), gridTemplateColumns: `28px repeat(${cols}, minmax(52px, 1fr))` }}>
                        <div />
                        {Array.from({ length: cols }, (_, ci) => (
                            <div key={ci} className="text-center text-[11px] font-semibold text-muted-foreground font-mono">
                                {labelValue(colLabels, defCols, ci)}
                            </div>
                        ))}
                        {Array.from({ length: rowCount }, (_, ri) => (
                            <React.Fragment key={ri}>
                                <div className="flex items-center justify-center text-[11px] font-semibold text-muted-foreground font-mono">
                                    {labelValue(rowLabels, defRows, ri)}
                                </div>
                                {Array.from({ length: cols }, (_, ci) => {
                                    const unit = units[ri * cols + ci];
                                    if (!unit) return <div key={ci} />;
                                    return renderCell(unit, ci, 'h-14 w-full');
                                })}
                                {/* RV areas: a roadway strip between rows. */}
                                {ri < rowCount - 1 && roadsAfter.includes(ri) && (
                                    <div style={{ gridColumn: '1 / -1' }}
                                        className="h-4 rounded-sm bg-amber-200/70 border border-amber-400/60 text-[9px] font-semibold uppercase tracking-wider text-amber-800 text-center leading-[14px]">
                                        Roadway
                                    </div>
                                )}
                            </React.Fragment>
                        ))}
                    </div>
                </div>
                )}
            </CardContent>}
        </Card>
    );
};

// Same pill toggle the organizer uses in Assign Stalls, so switching between
// Stalls and RV / Camping feels familiar to a returning organizer too.
const ViewToggle = ({ view, onChange }) => (
    <div className="inline-flex rounded-full border bg-muted p-0.5">
        {[{ id: 'stalls', label: 'Stalls', Icon: Home }, { id: 'rv', label: 'RV / Camping', Icon: Car }].map(v => (
            <button key={v.id} type="button" onClick={() => onChange(v.id)}
                className={cn('flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium transition-colors',
                    view === v.id ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground')}>
                <v.Icon className="h-4 w-4" /> {v.label}
            </button>
        ))}
    </div>
);

const PublicStallingChartPage = () => {
    const { showId } = useParams();
    const [data, setData] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState('');
    const [view, setView] = useState('stalls');
    const [search, setSearch] = useState('');
    const [zoom, setZoom] = useState(100);
    const [openIds, setOpenIds] = useState([]);
    const toggleId = (id) => setOpenIds(o => o.includes(id) ? o.filter(x => x !== id) : [...o, id]);
    const query = search.trim().toLowerCase();

    useEffect(() => {
        const load = async () => {
            setIsLoading(true);
            try {
                const { data: chart, error: err } = await supabase.rpc('get_public_stalling_chart', { p_show_id: showId });
                if (err) throw err;
                setData(chart);
            } catch (e) {
                setError(e.message || 'Could not load the stalling chart.');
            } finally {
                setIsLoading(false);
            }
        };
        if (showId) load();
    }, [showId]);

    // One color per group (trainer / exhibitor), stable across barns and RV areas.
    const colorByGroup = useMemo(() => {
        const keys = [];
        const collect = (units) => (units || []).forEach(u => {
            const k = u.groupKey || u.id;
            if (u.taken && k && !keys.includes(k)) keys.push(k);
        });
        (data?.barns || []).forEach(b => collect(b.stalls));
        (data?.rvAreas || []).forEach(a => collect(a.spots));
        const map = {};
        keys.forEach((k, i) => { map[k] = PALETTE[i % PALETTE.length]; });
        return map;
    }, [data]);

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        );
    }

    if (error || !data?.enabled) {
        return (
            <div className="min-h-screen flex items-center justify-center px-4">
                <div className="text-center space-y-3">
                    <MapPin className="h-8 w-8 mx-auto text-muted-foreground" />
                    <p className="text-muted-foreground">{error || 'This show has not published a stalling chart yet.'}</p>
                    <Button asChild variant="outline"><Link to={`/event-detail/${showId}`}><ArrowLeft className="h-4 w-4 mr-2" /> Back to event</Link></Button>
                </div>
            </div>
        );
    }

    const hasBarns = (data.barns || []).length > 0;
    const rvAreasWithSpots = (data.rvAreas || []).filter(a => (a.spots || []).length > 0);
    const hasRv = rvAreasWithSpots.length > 0;
    // Only worth switching views when there's actually both to switch between.
    const showToggle = hasBarns && hasRv;
    const activeView = showToggle ? view : (hasRv && !hasBarns ? 'rv' : 'stalls');

    // Search: a barn / RV area whose NAME matches shows in full; otherwise a card
    // shows only if it holds a matching stall number, exhibitor or trainer.
    const nameHit = (n) => !!query && String(n || '').toLowerCase().includes(query);
    const barnsShown = (data.barns || []).filter(b => !query || nameHit(b.name) || countMatches(b.stalls, query) > 0);
    const rvShown = rvAreasWithSpots.filter(a => !query || nameHit(a.name) || countMatches(a.spots, query) > 0);
    const stallHitCount = (data.barns || []).reduce((n, b) => n + (nameHit(b.name) ? 0 : countMatches(b.stalls, query)), 0);
    const rvHitCount = rvAreasWithSpots.reduce((n, a) => n + (nameHit(a.name) ? 0 : countMatches(a.spots, query)), 0);
    const shownCount = activeView === 'rv' ? rvShown.length : barnsShown.length;
    const hitCount = activeView === 'rv' ? rvHitCount : stallHitCount;
    const otherHits = activeView === 'rv'
        ? (stallHitCount + (data.barns || []).filter(b => nameHit(b.name)).length)
        : (rvHitCount + rvAreasWithSpots.filter(a => nameHit(a.name)).length);

    return (
        <div className="min-h-screen py-10 px-4 sm:px-6">
            <div className="max-w-5xl mx-auto space-y-6">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div>
                        <Button asChild variant="ghost" size="sm" className="mb-2 -ml-2">
                            <Link to={`/event-detail/${showId}`}><ArrowLeft className="h-4 w-4 mr-1.5" /> Back to event</Link>
                        </Button>
                        <h1 className="text-2xl font-bold">{data.showName} — Stalling Chart</h1>
                        {(hasBarns || hasRv) && (
                            <p className="text-sm text-muted-foreground">
                                {activeView === 'rv' ? 'Find your RV / camping spot below.' : 'Find your stall below.'}
                            </p>
                        )}
                        {/* Each count is only sent when the organizer turned it on. */}
                        {activeView === 'rv' && data.inventory?.rvTotal != null && (
                            <p className="text-sm font-medium mt-1">{`${data.inventory.rvTaken} of ${data.inventory.rvTotal} RV spots booked`}</p>
                        )}
                        {activeView === 'stalls' && data.inventory?.stallsTotal != null && (
                            <p className="text-sm font-medium mt-1">{`${data.inventory.stallsTaken} of ${data.inventory.stallsTotal} stalls booked`}</p>
                        )}
                    </div>
                    {showToggle && <ViewToggle view={view} onChange={setView} />}
                </div>

                {!hasBarns && !hasRv && (
                    <p className="text-muted-foreground">Nothing to show yet.</p>
                )}

                {(hasBarns || hasRv) && (
                    <div className="space-y-1.5">
                        <div className="relative max-w-md">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                            <input
                                type="text"
                                value={search}
                                onChange={e => setSearch(e.target.value)}
                                placeholder={activeView === 'rv' ? 'Search RV area, spot # or name…' : 'Search barn, stall # or name…'}
                                aria-label="Search the chart"
                                className="w-full h-10 rounded-md border bg-background pl-9 pr-9 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                            />
                            {search && (
                                <button type="button" onClick={() => setSearch('')} aria-label="Clear search"
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        {query && (
                            <p className="text-sm text-muted-foreground">
                                {shownCount === 0
                                    ? `No matches here${otherHits > 0 ? ` — but there are matches in ${activeView === 'rv' ? 'Stalls' : 'RV / Camping'}. Switch the view above.` : '.'}`
                                    : `${hitCount > 0 ? `${hitCount} match${hitCount === 1 ? '' : 'es'} highlighted` : 'Showing matching area'} · ${shownCount} ${activeView === 'rv' ? 'RV area' : 'barn'}${shownCount === 1 ? '' : 's'}`}
                            </p>
                        )}
                    </div>
                )}

                {(hasBarns || hasRv) && (() => {
                    const list = activeView === 'rv' ? rvShown : barnsShown;
                    return (
                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-muted-foreground">Size</span>
                                <Button type="button" variant="outline" size="icon" className="h-7 w-7" disabled={zoom <= 40} onClick={() => setZoom(z => Math.max(40, z - 10))} aria-label="Smaller boxes"><Minus className="h-3.5 w-3.5" /></Button>
                                <input type="range" min={40} max={200} step={5} value={zoom} onChange={e => setZoom(Number(e.target.value))} aria-label="Box size" className="w-32 sm:w-48 accent-primary" />
                                <Button type="button" variant="outline" size="icon" className="h-7 w-7" disabled={zoom >= 200} onClick={() => setZoom(z => Math.min(200, z + 10))} aria-label="Bigger boxes"><Plus className="h-3.5 w-3.5" /></Button>
                                <span className="text-xs font-mono w-10">{zoom}%</span>
                                <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" disabled={zoom === 100} onClick={() => setZoom(100)}>100%</Button>
                            </div>
                            {list.length > 1 && (
                                <div className="flex items-center gap-1 ml-auto">
                                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setOpenIds(list.map(x => x.id))}>Open all</Button>
                                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => setOpenIds([])}>Close all</Button>
                                </div>
                            )}
                        </div>
                    );
                })()}

                {activeView === 'stalls' && barnsShown.map(barn => (
                    <motion.div key={barn.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                        <UnitGrid
                            query={query}
                            wholeMatch={nameHit(barn.name)}
                            name={barn.name}
                            zoom={zoom}
                            open={!!query || barnsShown.length === 1 || openIds.includes(barn.id)}
                            onToggle={() => toggleId(barn.id)}
                            units={barn.stalls || []}
                            layoutCols={barn.layoutCols}
                            stallCount={barn.stallCount}
                            rowLabels={barn.rowLabels}
                            colLabels={barn.colLabels}
                            colorByGroup={colorByGroup}
                        />
                    </motion.div>
                ))}

                {activeView === 'rv' && rvShown.map(area => (
                    <motion.div key={area.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
                        <UnitGrid
                            query={query}
                            wholeMatch={nameHit(area.name)}
                            name={area.name}
                            zoom={zoom}
                            open={!!query || rvShown.length === 1 || openIds.includes(area.id)}
                            onToggle={() => toggleId(area.id)}
                            units={area.spots || []}
                            layoutCols={area.layoutPerRow || Math.min(Math.max(1, area.spotCount || 1), 10)}
                            stallCount={area.spotCount}
                            roadsAfter={area.roadsAfter || []}
                            rowLabels={area.rowLabels}
                            colLabels={area.colLabels}
                            colorByGroup={colorByGroup}
                            Icon={Car}
                        />
                    </motion.div>
                ))}
            </div>
        </div>
    );
};

export default PublicStallingChartPage;
