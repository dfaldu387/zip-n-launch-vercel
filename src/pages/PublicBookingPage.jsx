import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import { format, differenceInCalendarDays, parseISO } from 'date-fns';
import {
    Loader2, Home, Car, Warehouse, ShoppingCart, Calendar,
    User, Mail, Phone, MessageSquare, CheckCircle2, ArrowLeft, ArrowRight,
    Plus, Minus, Info, PartyPopper, Copy, Hash, Lock, CalendarClock,
} from 'lucide-react';

import Navigation from '@/components/Navigation';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/components/ui/use-toast';

const Divider = () => <div className="h-px bg-border my-2" />;
import { supabase } from '@/lib/supabaseClient';
import { startStallCheckout } from '@/lib/housingCheckout';
import {
    buildExtraStallFeeItems, buildBarnStallOptionItems, flatRateForBarn, stallsByBarnFromSelection,
    groupBarnsForBooking, allocatePooledStalls, ALL_BARNS_GROUP_ID,
} from '@/lib/extraStallFees';
import {
    buildRvAreaOptionItems, flatRateForRvArea, rvsByAreaFromSelection,
    groupRvAreasForBooking, allocatePooledRvSpots, ALL_RV_GROUP_ID,
    expandPublicRvInventory,
} from '@/lib/extraRvFees';
import { nightsInRange, formatNightDates } from '@/lib/stallNights';

// ───────────────────────── Helpers ─────────────────────────

const calcNights = (arrival, departure) => {
    if (!arrival || !departure) return 0;
    try {
        const diff = differenceInCalendarDays(parseISO(departure), parseISO(arrival));
        return Math.max(diff, 1);
    } catch {
        return 0;
    }
};

const money = (n) => `$${(Number(n) || 0).toFixed(2)}`;

const HOOKUP_LABELS = {
    full: 'Full Hookup',
    partial: 'Partial Hookup',
    electric_only: 'Electric Only',
    dry_camping: 'Dry Camping',
    day_parking: 'Day Parking',
};

const POWER_LABELS = {
    '50amp': '50 Amp',
    '30amp': '30 Amp',
    '30_50amp': '30/50 Amp',
    '35amp': '35 Amp',
    '25amp': '25 Amp',
    'none': 'No Power',
};

// ───────────────────────── Quantity Stepper ─────────────────────────

// A plain "type a number" field, not just +/- clicks — Robert: "eight stalls,
// you'll need forty bags... maybe we could type a number in here." Keeps a
// local draft string so clearing the field to type a fresh number doesn't
// immediately snap to 0 mid-keystroke; the typed value is clamped to
// [min, max] on blur/Enter, same limits the +/- buttons already respect.
const QtyStepper = ({ value, onChange, max, min = 0 }) => {
    const [draft, setDraft] = useState(String(value));
    useEffect(() => { setDraft(String(value)); }, [value]);

    const commit = (raw) => {
        const n = parseInt(raw, 10);
        const clamped = Number.isNaN(n) ? min : Math.min(max ?? Infinity, Math.max(min, n));
        setDraft(String(clamped));
        if (clamped !== value) onChange(clamped);
    };

    return (
        <div className="flex items-center gap-2">
            <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 shrink-0"
                disabled={value <= min}
                onClick={() => onChange(Math.max(min, value - 1))}
            >
                <Minus className="h-3.5 w-3.5" />
            </Button>
            <Input
                type="number"
                inputMode="numeric"
                min={min}
                max={max ?? undefined}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={(e) => commit(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); commit(e.currentTarget.value); e.currentTarget.blur(); }
                }}
                className="w-14 h-8 text-center text-sm font-semibold tabular-nums px-1"
            />
            <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-8 w-8 shrink-0"
                disabled={max != null && value >= max}
                onClick={() => onChange(Math.min(max ?? Infinity, value + 1))}
            >
                <Plus className="h-3.5 w-3.5" />
            </Button>
        </div>
    );
};

// ───────────────────────── Step 1: Select Items ─────────────────────────

const Step1_SelectItems = ({ inventory, selection, setSelection, bookWindow }) => {
    const { barns, rvAreas, supportSpaces, supplies, extraStallFees, extraRvFees } = inventory;
    const showNights = useMemo(() => nightsInRange(bookWindow?.start, bookWindow?.end), [bookWindow?.start, bookWindow?.end]);

    // Barns with no fee of their own combine into one "All Barns" row with
    // combined availability — see groupBarnsForBooking. Booking/pricing code
    // still only ever sees real barn ids; this is a display-layer grouping.
    const { individual: individualBarns, pooledGroup } = useMemo(
        () => groupBarnsForBooking(barns, extraStallFees),
        [barns, extraStallFees]
    );
    const displayBarns = pooledGroup ? [...individualBarns, pooledGroup] : individualBarns;

    // Same pooling for RV areas — "if we did all our V-areas, this becomes 20".
    const { individual: individualRvAreas, pooledGroup: pooledRvGroup } = useMemo(
        () => groupRvAreasForBooking(rvAreas, extraRvFees),
        [rvAreas, extraRvFees]
    );
    const displayRvAreas = pooledRvGroup ? [...individualRvAreas, pooledRvGroup] : individualRvAreas;

    const updateQty = (key, qty) => {
        setSelection(prev => ({ ...prev, [key]: qty }));
    };

    // Which nights a barn's stalls are needed for — defaults to every night of
    // the show's move-in/move-out window (same total as before this picker
    // existed) until the exhibitor unchecks one.
    const toggleBarnNight = (barnId, date) => {
        setSelection(prev => {
            const current = prev.barnNights?.[barnId] || showNights;
            const next = current.includes(date)
                ? current.filter(d => d !== date)
                : [...current, date].sort();
            return { ...prev, barnNights: { ...(prev.barnNights || {}), [barnId]: next } };
        });
    };

    // rvOptions[rvId] is an array, one entry per RV spot booked in that area —
    // Robert's RV video: multiple spots need multiple Length/Plate lines.
    const updateRvUnitFields = (rvId, index, fields) => {
        setSelection(prev => {
            const units = [...(prev.rvOptions?.[rvId] || [])];
            units[index] = { ...(units[index] || {}), ...fields };
            return { ...prev, rvOptions: { ...(prev.rvOptions || {}), [rvId]: units } };
        });
    };

    // Same night picker as barns, for an RV area priced Per Night — "the same
    // exact logic applies to a dropdown" per Robert's RV video.
    const toggleRvNight = (rvId, date) => {
        setSelection(prev => {
            const current = prev.rvNights?.[rvId] || showNights;
            const next = current.includes(date)
                ? current.filter(d => d !== date)
                : [...current, date].sort();
            return { ...prev, rvNights: { ...(prev.rvNights || {}), [rvId]: next } };
        });
    };

    return (
        <div className="space-y-6">
            {/* Stalls */}
            {barns.length > 0 && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <Home className="h-5 w-5 text-primary" /> Horse Stalls
                        </CardTitle>
                        <CardDescription>Select how many of each stall type you need.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {displayBarns.map(barn => {
                            // total already excludes aisle/room/empty/blocked boxes.
                            const totalStalls = Number(barn.total) || 0;
                            const available = Math.max(totalStalls - (Number(barn.taken) || 0), 0);
                            const soldOut = totalStalls > 0 && available === 0;
                            // The pooled "All Barns" row's qty is the sum across whichever
                            // real member barns currently hold its stalls.
                            const flatQty = barn.members
                                ? barn.members.reduce((s, m) => s + (Number(selection.stalls?.[m.id]?.flat) || 0), 0)
                                : (Number(selection.stalls?.[barn.id]?.flat) || 0);
                            const nightQty = barn.members
                                ? barn.members.reduce((s, m) => s + (Number(selection.stalls?.[m.id]?.night) || 0), 0)
                                : (Number(selection.stalls?.[barn.id]?.night) || 0);
                            const flatRate = flatRateForBarn(barn.id, extraStallFees);
                            const nightlyRate = Number(barn.pricePerNight) || 0;
                            const hasNightly = nightlyRate > 0;
                            const hasFlat = flatRate > 0;
                            const selectedNights = selection.barnNights?.[barn.id] || showNights;
                            // Only barns priced Per Night need "which nights" — a Flat fee
                            // charges the same no matter how many nights are ticked.
                            const showNightPicker = nightQty > 0 && hasNightly && showNights.length > 1;
                            // A barn can override the show's move-in/move-out window; falls
                            // back to it when the barn uses the default (Robert: "people know
                            // exactly what they're booking").
                            const barnStart = barn.moveInDate || bookWindow?.start;
                            const barnEnd = barn.moveOutDate || bookWindow?.end;

                            // Flat Fee and Nightly Fee are independent purchases that can both
                            // apply to the same barn (e.g. 3 stalls at the flat rate plus 1
                            // more stall by the night) — each option keeps its own qty, capped
                            // so the two together never exceed the barn's real availability
                            // (see the `max` props below).
                            const updateOptionQty = (kind, v) => setSelection(prev => {
                                const stalls = { ...(prev.stalls || {}) };
                                const otherKind = kind === 'flat' ? 'night' : 'flat';
                                if (barn.members) {
                                    // Preserve each member's existing allocation of the OTHER
                                    // kind, and reserve it so this kind's reallocation can't
                                    // double-book the same physical stalls.
                                    const otherByMember = {};
                                    for (const m of barn.members) {
                                        const otherVal = stalls[m.id]?.[otherKind];
                                        if (otherVal) otherByMember[m.id] = otherVal;
                                    }
                                    for (const m of barn.members) {
                                        if (otherByMember[m.id]) stalls[m.id] = { [otherKind]: otherByMember[m.id] };
                                        else delete stalls[m.id];
                                    }
                                    if (v > 0) {
                                        const allocation = allocatePooledStalls(barn.members, v, otherByMember);
                                        for (const [id, q] of Object.entries(allocation)) {
                                            stalls[id] = { ...(stalls[id] || {}), [kind]: q };
                                        }
                                    }
                                } else {
                                    const otherVal = stalls[barn.id]?.[otherKind];
                                    const next = {};
                                    if (otherVal) next[otherKind] = otherVal;
                                    if (v > 0) next[kind] = v;
                                    if (Object.keys(next).length > 0) stalls[barn.id] = next;
                                    else delete stalls[barn.id];
                                }
                                return { ...prev, stalls };
                            });

                            return (
                                <div key={barn.id} className="p-3 border rounded-lg space-y-3">
                                    <div>
                                        <p className="font-semibold text-sm">{barn.name}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {soldOut ? 'Sold out' : `${available} of ${totalStalls} available`}
                                            {barn.stallSize && ` · ${barn.stallSize}`}
                                        </p>
                                        {barnStart && barnEnd && (
                                            <p className="text-xs text-muted-foreground">
                                                {format(parseISO(barnStart), 'MMM d')} – {format(parseISO(barnEnd), 'MMM d, yyyy')}
                                            </p>
                                        )}
                                    </div>
                                    {!hasFlat && !hasNightly && (
                                        <p className="text-xs text-muted-foreground">Not priced yet.</p>
                                    )}
                                    <div className="grid sm:grid-cols-2 gap-2">
                                        {hasFlat && (
                                            <div className="p-2.5 border rounded-md space-y-2">
                                                <Badge variant="secondary" className="text-[10px]">Flat Fee Option</Badge>
                                                <div className="flex items-center justify-between gap-2">
                                                    <div>
                                                        <p className="text-sm font-medium">{barn.name} – Flat Fee</p>
                                                        <p className="text-xs text-muted-foreground">{money(flatRate)} flat · {available} of {totalStalls} available</p>
                                                    </div>
                                                    <QtyStepper
                                                        value={flatQty}
                                                        max={Math.max(0, available - nightQty)}
                                                        onChange={(v) => updateOptionQty('flat', v)}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                        {hasNightly && (
                                            <div className="p-2.5 border rounded-md space-y-2">
                                                <Badge variant="secondary" className="text-[10px]">Nightly Fee Option</Badge>
                                                <div className="flex items-center justify-between gap-2">
                                                    <div>
                                                        <p className="text-sm font-medium">{barn.name} – Nightly Fee</p>
                                                        <p className="text-xs text-muted-foreground">{money(nightlyRate)}/night · {available} of {totalStalls} available</p>
                                                    </div>
                                                    <QtyStepper
                                                        value={nightQty}
                                                        max={Math.max(0, available - flatQty)}
                                                        onChange={(v) => updateOptionQty('night', v)}
                                                    />
                                                </div>
                                                {showNightPicker && (
                                                    <div className="pt-2 border-t">
                                                        <p className="text-xs text-muted-foreground mb-1.5">Which nights do you need {nightQty} stall{nightQty !== 1 ? 's' : ''} in {barn.name}?</p>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {showNights.map(date => {
                                                                const checked = selectedNights.includes(date);
                                                                return (
                                                                    <button
                                                                        key={date}
                                                                        type="button"
                                                                        onClick={() => toggleBarnNight(barn.id, date)}
                                                                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${checked
                                                                            ? 'bg-primary text-primary-foreground border-primary'
                                                                            : 'bg-background text-muted-foreground border-input hover:bg-muted'}`}
                                                                    >
                                                                        {format(parseISO(date), 'MMM d')}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                        <p className="text-xs text-muted-foreground mt-1.5">
                                                            {selectedNights.length === 0
                                                                ? 'Select at least one night.'
                                                                : `${nightQty} stall${nightQty !== 1 ? 's' : ''} × ${selectedNights.length} night${selectedNights.length !== 1 ? 's' : ''} = ${money(nightQty * selectedNights.length * nightlyRate)}`}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </CardContent>
                </Card>
            )}

            {/* RV Spots */}
            {rvAreas.length > 0 && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <Car className="h-5 w-5 text-cyan-600" /> RV Spots
                        </CardTitle>
                        <CardDescription>Camp on-site during the show.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {displayRvAreas.map(rv => {
                            const total = Number(rv.total) || 0;
                            const available = Math.max(total - (Number(rv.taken) || 0), 0);
                            const soldOut = total > 0 && available === 0;
                            // The pooled "All RV Areas" row's qty is the sum across whichever
                            // real member areas currently hold its spots.
                            const flatQty = rv.members
                                ? rv.members.reduce((s, m) => s + (Number(selection.rvs?.[m.id]?.flat) || 0), 0)
                                : (Number(selection.rvs?.[rv.id]?.flat) || 0);
                            const nightQty = rv.members
                                ? rv.members.reduce((s, m) => s + (Number(selection.rvs?.[m.id]?.night) || 0), 0)
                                : (Number(selection.rvs?.[rv.id]?.night) || 0);
                            const qty = flatQty + nightQty;
                            const flatRate = flatRateForRvArea(rv.id, extraRvFees);
                            const nightlyRate = Number(rv.pricePerNight) || 0;
                            const hasNightly = nightlyRate > 0;
                            const hasFlat = flatRate > 0;
                            // One Length/Plate line per RV spot booked — Robert: "if we're getting
                            // multiple RV spots... this needs to multiply out" so staff know each
                            // RV's length before assigning it to a spot.
                            const rvUnits = selection.rvOptions?.[rv.id] || [];
                            const selectedRvNights = selection.rvNights?.[rv.id] || showNights;
                            // Only Per Night RV areas need "which nights" — Flat charges the
                            // same no matter how many nights are ticked.
                            const showRvNightPicker = nightQty > 0 && hasNightly && showNights.length > 1;

                            // Flat Fee and Nightly Fee are independent purchases that can both
                            // apply to the same area — mirrors barns' updateOptionQty above.
                            const updateRvOptionQty = (kind, v) => setSelection(prev => {
                                const rvs = { ...(prev.rvs || {}) };
                                const otherKind = kind === 'flat' ? 'night' : 'flat';
                                if (rv.members) {
                                    const otherByMember = {};
                                    for (const m of rv.members) {
                                        const otherVal = rvs[m.id]?.[otherKind];
                                        if (otherVal) otherByMember[m.id] = otherVal;
                                    }
                                    for (const m of rv.members) {
                                        if (otherByMember[m.id]) rvs[m.id] = { [otherKind]: otherByMember[m.id] };
                                        else delete rvs[m.id];
                                    }
                                    if (v > 0) {
                                        const allocation = allocatePooledRvSpots(rv.members, v, otherByMember);
                                        for (const [id, q] of Object.entries(allocation)) {
                                            rvs[id] = { ...(rvs[id] || {}), [kind]: q };
                                        }
                                    }
                                } else {
                                    const otherVal = rvs[rv.id]?.[otherKind];
                                    const next = {};
                                    if (otherVal) next[otherKind] = otherVal;
                                    if (v > 0) next[kind] = v;
                                    if (Object.keys(next).length > 0) rvs[rv.id] = next;
                                    else delete rvs[rv.id];
                                }
                                return { ...prev, rvs };
                            });

                            return (
                                <div key={rv.id} className={`p-3 border rounded-lg space-y-2 ${rv.isOverflow ? 'border-amber-400 bg-amber-50/50 dark:bg-amber-900/10' : ''}`}>
                                    <div>
                                        <p className="font-semibold text-sm flex items-center gap-2">
                                            {rv.name}
                                            {rv.isOverflow && (
                                                <Badge className="bg-amber-500 text-white text-[10px]">Overflow</Badge>
                                            )}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {soldOut ? 'Sold out' : `${available} of ${total} available`}
                                            {!rv.members && <> · {HOOKUP_LABELS[rv.hookupType] || rv.hookupType} · {POWER_LABELS[rv.powerType] || rv.powerType}</>}
                                            {rv.maxLength > 0 && <> · Max {rv.maxLength}ft</>}
                                        </p>
                                        {bookWindow?.start && bookWindow?.end && (
                                            <p className="text-xs text-muted-foreground">
                                                {format(parseISO(bookWindow.start), 'MMM d')} – {format(parseISO(bookWindow.end), 'MMM d, yyyy')}
                                            </p>
                                        )}
                                        {!rv.members && (
                                            <div className="flex gap-1 mt-1 flex-wrap">
                                                {rv.hasWater && <Badge variant="secondary" className="text-xs">Water</Badge>}
                                                {rv.hasSewer && <Badge variant="secondary" className="text-xs">Sewer</Badge>}
                                                {rv.hasWifi && <Badge variant="secondary" className="text-xs">Wi-Fi</Badge>}
                                            </div>
                                        )}
                                    </div>
                                    {!hasFlat && !hasNightly && (
                                        <p className="text-xs text-muted-foreground">Not priced yet.</p>
                                    )}
                                    <div className="grid sm:grid-cols-2 gap-2">
                                        {hasFlat && (
                                            <div className="p-2.5 border rounded-md space-y-2">
                                                <Badge variant="secondary" className="text-[10px]">Flat Fee Option</Badge>
                                                <div className="flex items-center justify-between gap-2">
                                                    <div>
                                                        <p className="text-sm font-medium">{rv.name} – Flat Fee</p>
                                                        <p className="text-xs text-muted-foreground">{money(flatRate)} flat · {available} of {total} available</p>
                                                    </div>
                                                    <QtyStepper
                                                        value={flatQty}
                                                        max={Math.max(0, available - nightQty)}
                                                        onChange={(v) => updateRvOptionQty('flat', v)}
                                                    />
                                                </div>
                                            </div>
                                        )}
                                        {hasNightly && (
                                            <div className="p-2.5 border rounded-md space-y-2">
                                                <Badge variant="secondary" className="text-[10px]">Nightly Fee Option</Badge>
                                                <div className="flex items-center justify-between gap-2">
                                                    <div>
                                                        <p className="text-sm font-medium">{rv.name} – Nightly Fee</p>
                                                        <p className="text-xs text-muted-foreground">{money(nightlyRate)}/night · {available} of {total} available</p>
                                                    </div>
                                                    <QtyStepper
                                                        value={nightQty}
                                                        max={Math.max(0, available - flatQty)}
                                                        onChange={(v) => updateRvOptionQty('night', v)}
                                                    />
                                                </div>
                                                {showRvNightPicker && (
                                                    <div className="pt-2 border-t">
                                                        <p className="text-xs text-muted-foreground mb-1.5">Which nights do you need {nightQty} spot{nightQty !== 1 ? 's' : ''} in {rv.name}?</p>
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {showNights.map(date => {
                                                                const checked = selectedRvNights.includes(date);
                                                                return (
                                                                    <button
                                                                        key={date}
                                                                        type="button"
                                                                        onClick={() => toggleRvNight(rv.id, date)}
                                                                        className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${checked
                                                                            ? 'bg-primary text-primary-foreground border-primary'
                                                                            : 'bg-background text-muted-foreground border-input hover:bg-muted'}`}
                                                                    >
                                                                        {format(parseISO(date), 'MMM d')}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                        <p className="text-xs text-muted-foreground mt-1.5">
                                                            {selectedRvNights.length === 0
                                                                ? 'Select at least one night.'
                                                                : `${nightQty} spot${nightQty !== 1 ? 's' : ''} × ${selectedRvNights.length} night${selectedRvNights.length !== 1 ? 's' : ''} = ${money(nightQty * selectedRvNights.length * nightlyRate)}`}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    {qty > 0 && (
                                        <div className="space-y-2 pt-2 border-t">
                                            {Array.from({ length: qty }).map((_, i) => {
                                                const unitLen = Number(rvUnits[i]?.length || 0);
                                                const unitExceeded = rv.maxLength > 0 && unitLen > 0 && unitLen > rv.maxLength;
                                                return (
                                                    <div key={i} className="grid grid-cols-2 gap-2">
                                                        {qty > 1 && (
                                                            <p className="col-span-2 text-[10px] font-medium text-muted-foreground">RV #{i + 1}</p>
                                                        )}
                                                        <div>
                                                            <Label className="text-xs">
                                                                RV Length (ft){rv.maxLength > 0 && ` · max ${rv.maxLength}`}
                                                            </Label>
                                                            <Input
                                                                type="number"
                                                                min={0}
                                                                value={rvUnits[i]?.length || ''}
                                                                onChange={(e) => updateRvUnitFields(rv.id, i, { length: e.target.value })}
                                                                className={`h-8 text-xs ${unitExceeded ? 'border-red-500 focus-visible:ring-red-500' : ''}`}
                                                                placeholder="e.g., 32"
                                                            />
                                                            {unitExceeded && (
                                                                <p className="text-[10px] text-red-600 mt-1">
                                                                    Your RV is longer than this area allows.
                                                                </p>
                                                            )}
                                                        </div>
                                                        <div>
                                                            <Label className="text-xs">License Plate</Label>
                                                            <Input
                                                                value={rvUnits[i]?.plate || ''}
                                                                onChange={(e) => updateRvUnitFields(rv.id, i, { plate: e.target.value })}
                                                                className="h-8 text-xs"
                                                                placeholder="ABC-1234"
                                                            />
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </CardContent>
                </Card>
            )}

            {/* Support Spaces (Tack Stalls, Wash Racks, etc.) */}
            {supportSpaces.length > 0 && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <Warehouse className="h-5 w-5 text-indigo-600" /> Tack Stalls & Support Spaces
                        </CardTitle>
                        <CardDescription>Storage, wash racks, equipment zones, and more.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {supportSpaces.map(space => {
                            const total = Number(space.total) || 0;
                            const available = Math.max(total - (Number(space.taken) || 0), 0);
                            const soldOut = total > 0 && available === 0;
                            const qty = selection.support?.[space.id] || 0;
                            return (
                                <div key={space.id} className="flex items-center justify-between p-3 border rounded-lg">
                                    <div className="flex-1">
                                        <p className="font-semibold text-sm">{space.name}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {money(space.pricePerNight)}/night ·{' '}
                                            {soldOut ? 'Sold out' : `${available} of ${total} available`}
                                            {space.size && ` · ${space.size}`}
                                        </p>
                                    </div>
                                    <QtyStepper
                                        value={qty}
                                        max={available}
                                        onChange={(v) => setSelection(prev => ({
                                            ...prev,
                                            support: { ...(prev.support || {}), [space.id]: v },
                                        }))}
                                    />
                                </div>
                            );
                        })}
                    </CardContent>
                </Card>
            )}

            {/* Supplies (Hay, Shavings, etc.) */}
            {supplies.length > 0 && (
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="flex items-center gap-2 text-lg">
                            <ShoppingCart className="h-5 w-5 text-amber-600" /> Add-Ons & Supplies
                        </CardTitle>
                        <CardDescription>Optional one-time purchases, ready when you arrive. You can also order these during the show.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                        {supplies.map(item => {
                            const key = item.id || item.name;
                            const qty = selection.supplies?.[key] || 0;
                            // Remaining = stock on hand − already sold. stockQty of 0 means "no limit".
                            const limited = item.stockQty > 0;
                            const remaining = limited ? Math.max(item.stockQty - (Number(item.sold) || 0), 0) : undefined;
                            const soldOut = limited && remaining === 0;
                            return (
                                <div key={key} className="flex items-center justify-between p-3 border rounded-lg">
                                    <div className="flex-1">
                                        <p className="font-semibold text-sm">{item.name}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {money(item.price)} per {item.unit}
                                            {limited && ` · ${soldOut ? 'Sold out' : `${remaining} of ${item.stockQty} available`}`}
                                        </p>
                                    </div>
                                    <QtyStepper
                                        value={qty}
                                        max={remaining}
                                        onChange={(v) => setSelection(prev => ({
                                            ...prev,
                                            supplies: { ...(prev.supplies || {}), [key]: v },
                                        }))}
                                    />
                                </div>
                            );
                        })}
                    </CardContent>
                </Card>
            )}

            {barns.length === 0 && rvAreas.length === 0 && supportSpaces.length === 0 && supplies.length === 0 && (
                <div className="text-center py-12 text-muted-foreground">
                    <Info className="h-10 w-10 mx-auto mb-3 opacity-50" />
                    <p>This show is not currently accepting reservations.</p>
                    <p className="text-xs mt-2">Check back later or contact the show organizer.</p>
                </div>
            )}
        </div>
    );
};

// ───────────────────────── Step 2: Dates & Contact ─────────────────────────

const Step2_Details = ({ details, setDetails, showWindow, bookWindow = {} }) => {
    // Hard limits for what an exhibitor may pick (move-in / move-out window).
    const minDate = bookWindow.start || showWindow.start || '';
    const maxDate = bookWindow.end || showWindow.end || '';
    return (
        <div className="space-y-6">
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <Calendar className="h-5 w-5 text-primary" /> Dates
                    </CardTitle>
                    {showWindow.start && (
                        <CardDescription>
                            Show runs {format(parseISO(showWindow.start), 'MMM d')} – {showWindow.end ? format(parseISO(showWindow.end), 'MMM d, yyyy') : ''}
                        </CardDescription>
                    )}
                    {minDate && (
                        <CardDescription className="font-medium text-primary">
                            Move-in {format(parseISO(minDate), 'MMM d')}{maxDate ? ` – move-out ${format(parseISO(maxDate), 'MMM d, yyyy')}` : ''} — please book within these dates.
                        </CardDescription>
                    )}
                </CardHeader>
                <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <Label>Arrival Date *</Label>
                        <Input
                            type="date"
                            value={details.arrivalDate}
                            min={minDate || undefined}
                            max={maxDate || undefined}
                            onChange={(e) => setDetails(d => ({ ...d, arrivalDate: e.target.value }))}
                        />
                    </div>
                    <div>
                        <Label>Departure Date *</Label>
                        <Input
                            type="date"
                            value={details.departureDate}
                            min={details.arrivalDate || minDate || undefined}
                            max={maxDate || undefined}
                            onChange={(e) => setDetails(d => ({ ...d, departureDate: e.target.value }))}
                        />
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <User className="h-5 w-5 text-primary" /> Contact Information
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-6">
                    {/* ---- Exhibitor (required) ---- */}
                    <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-primary mb-3">Exhibitor</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <Label>Exhibitor Name *</Label>
                                <Input
                                    value={details.exhibitorName}
                                    onChange={(e) => setDetails(d => ({ ...d, exhibitorName: e.target.value }))}
                                    placeholder="John Smith"
                                />
                            </div>
                            <div className="hidden md:block" />
                            <div>
                                <Label>Exhibitor Email *</Label>
                                <div className="relative">
                                    <Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        type="email"
                                        value={details.email}
                                        onChange={(e) => setDetails(d => ({ ...d, email: e.target.value }))}
                                        placeholder="you@example.com"
                                        className="pl-9"
                                    />
                                </div>
                            </div>
                            <div>
                                <Label>Exhibitor Phone *</Label>
                                <div className="relative">
                                    <Phone className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        type="tel"
                                        value={details.phone}
                                        onChange={(e) => setDetails(d => ({ ...d, phone: e.target.value }))}
                                        placeholder="(555) 555-1234"
                                        className="pl-9"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* ---- Trainer / Ranch / Group (optional) ---- */}
                    <div className="border-t border-border pt-5">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1">
                            Trainer / Ranch / Group
                        </p>
                        <p className="text-xs text-muted-foreground mb-3">Optional — helps us group your stalls together.</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <Label>Trainer / Ranch / Group Name</Label>
                                <Input
                                    value={details.trainerName}
                                    onChange={(e) => setDetails(d => ({ ...d, trainerName: e.target.value }))}
                                    placeholder="e.g., Smith Performance Horses"
                                />
                            </div>
                            <div className="hidden md:block" />
                            <div>
                                <Label>Trainer Email</Label>
                                <div className="relative">
                                    <Mail className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        type="email"
                                        value={details.trainerEmail}
                                        onChange={(e) => setDetails(d => ({ ...d, trainerEmail: e.target.value }))}
                                        placeholder="trainer@example.com"
                                        className="pl-9"
                                    />
                                </div>
                            </div>
                            <div>
                                <Label>Trainer Phone</Label>
                                <div className="relative">
                                    <Phone className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                    <Input
                                        type="tel"
                                        value={details.trainerPhone}
                                        onChange={(e) => setDetails(d => ({ ...d, trainerPhone: e.target.value }))}
                                        placeholder="(555) 555-1234"
                                        className="pl-9"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* ---- Horses ---- */}
                    <div className="border-t border-border pt-5 space-y-3">
                        <div className="max-w-[200px]">
                            <Label>Number of Horses <span className="text-destructive">*</span></Label>
                            <Input
                                type="number"
                                min={1}
                                max={50}
                                required
                                placeholder="e.g., 2"
                                value={details.horseCount || ''}
                                onChange={(e) => {
                                    const n = Math.max(0, Math.min(50, parseInt(e.target.value) || 0));
                                    setDetails(d => {
                                        // Trim any names beyond the new count so removed lines don't linger.
                                        const names = [...(d.horseNames || [])];
                                        names.length = n;
                                        return { ...d, horseCount: n, horseNames: Array.from(names, s => s || '') };
                                    });
                                }}
                            />
                            <p className="text-xs text-muted-foreground mt-1">Stalls booked ≠ horses — tell us how many horses you're bringing.</p>
                        </div>
                        {details.horseCount > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {Array.from({ length: details.horseCount }).map((_, i) => {
                                    const names = details.horseNames || [];
                                    return (
                                        <div key={i}>
                                            <Label className="text-xs">Horse {i + 1} name</Label>
                                            <Input
                                                value={names[i] || ''}
                                                onChange={(e) => setDetails(d => {
                                                    // Keep names as a list so typed spaces (even at the end) are preserved.
                                                    const arr = [...(d.horseNames || [])];
                                                    while (arr.length <= i) arr.push('');
                                                    arr[i] = e.target.value;
                                                    return { ...d, horseNames: arr };
                                                })}
                                                placeholder={`e.g., ${['Dixie', 'Blaze', 'Apollo', 'Scout', 'Willow'][i % 5]}`}
                                            />
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <MessageSquare className="h-5 w-5 text-primary" /> Preferences
                    </CardTitle>
                    <CardDescription>Tell us about stall placement, group with other exhibitors, special needs, etc.</CardDescription>
                </CardHeader>
                <CardContent>
                    <Textarea
                        value={details.preferences}
                        onChange={(e) => setDetails(d => ({ ...d, preferences: e.target.value }))}
                        placeholder="e.g., 'Please place near arena', 'Group with John Smith's barn', 'Need shaded RV spot'"
                        className="min-h-[100px]"
                    />
                </CardContent>
            </Card>
        </div>
    );
};

// ───────────────────────── Step 3: Review & Pay ─────────────────────────

const Step3_Review = ({ orderSummary, details, onSubmit, isSubmitting }) => {
    const { lineItems, subtotal, nights } = orderSummary;

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle>Review Your Reservation</CardTitle>
                    <CardDescription>
                        {nights > 0 ? `${nights} night${nights !== 1 ? 's' : ''}` : 'No dates selected'}
                        {details.arrivalDate && details.departureDate &&
                            ` · ${format(parseISO(details.arrivalDate), 'MMM d')} – ${format(parseISO(details.departureDate), 'MMM d, yyyy')}`
                        }
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                    {lineItems.length === 0 && (
                        <p className="text-sm text-muted-foreground py-4 text-center">No items selected.</p>
                    )}
                    {lineItems.map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between text-sm py-2 border-b last:border-0">
                            <div className="flex-1">
                                <p className="font-medium">{item.name}</p>
                                <p className="text-xs text-muted-foreground">{item.detail}</p>
                                {item.nightDates?.length > 0 && (
                                    <p className="text-xs text-muted-foreground">Nights: {formatNightDates(item.nightDates)}</p>
                                )}
                            </div>
                            <p className="font-semibold tabular-nums">{money(item.amount)}</p>
                        </div>
                    ))}
                    <Divider />
                    <div className="flex items-center justify-between text-lg font-bold">
                        <span>Total</span>
                        <span className="tabular-nums">{money(subtotal)}</span>
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader className="pb-3">
                    <CardTitle className="text-base">Contact Summary</CardTitle>
                </CardHeader>
                <CardContent className="text-sm space-y-1">
                    <p><span className="text-muted-foreground">Exhibitor:</span> {details.exhibitorName || '—'}</p>
                    <p><span className="text-muted-foreground">Email:</span> {details.email || '—'}</p>
                    <p><span className="text-muted-foreground">Phone:</span> {details.phone || '—'}</p>
                    {(details.trainerName || details.trainerEmail || details.trainerPhone) && (
                        <div className="pt-2 border-t mt-2 space-y-1">
                            {details.trainerName && <p><span className="text-muted-foreground">Trainer/Group:</span> {details.trainerName}</p>}
                            {details.trainerEmail && <p><span className="text-muted-foreground">Trainer Email:</span> {details.trainerEmail}</p>}
                            {details.trainerPhone && <p><span className="text-muted-foreground">Trainer Phone:</span> {details.trainerPhone}</p>}
                        </div>
                    )}
                    {details.horseNames.some(n => n.trim()) && <p><span className="text-muted-foreground">Horses:</span> {details.horseNames.map(n => n.trim()).filter(Boolean).join(', ')}</p>}
                    {details.preferences && (
                        <p className="pt-2 border-t mt-2">
                            <span className="text-muted-foreground">Preferences:</span> {details.preferences}
                        </p>
                    )}
                </CardContent>
            </Card>

            <Button
                size="lg"
                className="w-full"
                onClick={onSubmit}
                disabled={isSubmitting || lineItems.length === 0 || !details.exhibitorName || !details.email || !details.phone || !details.arrivalDate || !details.departureDate}
            >
                {isSubmitting ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Submitting...</>
                ) : (
                    <>Submit Reservation · {money(subtotal)}</>
                )}
            </Button>
            <p className="text-xs text-center text-muted-foreground">
                The show organizer will contact you to arrange payment and confirm your stalls.
            </p>
        </div>
    );
};

// ───────────────────────── Main Page ─────────────────────────

const PublicBookingPage = () => {
    const { showId } = useParams();
    const navigate = useNavigate();
    const { toast } = useToast();

    const [show, setShow] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [step, setStep] = useState(1);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [confirmation, setConfirmation] = useState(null);

    const [selection, setSelection] = useState({
        stalls: {},
        rvs: {},
        rvOptions: {},
        support: {},
        supplies: {},
    });

    const [details, setDetails] = useState({
        arrivalDate: '',
        departureDate: '',
        exhibitorName: '',
        email: '',
        phone: '',
        trainerName: '',
        trainerEmail: '',
        trainerPhone: '',
        horseCount: 0, // required — exhibitor must enter it (shown empty)
        horseNames: [],
        preferences: '',
    });

    // Load show.
    //
    // This page used to fetch the whole projects row. Because it needs to know
    // what is already taken, that meant every exhibitor's booking — name, email,
    // phone, private notes, amount paid — was sent to an anonymous browser, along
    // with the show's fees, staff and schedule. Confirmed on production. The RPC
    // returns inventory, prices and the taken counts, and nothing else.
    useEffect(() => {
        const loadShow = async () => {
            setIsLoading(true);
            try {
                const { data, error } = await supabase.rpc('get_public_show', { p_show_id: showId });
                if (error) throw error;
                if (!data) throw new Error('This show could not be found.');
                setShow(data);

                // Pre-fill arrival/departure. The move-in/move-out window
                // (bookWindow) is what exhibitors must actually book within —
                // it can differ from the show's competition dates (showWindow)
                // — so it takes priority; fall back to showWindow when the
                // organizer hasn't set a separate move-in/move-out window.
                const start = data?.bookWindow?.start || data?.showWindow?.start;
                const end = data?.bookWindow?.end || data?.showWindow?.end;
                if (start) {
                    setDetails(d => ({
                        ...d,
                        arrivalDate: d.arrivalDate || start,
                        departureDate: d.departureDate || end || start,
                    }));
                }
            } catch (err) {
                toast({ title: 'Show not found', description: err.message, variant: 'destructive' });
            } finally {
                setIsLoading(false);
            }
        };
        if (showId) loadShow();
    }, [showId, toast]);

    // How this show sells stalls online: 'at_booking' (pre-pay now) or 'invoice_after'.
    const billingMode = show?.billingMode || 'invoice_after';

    // Returning from Stripe (success_url carries ?session_id=…) → show the paid
    // confirmation. The webhook has already marked the booking paid server-side; here
    // we just restore the booking we stashed before redirecting and clean the URL.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        if (!params.get('session_id')) return;
        try {
            const stashed = sessionStorage.getItem('pendingStallBooking');
            if (stashed) {
                const b = JSON.parse(stashed);
                setConfirmation({ ...b, paid: true });
                sessionStorage.removeItem('pendingStallBooking');
            } else {
                setConfirmation({ paid: true, bookingShortId: '', payload: {} });
            }
        } catch { /* ignore */ }
        // Strip the query so a refresh doesn't re-trigger this.
        window.history.replaceState({}, '', window.location.pathname);
    }, []);

    // Inventory, with each item carrying its own total and how much is taken.
    //
    // Availability used to be worked out here in the browser, from the raw
    // bookings array — which is why the whole show record had to be downloaded.
    // The same maths now runs inside get_public_show(): stalls taken = stalls
    // pinned to a live booking + stalls a live booking paid for but has not been
    // given yet; RV, support and supplies = quantity ordered on live bookings.
    // Cancelled bookings never count.
    const inventory = useMemo(() => {
        const inv = show?.inventory || {};
        // An RV area with 2+ camping types is sold type by type (one row per type,
        // its own price and spots left); other areas pass through unchanged.
        const rv = expandPublicRvInventory(inv.rvAreas || [], inv.extraRvFees || []);
        return {
            barns: inv.barns || [],
            rvAreas: rv.rvAreas,
            supportSpaces: inv.supportSpaces || [],
            supplies: inv.supplies || [],
            // Circuit / flat fees that aren't tied to one barn (see public_show_inventory).
            extraStallFees: inv.extraStallFees || [],
            extraRvFees: rv.extraRvFees,
        };
    }, [show]);

    const showWindow = useMemo(() => ({
        start: show?.showWindow?.start || '',
        end: show?.showWindow?.end || '',
    }), [show]);

    // Booking is only open when the organizer has set the housing module to
    // "published". Draft = still building, Locked = closed — both block booking.
    const housingStatus = show?.housingStatus || 'draft';

    // Hard move-in / move-out limits set by the organizer in Housing → Inventory.
    // Exhibitors can't book arrival/departure outside this window. Falls back to the
    // show's competition dates when the organizer hasn't set a move-in/out window.
    const bookWindow = useMemo(() => ({
        start: show?.bookWindow?.start || showWindow.start || '',
        end: show?.bookWindow?.end || showWindow.end || '',
    }), [show, showWindow]);

    // A show that is already over cannot be booked. There was no date check at all
    // here: an organizer who left a finished show published kept taking reservations
    // and payments for dates in the past, and the arrival/departure pickers offered
    // nothing but past dates. Compared as yyyy-MM-dd strings, which is date-correct
    // and free of timezone drift.
    const hasEnded = useMemo(() => {
        const lastDay = bookWindow.end || showWindow.end;
        if (!lastDay) return false;
        return lastDay < new Date().toISOString().slice(0, 10);
    }, [bookWindow.end, showWindow.end]);

    const isOpenForBooking = housingStatus === 'published' && !hasEnded;

    const orderSummary = useMemo(() => {
        const nights = calcNights(details.arrivalDate, details.departureDate);
        const items = [];
        let subtotal = 0;

        const stallsByBarn = stallsByBarnFromSelection(selection);
        // A barn priced Per Night can be booked for fewer nights than the full
        // stay (task 4's night picker) — only barns the exhibitor has actually
        // touched carry an override; everything else still uses the global
        // `nights` from the arrival/departure dates below. A night pick made
        // against the pooled "All Barns" row is stored under the synthetic
        // group id, so it's expanded back onto whichever real barns absorbed
        // the pooled quantity (see groupBarnsForBooking / allocatePooledStalls).
        const { pooledGroup } = groupBarnsForBooking(inventory.barns, inventory.extraStallFees);
        const nightsByBarn = {};
        const nightDatesByBarn = {};
        for (const [key, dates] of Object.entries(selection.barnNights || {})) {
            if (key === ALL_BARNS_GROUP_ID && pooledGroup) {
                for (const memberId of Object.keys(stallsByBarn)) {
                    if (pooledGroup.members.some(m => m.id === memberId)) {
                        nightsByBarn[memberId] = dates.length;
                        nightDatesByBarn[memberId] = dates;
                    }
                }
            } else {
                nightsByBarn[key] = dates.length;
                nightDatesByBarn[key] = dates;
            }
        }
        const barnStalls = buildBarnStallOptionItems({
            barns: inventory.barns,
            stallSelection: selection.stalls || {},
            extraStallFees: inventory.extraStallFees,
            nights,
            nightsByBarn,
            nightDatesByBarn,
        });
        // Display only: a member of the pooled "All Barns" group shows as "All
        // Barns" to the exhibitor, matching the Select Items row they actually
        // picked. `refId` is left pointing at the REAL barn — stall
        // auto-assignment (stallAssignment.js) and admin analytics key off it
        // to know which physical barn to place the stall in.
        for (const item of barnStalls.items) {
            if (pooledGroup?.members.some(m => m.id === item.refId)) {
                item.name = `All Barns – ${item.feeType === 'flat' ? 'Flat Fee' : 'Nightly Fee'} × ${item.qty}`;
            }
        }
        items.push(...barnStalls.items);
        subtotal += barnStalls.subtotal;

        // Circuit / late-entry / other facility-wide fees that aren't tied to one
        // barn. Priced at booking time from the fee's own Unit Type, right after
        // the stall lines. Per-Night fees are excluded — they're already folded
        // into barn.pricePerNight above. Flat fees are excluded too — a barn with
        // one is charged its flat rate directly in the stall line above (see
        // buildBarnStallOptionItems), so charging either again here would double-bill.
        const extras = buildExtraStallFeeItems({
            extraStallFees: inventory.extraStallFees,
            stallsByBarn,
            nights,
            horseCount: Number(details.horseCount) || 0,
            excludeUnitTypes: ['per_night', 'flat'],
        });
        items.push(...extras.items);
        subtotal += extras.subtotal;

        const rvsByArea = rvsByAreaFromSelection(selection);
        // Same per-area night picker as barns — see the barn nightsByBarn block
        // above for why the pooled key gets expanded onto real member areas.
        const { pooledGroup: pooledRvGroup } = groupRvAreasForBooking(inventory.rvAreas, inventory.extraRvFees);
        const nightsByArea = {};
        const nightDatesByArea = {};
        for (const [key, dates] of Object.entries(selection.rvNights || {})) {
            if (key === ALL_RV_GROUP_ID && pooledRvGroup) {
                for (const memberId of Object.keys(rvsByArea)) {
                    if (pooledRvGroup.members.some(m => m.id === memberId)) {
                        nightsByArea[memberId] = dates.length;
                        nightDatesByArea[memberId] = dates;
                    }
                }
            } else {
                nightsByArea[key] = dates.length;
                nightDatesByArea[key] = dates;
            }
        }
        const rvAreaItems = buildRvAreaOptionItems({
            rvAreas: inventory.rvAreas,
            rvSelection: selection.rvs || {},
            extraRvFees: inventory.extraRvFees,
            nights,
            nightsByArea,
            nightDatesByArea,
        });
        for (const item of rvAreaItems.items) {
            item.options = selection.rvOptions?.[item.refId] || [];
            // Display only: a member of the pooled "All RV Areas" group shows as
            // that, matching the Select Items row actually picked — `refId` is
            // left pointing at the REAL area for assignment/analytics.
            if (pooledRvGroup?.members.some(m => m.id === item.refId)) {
                item.name = `All RV Areas – ${item.feeType === 'flat' ? 'Flat Fee' : 'Nightly Fee'} × ${item.qty}`;
            }
        }
        items.push(...rvAreaItems.items);
        subtotal += rvAreaItems.subtotal;

        for (const space of inventory.supportSpaces) {
            const qty = selection.support?.[space.id] || 0;
            if (qty > 0) {
                const amount = qty * (space.pricePerNight || 0) * nights;
                subtotal += amount;
                items.push({
                    type: 'support',
                    refId: space.id,
                    name: `${space.name} × ${qty}`,
                    detail: `${money(space.pricePerNight)}/night × ${nights} night${nights !== 1 ? 's' : ''} × ${qty}`,
                    qty,
                    nights,
                    unitPrice: space.pricePerNight || 0,
                    amount,
                });
            }
        }

        for (const supply of inventory.supplies) {
            const key = supply.id || supply.name;
            const qty = selection.supplies?.[key] || 0;
            if (qty > 0) {
                const amount = qty * (supply.price || 0);
                subtotal += amount;
                items.push({
                    type: 'supply',
                    refId: key,
                    name: `${supply.name} × ${qty}`,
                    detail: `${money(supply.price)} per ${supply.unit || 'unit'} × ${qty}`,
                    qty,
                    unitPrice: supply.price || 0,
                    amount,
                });
            }
        }

        // If this show has chosen "customer pays the processing fee," add the
        // estimated Stripe card fee as its own line — an estimate only, shown
        // so the total here matches what's actually charged at checkout.
        // stalls-create-checkout / stalls-create-invoice apply the same
        // STRIPE_PCT/STRIPE_FLAT_CENTS formula server-side, authoritatively.
        if (show?.processingFeeMode === 'customer' && subtotal > 0) {
            const subtotalCents = Math.round(subtotal * 100);
            const grossedCents = Math.ceil((subtotalCents + 30) / (1 - 0.029));
            const feeAmount = (grossedCents - subtotalCents) / 100;
            items.push({
                type: 'fee',
                refId: 'processing-fee',
                name: 'Card processing fee (estimated)',
                detail: 'Charged by Stripe, not EquiPatterns or the show.',
                qty: 1,
                unitPrice: feeAmount,
                amount: feeAmount,
            });
            subtotal += feeAmount;
        }

        return { lineItems: items, subtotal, nights };
    }, [inventory, selection, details.arrivalDate, details.departureDate, details.horseCount, show?.processingFeeMode]);

    const hasSelection = orderSummary.lineItems.length > 0;

    // Any selected RV area where any booked RV's length exceeds the maxLength?
    const lengthViolation = useMemo(() => {
        const rvsByArea = rvsByAreaFromSelection(selection);
        for (const rv of inventory.rvAreas) {
            const qty = rvsByArea[rv.id] || 0;
            if (qty === 0 || !(rv.maxLength > 0)) continue;
            for (const unit of selection.rvOptions?.[rv.id] || []) {
                const len = Number(unit?.length || 0);
                if (len > 0 && len > rv.maxLength) {
                    return { rvName: rv.name, len, max: rv.maxLength };
                }
            }
        }
        return null;
    }, [inventory.rvAreas, selection]);

    const validateStep = () => {
        if (step === 1) {
            if (!hasSelection) {
                toast({ title: 'Select at least one item', description: 'Add a stall, RV, or supply to continue.', variant: 'destructive' });
                return false;
            }
            if (lengthViolation) {
                toast({
                    title: 'RV too long for selected area',
                    description: `${lengthViolation.rvName} only fits RVs up to ${lengthViolation.max}ft. Your RV is ${lengthViolation.len}ft.`,
                    variant: 'destructive',
                });
                return false;
            }
            // Only the Nightly Fee option needs "which nights" — a Flat Fee
            // purchase charges the same no matter how many nights are ticked.
            const { pooledGroup } = groupBarnsForBooking(inventory.barns, inventory.extraStallFees);
            const pooledNightQty = pooledGroup
                ? pooledGroup.members.reduce((s, m) => s + (Number(selection.stalls?.[m.id]?.night) || 0), 0)
                : 0;
            if (pooledNightQty > 0 && (selection.barnNights?.[ALL_BARNS_GROUP_ID]?.length === 0)) {
                toast({ title: 'Select at least one night', description: 'Pick which nights you need All Barns for.', variant: 'destructive' });
                return false;
            }
            for (const barn of inventory.barns) {
                if (pooledGroup?.members.some(m => m.id === barn.id)) continue; // validated above as the pooled row
                const nightQty = Number(selection.stalls?.[barn.id]?.night) || 0;
                if (nightQty > 0 && (selection.barnNights?.[barn.id]?.length === 0)) {
                    toast({ title: 'Select at least one night', description: `Pick which nights you need ${barn.name} for.`, variant: 'destructive' });
                    return false;
                }
            }
            const { pooledGroup: pooledRvGroup } = groupRvAreasForBooking(inventory.rvAreas, inventory.extraRvFees);
            const pooledRvNightQty = pooledRvGroup
                ? pooledRvGroup.members.reduce((s, m) => s + (Number(selection.rvs?.[m.id]?.night) || 0), 0)
                : 0;
            if (pooledRvNightQty > 0 && (selection.rvNights?.[ALL_RV_GROUP_ID]?.length === 0)) {
                toast({ title: 'Select at least one night', description: 'Pick which nights you need All RV Areas for.', variant: 'destructive' });
                return false;
            }
            for (const rv of inventory.rvAreas) {
                if (pooledRvGroup?.members.some(m => m.id === rv.id)) continue; // validated above as the pooled row
                const nightQty = Number(selection.rvs?.[rv.id]?.night) || 0;
                if (nightQty > 0 && (selection.rvNights?.[rv.id]?.length === 0)) {
                    toast({ title: 'Select at least one night', description: `Pick which nights you need ${rv.name} for.`, variant: 'destructive' });
                    return false;
                }
            }
        }
        if (step === 2) {
            if (!details.arrivalDate || !details.departureDate) {
                toast({ title: 'Dates required', variant: 'destructive' });
                return false;
            }
            if (orderSummary.nights <= 0) {
                toast({ title: 'Departure must be after arrival', variant: 'destructive' });
                return false;
            }
            // Enforce the organizer's move-in / move-out window (hard limit).
            if (bookWindow.start && details.arrivalDate < bookWindow.start) {
                toast({ title: 'Arrival too early', description: `Move-in starts ${format(parseISO(bookWindow.start), 'MMM d, yyyy')}.`, variant: 'destructive' });
                return false;
            }
            if (bookWindow.end && details.departureDate > bookWindow.end) {
                toast({ title: 'Departure too late', description: `Move-out is by ${format(parseISO(bookWindow.end), 'MMM d, yyyy')}.`, variant: 'destructive' });
                return false;
            }
            if (!details.exhibitorName || !details.email || !details.phone) {
                toast({ title: 'Please complete required fields', variant: 'destructive' });
                return false;
            }
            if (!(Number(details.horseCount) >= 1)) {
                toast({ title: 'Number of horses required', description: 'Tell us how many horses you are bringing. Horse names are optional.', variant: 'destructive' });
                return false;
            }
        }
        return true;
    };

    const handleSubmit = async () => {
        setIsSubmitting(true);
        try {
            const horseList = (details.horseNames || [])
                .map(s => s.trim()).filter(Boolean);

            // The processing-fee line in orderSummary is a display-only estimate —
            // real bookings/totals never include it. It isn't a stall/RV/supply
            // item, isn't owed to the show, and the server independently applies
            // its own version of this fee at checkout time (stalls-create-checkout
            // / stalls-create-invoice); persisting it here would double it.
            const bookableItems = orderSummary.lineItems.filter(item => item.type !== 'fee');
            const bookableSubtotal = bookableItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

            // Map to a shape that's also compatible with the existing admin BookingRow
            // (which reads exhibitorName, horseName, trainerName, nights, status)
            const bookingPayload = {
                exhibitorName: details.exhibitorName,
                email: details.email,
                phone: details.phone,
                trainerName: details.trainerName || '',
                trainerEmail: details.trainerEmail || '',
                trainerPhone: details.trainerPhone || '',
                horseName: horseList[0] || '',
                horseNames: horseList,
                horseCount: details.horseCount || horseList.length,
                arrivalDate: details.arrivalDate,
                departureDate: details.departureDate,
                nights: orderSummary.nights,
                items: bookableItems,
                // Per-RV Length/Plate, keyed the same way the picker captured it
                // (pooled "All RV Areas" id or a real area id) — kept at the
                // booking level since a pooled selection can't be attributed to
                // one real area's line item.
                rvOptions: selection.rvOptions || {},
                preferences: details.preferences || '',
                amount: bookableSubtotal,
                totalAmount: bookableSubtotal,
                stallId: '',
                notes: details.preferences || '',
                status: 'pending',
                paymentStatus: 'unpaid',
            };

            const { data, error } = await supabase.rpc('append_public_booking', {
                p_project_id: showId,
                p_booking: bookingPayload,
            });

            if (error) throw error;

            const conf = {
                bookingId: data,
                bookingShortId: String(data || '').slice(0, 8).toUpperCase(),
                payload: bookingPayload,
            };

            // Fire-and-forget confirmation email to the exhibitor — the function
            // re-reads the booking itself (get_public_booking) rather than trusting
            // this request, so it's safe to fire before knowing whether Stripe is
            // about to redirect the browser away.
            supabase.functions.invoke('send-booking-confirmation', {
                body: { bookingId: data },
            }).catch(err => console.error('send-booking-confirmation failed:', err));

            // Reference email to the show's Pre-show Stalls / RV contacts. Never blocks the booking.
            supabase.functions.invoke('send-booking-reference', {
                body: { bookingId: data },
            }).catch(err => console.error('send-booking-reference failed:', err));

            // Bill-at-booking → send them straight to Stripe to pre-pay. Stash the
            // booking so we can show a paid confirmation when they return. If checkout
            // can't start, fall back to the normal (unpaid) confirmation below.
            if (billingMode === 'at_booking' && orderSummary.subtotal > 0) {
                try {
                    sessionStorage.setItem('pendingStallBooking', JSON.stringify(conf));
                    await startStallCheckout({
                        showId,
                        bookingId: data,
                        customerEmail: details.email,
                    });
                    return; // browser is redirecting to Stripe
                } catch (payErr) {
                    sessionStorage.removeItem('pendingStallBooking');
                    toast({
                        title: 'Could not open payment',
                        description: `${payErr.message}. Your reservation is saved — you can pay from the confirmation.`,
                        variant: 'destructive',
                    });
                    setConfirmation({ ...conf, payFailed: true });
                    return;
                }
            }

            setConfirmation(conf);
        } catch (err) {
            toast({
                title: 'Could not save reservation',
                description: err.message || 'Please try again.',
                variant: 'destructive',
            });
        } finally {
            setIsSubmitting(false);
        }
    };

    const copyBookingRef = async () => {
        if (!confirmation?.bookingShortId) return;
        try {
            await navigator.clipboard.writeText(confirmation.bookingShortId);
            toast({ title: 'Copied!', description: 'Booking reference copied.' });
        } catch {
            toast({ title: 'Copy failed', variant: 'destructive' });
        }
    };

    if (isLoading) {
        return (
            <div className="min-h-screen bg-background flex items-center justify-center">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    if (confirmation) {
        // The stored booking total never includes the card fee (see handleSubmit),
        // but a customer-pays-fee show charges it on top at checkout. Add the same
        // estimate here so the receipt matches the amount actually charged.
        const baseTotal = Number(confirmation.payload?.totalAmount) || 0;
        let receiptFee = 0;
        if (show?.processingFeeMode === 'customer' && baseTotal > 0
            && (confirmation.paid || billingMode === 'at_booking')) {
            const baseCents = Math.round(baseTotal * 100);
            receiptFee = (Math.ceil((baseCents + 30) / (1 - 0.029)) - baseCents) / 100;
        }
        const receiptTotal = baseTotal + receiptFee;

        return (
            <>
                <Helmet>
                    <title>Reservation Confirmed - {show?.name}</title>
                </Helmet>
                <div className="min-h-screen bg-background">
                    <Navigation />
                    <main className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
                        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
                            <Card className="border-2 border-emerald-500">
                                <CardHeader className="text-center pb-4">
                                    <div className="mx-auto h-16 w-16 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center mb-3">
                                        {confirmation.paid
                                            ? <CheckCircle2 className="h-8 w-8 text-emerald-600" />
                                            : <PartyPopper className="h-8 w-8 text-emerald-600" />}
                                    </div>
                                    <CardTitle className="text-2xl">
                                        {confirmation.paid ? 'Payment Received!' : 'Reservation Received!'}
                                    </CardTitle>
                                    <CardDescription>
                                        {confirmation.paid ? (
                                            <>Thank you{confirmation.payload?.exhibitorName ? `, ${confirmation.payload.exhibitorName}` : ''}. Your reservation for <strong>{show?.name}</strong> is confirmed and <strong>paid</strong>.</>
                                        ) : (
                                            <>Thank you, {confirmation.payload?.exhibitorName}. Your reservation for <strong>{show?.name}</strong> has been recorded.</>
                                        )}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="space-y-5">
                                    {/* Payment status / pay-now */}
                                    {confirmation.paid ? (
                                        <div className="rounded-lg border border-emerald-500 bg-emerald-500/10 p-3 text-sm font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                                            <CheckCircle2 className="h-4 w-4" /> Paid in full — {money(receiptTotal)}
                                        </div>
                                    ) : billingMode === 'at_booking' ? (
                                        <div className="rounded-lg border border-amber-400 bg-amber-500/10 p-3 space-y-2">
                                            <p className="text-sm font-medium text-amber-700 dark:text-amber-300">
                                                {confirmation.payFailed ? 'Payment didn’t start — your spot is held. Pay now to confirm it.' : 'Payment required to confirm your reservation.'}
                                            </p>
                                            <Button
                                                className="w-full"
                                                onClick={async () => {
                                                    try {
                                                        sessionStorage.setItem('pendingStallBooking', JSON.stringify(confirmation));
                                                        await startStallCheckout({ showId, bookingId: confirmation.bookingId, customerEmail: confirmation.payload?.email });
                                                    } catch (e) {
                                                        sessionStorage.removeItem('pendingStallBooking');
                                                        toast({ title: 'Could not open payment', description: e.message, variant: 'destructive' });
                                                    }
                                                }}
                                            >
                                                Pay {money(receiptTotal)} now
                                            </Button>
                                        </div>
                                    ) : (
                                        <div className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
                                            The organizer will confirm your reservation and send an invoice for payment.
                                        </div>
                                    )}

                                    {confirmation.bookingShortId && (
                                    <div className="bg-muted/50 rounded-lg p-4 flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-muted-foreground uppercase font-semibold mb-1 flex items-center gap-1">
                                                <Hash className="h-3 w-3" /> Booking Reference
                                            </p>
                                            <p className="text-2xl font-mono font-bold tracking-wider">{confirmation.bookingShortId}</p>
                                        </div>
                                        <Button variant="outline" size="sm" onClick={copyBookingRef}>
                                            <Copy className="h-3.5 w-3.5 mr-1" /> Copy
                                        </Button>
                                    </div>
                                    )}

                                    {confirmation.payload?.arrivalDate && (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                                        <div>
                                            <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Dates</p>
                                            <p>
                                                {format(parseISO(confirmation.payload.arrivalDate), 'MMM d')} – {format(parseISO(confirmation.payload.departureDate), 'MMM d, yyyy')}
                                                <span className="text-muted-foreground"> · {confirmation.payload.nights} night{confirmation.payload.nights !== 1 ? 's' : ''}</span>
                                            </p>
                                        </div>
                                        <div>
                                            <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Total</p>
                                            <p className="text-lg font-bold">{money(receiptTotal)}</p>
                                        </div>
                                        <div>
                                            <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Email</p>
                                            <p>{confirmation.payload.email}</p>
                                        </div>
                                        <div>
                                            <p className="text-xs font-semibold text-muted-foreground uppercase mb-1">Phone</p>
                                            <p>{confirmation.payload.phone}</p>
                                        </div>
                                    </div>
                                    )}

                                    {(confirmation.payload?.items || []).length > 0 && (
                                    <div>
                                        <p className="text-xs font-semibold text-muted-foreground uppercase mb-2">Items Reserved</p>
                                        <div className="space-y-1 text-sm border rounded-md divide-y">
                                            {confirmation.payload.items.map((it, i) => (
                                                <div key={i} className="flex justify-between p-2">
                                                    <span>
                                                        {it.name}
                                                        {it.nightDates?.length > 0 && (
                                                            <span className="block text-xs text-muted-foreground">Nights: {formatNightDates(it.nightDates)}</span>
                                                        )}
                                                    </span>
                                                    <span className="font-semibold tabular-nums">{money(it.amount)}</span>
                                                </div>
                                            ))}
                                            {receiptFee > 0 && (
                                                <div className="flex justify-between p-2">
                                                    <span>Card processing fee</span>
                                                    <span className="font-semibold tabular-nums">{money(receiptFee)}</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    )}
                                </CardContent>
                            </Card>

                            <div className="flex flex-col sm:flex-row justify-center gap-3 mt-6">
                                <Button
                                    size="lg"
                                    onClick={() => navigate(`/booking/${confirmation.bookingId}`)}
                                    className="bg-emerald-600 hover:bg-emerald-700"
                                >
                                    View My Booking Status
                                </Button>
                                <Button variant="outline" size="lg" onClick={() => navigate(`/show/${showId}`)}>
                                    Back to Show
                                </Button>
                                <Button variant="outline" size="lg" onClick={() => navigate('/book-stalls')}>
                                    Browse More Shows
                                </Button>
                            </div>
                            <p className="text-xs text-center text-muted-foreground mt-3">
                                💡 Bookmark the <strong>"View My Booking Status"</strong> link to check on your reservation anytime.
                            </p>
                        </motion.div>
                    </main>
                </div>
            </>
        );
    }

    if (!show) {
        return (
            <div className="min-h-screen bg-background">
                <Navigation />
                <main className="max-w-2xl mx-auto px-4 py-24 text-center">
                    <h1 className="text-3xl font-bold mb-3">Show Not Found</h1>
                    <p className="text-muted-foreground">This reservation link is invalid or the show has been removed.</p>
                </main>
            </div>
        );
    }

    // Booking is gated by the organizer's housing status. Only "published" is open;
    // Draft = not open yet, Locked = closed. (The confirmation screen above still
    // shows for anyone who already submitted while it was open.)
    if (!isOpenForBooking) {
        const isLockedClosed = housingStatus === 'locked';
        const Icon = isLockedClosed || hasEnded ? Lock : CalendarClock;
        return (
            <>
                <Helmet><title>Booking Not Open - {show.name}</title></Helmet>
                <div className="min-h-screen bg-background">
                    <Navigation />
                    <main className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
                        <Card className="border-2">
                            <CardHeader className="text-center pb-4">
                                <div className="mx-auto h-16 w-16 rounded-full bg-muted flex items-center justify-center mb-3">
                                    <Icon className="h-8 w-8 text-muted-foreground" />
                                </div>
                                <CardTitle className="text-2xl">
                                    {hasEnded ? 'This show has finished' : isLockedClosed ? 'Booking is closed' : 'Booking is not open yet'}
                                </CardTitle>
                                <CardDescription className="text-base">
                                    {hasEnded
                                        ? <><strong>{show.name}</strong> has already taken place, so reservations are no longer being accepted.</>
                                        : isLockedClosed
                                            ? <>Online reservations for <strong>{show.name}</strong> are currently closed. Please contact the show organizer.</>
                                            : <>Reservations for <strong>{show.name}</strong> haven't opened yet. Please check back soon, or contact the show organizer.</>}
                                </CardDescription>
                            </CardHeader>
                        </Card>
                    </main>
                </div>
            </>
        );
    }

    const stepLabels = ['Select Items', 'Your Details', 'Review & Pay'];

    return (
        <>
            <Helmet>
                <title>Reserve - {show.name}</title>
            </Helmet>
            <div className="min-h-screen bg-background">
                <Navigation />
                <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
                    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
                        <div className="mb-6">
                            <Button variant="ghost" size="sm" onClick={() => navigate(`/show/${showId}`)}>
                                <ArrowLeft className="h-4 w-4 mr-1" /> Back to Show
                            </Button>
                            <h1 className="text-3xl font-bold mt-2">{show.name}</h1>
                            <p className="text-muted-foreground">Reserve stalls, RV spots, and supplies</p>
                        </div>

                        {/* Progress */}
                        <div className="flex items-center gap-2 mb-8">
                            {stepLabels.map((label, i) => {
                                const num = i + 1;
                                const active = step === num;
                                const done = step > num;
                                // Allow jumping BACK to an already-completed step; block forward
                                // clicks so validateStep() still guards required fields.
                                const canGoBack = num < step;
                                return (
                                    <React.Fragment key={label}>
                                        <button
                                            type="button"
                                            onClick={() => { if (canGoBack) setStep(num); }}
                                            disabled={!canGoBack}
                                            className={`flex items-center gap-2 ${active ? 'text-primary' : done ? 'text-emerald-600' : 'text-muted-foreground'} ${canGoBack ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                                        >
                                            <div className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-semibold border-2 ${active ? 'border-primary bg-primary text-primary-foreground' : done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-muted'}`}>
                                                {done ? <CheckCircle2 className="h-4 w-4" /> : num}
                                            </div>
                                            <span className="text-sm font-medium hidden sm:inline">{label}</span>
                                        </button>
                                        {i < stepLabels.length - 1 && <div className={`flex-1 h-0.5 ${done ? 'bg-emerald-600' : 'bg-muted'}`} />}
                                    </React.Fragment>
                                );
                            })}
                        </div>

                        {/* Step body */}
                        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                            <div className="lg:col-span-3">
                                {step === 1 && <Step1_SelectItems inventory={inventory} selection={selection} setSelection={setSelection} bookWindow={bookWindow} />}
                                {step === 2 && <Step2_Details details={details} setDetails={setDetails} showWindow={showWindow} bookWindow={bookWindow} />}
                                {step === 3 && <Step3_Review orderSummary={orderSummary} details={details} onSubmit={handleSubmit} isSubmitting={isSubmitting} />}
                            </div>

                            {/* Live cart sidebar */}
                            <aside className="lg:col-span-1 lg:sticky lg:top-4 lg:self-start">
                                <Card className="sticky top-4">
                                    <CardHeader className="pb-3">
                                        <CardTitle className="text-base">Order Summary</CardTitle>
                                        {orderSummary.nights > 0 && (
                                            <CardDescription className="text-xs">
                                                {orderSummary.nights} night{orderSummary.nights !== 1 ? 's' : ''}
                                            </CardDescription>
                                        )}
                                    </CardHeader>
                                    <CardContent className="space-y-2 text-sm">
                                        {orderSummary.lineItems.length === 0 ? (
                                            <p className="text-muted-foreground text-xs">No items selected yet.</p>
                                        ) : (
                                            orderSummary.lineItems.map((item, i) => (
                                                <div key={i} className="flex justify-between gap-2">
                                                    <span className="truncate">{item.name}</span>
                                                    <span className="tabular-nums font-medium">{money(item.amount)}</span>
                                                </div>
                                            ))
                                        )}
                                        <Divider />
                                        <div className="flex justify-between font-bold">
                                            <span>Total</span>
                                            <span className="tabular-nums">{money(orderSummary.subtotal)}</span>
                                        </div>
                                    </CardContent>
                                </Card>
                            </aside>
                        </div>

                        {/* Nav buttons */}
                        {step < 3 && (
                            <div className="flex justify-between mt-8">
                                <Button variant="outline" disabled={step === 1} onClick={() => setStep(step - 1)}>
                                    <ArrowLeft className="h-4 w-4 mr-1" /> Back
                                </Button>
                                <Button onClick={() => { if (validateStep()) setStep(step + 1); }}>
                                    Next <ArrowRight className="h-4 w-4 ml-1" />
                                </Button>
                            </div>
                        )}
                        {step === 3 && (
                            <div className="flex justify-start mt-8">
                                <Button variant="outline" onClick={() => setStep(2)}>
                                    <ArrowLeft className="h-4 w-4 mr-1" /> Back
                                </Button>
                            </div>
                        )}
                    </motion.div>
                </main>
            </div>
        </>
    );
};

export default PublicBookingPage;
