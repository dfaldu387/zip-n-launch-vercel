import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense, lazy, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import Navigation from '@/components/Navigation';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuCheckboxItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useNavigate, useParams } from 'react-router-dom';
import {
    Loader2, Home, Hash, Calendar, FolderOpen,
    Plus, Minus, Trash2, Save, Check, X, Search, Users, DollarSign,
    Building2, Warehouse, Car, ShoppingCart, AlertCircle, Wand2, Moon,
    Beef, PawPrint, Copy, ExternalLink, Link as LinkIcon,
    ScanLine, FileText, ImagePlus, Lock, Globe, Pencil,
    ChevronDown, ChevronLeft, ChevronRight, Clock, Phone, Mail, CheckCircle2, RefreshCw,
    ClipboardList, Package, Truck, ArrowUpDown, BarChart3, Printer, MoreHorizontal,
    Map as MapIcon, List as ListIcon, Download, CalendarDays, Wrench, Undo2, Redo2,
} from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { LinkToExistingShow } from '@/components/shared/LinkToExistingShow';
import { groupShowRecords } from '@/lib/showGrouping';
import { supabase } from '@/lib/supabaseClient';
import { NOT_ARCHIVED_FILTER } from '@/lib/archivedProjects';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { cn } from '@/lib/utils';
import { v4 as uuidv4 } from 'uuid';
import { stampModuleStatusOnSave, migrateLegacyStatus } from '@/lib/moduleStatusService';
import { useToast } from '@/components/ui/use-toast';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { invokeAsUser } from '@/lib/edgeFunctions';
import { LogoUploader } from '@/components/show-structure/LogoUploader';
import AddBookingDialog from '@/components/housing/AddBookingDialog';
import HousingShowDetailsStep from '@/components/housing/HousingShowDetailsStep';
import HousingTermsDialog from '@/components/housing/HousingTermsDialog';
import SaveBarnLayoutDialog from '@/components/housing/SaveBarnLayoutDialog';
import LoadBarnLayoutDialog from '@/components/housing/LoadBarnLayoutDialog';
import { SaveRvLayoutDialog, LoadRvLayoutDialog } from '@/components/housing/RvLayoutDialogs';
import { applyRvLayout, rvAreaHasAssignments } from '@/lib/savedRvLayouts';
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
    AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { applyBarnLayout, barnHasAssignments } from '@/lib/savedBarnLayouts';
import { buildNewShowRow, nextShowNumber } from '@/lib/housingNewShow';
import { needsHousingTerms, HOUSING_TERMS_VERSION } from '@/lib/housingTerms';
import MasterListPanel from '@/components/housing/MasterListPanel';
import PublicPageEditor from '@/components/housing/PublicPageEditor';
import EventQrCard from '@/components/housing/EventQrCard';
import BookingLinkCard from '@/components/housing/BookingLinkCard';
import AssignBoard from '@/components/housing/AssignBoard';
import SupplyDeliveryMap from '@/components/housing/SupplyDeliveryMap';
// Recharts is ~355 KB and the charts only appear on the Analytics tab, and only
// once there are no-show bookings — so the library loads with the charts rather
// than with the page.
const AnalyticsCharts = lazy(() => import('@/components/housing/AnalyticsCharts'));
const HousingCalendarPanel = lazy(() => import('@/components/housing/HousingCalendarSwitch'));
const MaintenancePanel = lazy(() => import('@/components/housing/MaintenancePanel'));
const NotificationSettingsPanel = lazy(() => import('@/components/housing/NotificationSettingsPanel'));
const ShowTimeZoneCard = lazy(() => import('@/components/housing/ShowTimeZoneCard'));
import { AssignedChips, HorseChips } from '@/components/housing/AssignedChips';
import { getRequestedStallCount, getAssignedStallsForBooking, assignStallToBooking, unassignBookingStalls, getLiveBookingIds, isStallHeld } from '@/lib/stallAssignment';
import { campingTypeDeleteBlock, bookedQtyByType, campingTypeLabel, paintCampingType, getCampingTypes, areaFieldsFromTypes, campingTypeTotal, updateCampingType, duplicateCampingType, removeCampingType, newCampingType, assignedCountByType } from '@/lib/rvCampingTypes';
import { unassignBookingRvSpots, ensureAllRvSpots, getRequestedRvCount, getAssignedRvSpotsForBooking, ensureRvSpots, setRvCustomNumber, fillRvSequence, clearRvCustomNumbers, duplicateRvNumbers, setRvSpotType, setRvSpotAmps, copyRvLayout, addRvRow, addRvColumn, removeRvRow, removeRvColumn, sellableRvSpotCount, paintRvEmpty, setRvSpotLabel, setRvSpotRotation, nextRvRotation, rvTiltStyle, rvRowCells, addRvStackedSpots, clearRvSpots } from '@/lib/rvAssignment';
import { beddingItemsOf } from '@/lib/stallLayers';
import { downloadInvoicePdf, computeBookingTotal } from '@/lib/invoiceGenerator';
import { getBookingDisplayStatus, pairStallUnits, stallUnitPrice } from '@/lib/bookingPricing';
import { getBookingRef } from '@/lib/bookingRef';
import { printSupplyBarnReport } from '@/lib/supplyBarnReportPrint';
import { SUPPLY_STAGES, baseItemName, stageIndexOf, isDelivered, getSupplyLineItems, getItemStatus, buildLoadSheet, buildSupplyByBarn, unitLookup, computeItemStageUpdates, orderHasItemAtStage, orderHasOutstandingItem, getDeliveryProgress, getItemStage } from '@/lib/supplyStatus';
import { printLoadSheet } from '@/lib/loadSheetPrint';
import { newDeliverySecret } from '@/lib/deliveryLink';
import { syncSecrets } from '@/lib/notificationContacts';
import { newHorseDocSecret } from '@/lib/horseDocLink';
import { normalizeRequiredDocs, HORSE_DOC_KINDS } from '@/lib/horseDocs';
import { sendStallInvoice } from '@/lib/housingCheckout';
import { nightsInRange } from '@/lib/stallNights';
import { mergeBookingsForSave, createSerialQueue, fieldOrUnset } from '@/lib/showDataWrite';
import { diffUnitAssignments, applyUnitChanges, overlayAssignments } from '@/lib/unitAssignmentMerge';
import {
    stallPrefix, renumberStalls, gridCols, gridRows, describeGrid,
    numberingMode, NUMBERING_ROW, NUMBERING_CONTINUOUS, NUMBERING_CUSTOM,
    seedCustomNumbers, setCustomNumber, fillCustomSequence, clearCustomNumbers, duplicateStallNumbers,
    computeGridLabels, labelValue,
    insertRowAt, deleteRowAt, insertColAt, deleteColAt, resizeGrid,
    bookedInRow, bookedInCol,
    EMPTY_COLORS, cellAppearance, paintEmptyCell, setCellLabel, clearEmptyLook,
} from '@/lib/barnGrid';
import { netAfterFees, estimateNetAfterFees, moneyNum } from '@/lib/netRevenue';
import { ALL_BARNS, feeScope, feeAppliesToBarn, nightlyRateForBarn, nightlyCostForBarn, flatRateForBarn, flatCostForBarn, scopeLabelForFee, barnPerStallTotal as computeBarnPerStallTotal, barnPerStallCost as computeBarnPerStallCost } from '@/lib/extraStallFees';
import { ALL_RV_AREAS, nightlyRateForRvArea, flatRateForRvArea, nightlyCostForRvArea, flatCostForRvArea, scopeLabelForRvFee, rvPriceUnits, expandRvFeesForTypes, splitRvFeeByScope, syncCampingTypePrices, rvBookingFormInventory } from '@/lib/extraRvFees';

// ── Constants ──

const STALL_TYPES = [
    { id: 'standard', name: 'Standard Horse Stall', icon: Home, defaultPrice: 75, defaultSize: '10x10' },
    { id: 'premium', name: 'Premium Horse Stall', icon: Home, defaultPrice: 125, defaultSize: '12x12' },
    { id: 'grooming', name: 'Grooming Stall', icon: Home, defaultPrice: 50, defaultSize: '10x10' },
    { id: 'tack', name: 'Tack Stall', icon: Warehouse, defaultPrice: 60, defaultSize: '10x10' },
    { id: 'cattle_pen', name: 'Cattle Pen', icon: Beef, defaultPrice: 65, defaultSize: '12x16' },
    { id: 'sheep_goat_pen', name: 'Sheep / Goat Pen', icon: PawPrint, defaultPrice: 45, defaultSize: '8x10' },
];

const CAMPING_TYPE_HEX = { sky: '#0ea5e9', orange: '#f97316', emerald: '#10b981', violet: '#8b5cf6', rose: '#f43f5e', amber: '#f59e0b', teal: '#14b8a6', fuchsia: '#d946ef' };

const RV_HOOKUP_TYPES = [
    { id: 'full', name: 'Full Hookup (water + electric + sewer)' },
    { id: 'partial', name: 'Partial (water + electric)' },
    { id: 'electric_only', name: 'Electric Only' },
    { id: 'dry_camping', name: 'Dry Camping (no hookups)' },
    { id: 'day_parking', name: 'Day Parking' },
];

const RV_POWER_TYPES = [
    { id: '50amp', name: '50 Amp' },
    { id: '30amp', name: '30 Amp' },
    { id: '30_50amp', name: '30/50 Amp' },
    { id: '25amp', name: '25 Amp' },
    // Retired (Robert 11-09): shows are told "30/50 Amp" now. Kept only so camping types saved
    // with it still read correctly; it is not offered when picking a power type.
    { id: '35amp', name: '35 Amp', legacy: true },
    { id: 'none', name: 'No Power' },
];

const RV_PRICING_MODELS = [
    { id: 'nightly', name: 'Per Night' },
    { id: 'flat', name: 'Flat Rate (entire stay)' },
];

const SUPPLY_PRESETS = [
    { name: 'Hay (Grass)', unit: 'bale', defaultPrice: 15 },
    { name: 'Hay (Alfalfa)', unit: 'bale', defaultPrice: 20 },
    { name: 'Hay (Mixed)', unit: 'bale', defaultPrice: 18 },
    { name: 'Shavings', unit: 'bag', defaultPrice: 12 },
    { name: 'Stall Mat Rental', unit: 'per stall', defaultPrice: 25 },
];

// Hay sells per bale, shavings per bag — anything else keeps Per Stall.
const supplyUnitType = (unit) => {
    const u = String(unit || '').toLowerCase();
    if (u.includes('bale')) return 'per_bale';
    if (u.includes('bag')) return 'per_bag';
    return 'per_stall';
};

// Cycled across the top KPI row so each section's stat cards stay visually
// distinct without hand-picking a color per card (some sections, like
// Inventory's per-supply cards, have a variable number of cards).
const STAT_COLOR_PALETTE = [
    { bg: 'bg-blue-50 dark:bg-blue-950/20', border: 'border-blue-200 dark:border-blue-800', text: 'text-blue-700 dark:text-blue-300' },
    { bg: 'bg-cyan-50 dark:bg-cyan-950/20', border: 'border-cyan-200 dark:border-cyan-800', text: 'text-cyan-700 dark:text-cyan-300' },
    { bg: 'bg-purple-50 dark:bg-purple-950/20', border: 'border-purple-200 dark:border-purple-800', text: 'text-purple-700 dark:text-purple-300' },
    { bg: 'bg-emerald-50 dark:bg-emerald-950/20', border: 'border-emerald-200 dark:border-emerald-800', text: 'text-emerald-700 dark:text-emerald-300' },
    { bg: 'bg-amber-50 dark:bg-amber-950/20', border: 'border-amber-200 dark:border-amber-800', text: 'text-amber-700 dark:text-amber-300' },
    { bg: 'bg-rose-50 dark:bg-rose-950/20', border: 'border-rose-200 dark:border-rose-800', text: 'text-rose-700 dark:text-rose-300' },
    { bg: 'bg-indigo-50 dark:bg-indigo-950/20', border: 'border-indigo-200 dark:border-indigo-800', text: 'text-indigo-700 dark:text-indigo-300' },
    { bg: 'bg-violet-50 dark:bg-violet-950/20', border: 'border-violet-200 dark:border-violet-800', text: 'text-violet-700 dark:text-violet-300' },
];

// Read-only look for a disabled fieldset: keep values dark enough to read (the base
// inputs fade to 50% and the fieldset fades again, which made them nearly invisible).
const READONLY_FIELDS = 'opacity-100 [&_input:disabled]:opacity-100 [&_textarea:disabled]:opacity-100 [&_[role=combobox]:disabled]:opacity-100 [&_input:disabled]:bg-muted/50 [&_textarea:disabled]:bg-muted/50 [&_[role=combobox]:disabled]:bg-muted/50 [&_input:disabled]:text-foreground [&_textarea:disabled]:text-foreground [&_[role=combobox]:disabled]:text-foreground';

// Open/close arrow for a card. It is NOT a <button>: in Published / Locked mode the whole
// section sits in a disabled <fieldset>, which disables every real button inside it, and
// opening a card to read it must still work then. Opening never edits anything.
const ExpandArrow = ({ expanded, title, onToggle }) => (
    <div
        role="button"
        tabIndex={0}
        title={title}
        aria-label={title}
        aria-expanded={expanded}
        onClick={onToggle}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle(); } }}
        className="h-7 w-7 shrink-0 inline-flex items-center justify-center rounded-md cursor-pointer hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
        {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
    </div>
);

// True while the setup is Published or Locked. Lets deep components hide their own
// lock buttons instead of showing a second, confusing "Locked" state.
const ReadOnlyContext = createContext(false);

// 'YYYY-MM-DD' -> 'Sep 18, 2026'. Parsed by hand so the time zone can't shift the day.
// (The native date box follows the browser language, so it can show day-first.)
const formatDateLong = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return '';
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
        .toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

// Whole days from today to an ISO date (negative = already past).
const daysUntil = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return null;
    const today = new Date();
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Math.round((target - start) / 86400000);
};

// Warning line under the Move-in / Move-out dates, or null when all is fine.
const getWindowHint = (moveInDate, moveOutDate) => {
    const out = daysUntil(moveOutDate);
    if (out === null) return null;
    if (out < 0) return { tone: 'red', text: 'Move-out date has passed — exhibitors can no longer book this window.' };
    if (out === 0) return { tone: 'red', text: 'Booking window closes today.' };
    if (out <= 3) return { tone: 'amber', text: `Booking window closes in ${out} day${out === 1 ? '' : 's'}.` };
    return null;
};

// Shown above both Livestock Housing and RV & Camping — it's one global window
// (not per-type), just surfaced in both places so it's visible no matter which
// section someone scrolls to first.
const MoveInOutCard = ({ moveInDate, moveOutDate, datesLocked, setMoveInDate, setMoveOutDate, setDatesLocked }) => {
    const readOnly = useContext(ReadOnlyContext);
    const hint = getWindowHint(moveInDate, moveOutDate);
    return (
    <Card className="border-l-4 border-l-indigo-500">
        <CardContent className="py-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                    <div className="flex items-center gap-2 pb-1.5">
                        <Calendar className="h-4 w-4 text-indigo-500" />
                        <span className="text-sm font-semibold">Move-in / Move-out</span>
                    </div>
                    <div className="space-y-1">
                        <Label className="text-xs">Move-in date{moveInDate && <span className="ml-1 font-normal text-muted-foreground">· {formatDateLong(moveInDate)}</span>}</Label>
                        <Input
                            type="date"
                            value={moveInDate}
                            max={moveOutDate || undefined}
                            disabled={datesLocked}
                            onChange={(e) => setMoveInDate(e.target.value)}
                            className="h-8 text-xs w-44"
                        />
                    </div>
                    <div className="space-y-1">
                        <Label className="text-xs">Move-out date{moveOutDate && <span className="ml-1 font-normal text-muted-foreground">· {formatDateLong(moveOutDate)}</span>}</Label>
                        <Input
                            type="date"
                            value={moveOutDate}
                            min={moveInDate || undefined}
                            disabled={datesLocked}
                            onChange={(e) => setMoveOutDate(e.target.value)}
                            className="h-8 text-xs w-44"
                        />
                    </div>
                </div>
                {!readOnly && (
                    <Button
                        type="button"
                        variant={datesLocked ? 'default' : 'outline'}
                        size="sm"
                        className={cn('h-8 text-xs gap-1', datesLocked && 'bg-amber-500 hover:bg-amber-600 text-white')}
                        onClick={() => setDatesLocked(v => !v)}
                    >
                        <Lock className="h-3.5 w-3.5" />
                        {datesLocked ? 'Locked — click to edit' : 'Lock dates'}
                    </Button>
                )}
            </div>
            <p className="text-[11px] text-muted-foreground mt-2">
                Exhibitors can only choose arrival &amp; departure dates inside this window when booking.
            </p>
            {hint && (
                <p className={cn('text-xs font-medium mt-1.5', hint.tone === 'red' ? 'text-red-600' : 'text-amber-600')}>
                    ⚠ {hint.text}
                </p>
            )}
        </CardContent>
    </Card>
    );
};

// Fee-detail options — kept in sync with FeeStructureStep so the questions
// (Unit Type) look and read identically on both pages.
const FEE_UNIT_TYPE_OPTIONS = [
    { value: 'flat', label: 'Flat Fee' },
    { value: 'per_horse', label: 'Per Horse' },
    { value: 'per_night', label: 'Per Night' },
    { value: 'per_stall', label: 'Per Stall' },
    { value: 'per_booking', label: 'One-Time Fee' },
    { value: 'per_bale', label: 'Per Bale' },
    { value: 'per_bag', label: 'Per Bag' },
    { value: 'custom', label: 'Custom Unit' },
];

// Shared fee-detail block (Unit Type, Due Date, Late Fee) so every
// inventory card asks the same questions as the Fee Structure page.
// Robert: billing timing is chosen once at the show level (Invoice after
// confirmation vs. Bill at booking) — no per-fee "Payment Timing" picker.
const FeeDetailsFields = ({ item, onUpdate, unitDefault = 'per_night', showHeader = true, leading = null, leadingCols = 1, unitOptions = null, dueDateRequiresFlag = null }) => {
    // Some items (Pre-Show Delivery supplies) only need a Due Date once the
    // organizer opts into early delivery — otherwise there's nothing to be due by.
    const dueDateEnabled = !dueDateRequiresFlag || !!item[dueDateRequiresFlag];
    return (
    <div className={showHeader ? 'border-t pt-3' : ''}>
        {showHeader && (
            <Label className="text-xs font-semibold flex items-center gap-1.5 text-emerald-600">
                <DollarSign className="h-3.5 w-3.5" /> Fee Details (matches Fee Structure)
            </Label>
        )}
        <div className={cn('grid grid-cols-2 gap-3', showHeader && 'mt-2',
            !leading ? 'md:grid-cols-3' : leadingCols === 3 ? 'md:grid-cols-6' : leadingCols === 2 ? 'md:grid-cols-5' : 'md:grid-cols-4')}>
            {leading}
            <div className="space-y-1">
                <Label className="text-xs">Unit Type</Label>
                <Select value={item.unitType || unitDefault} onValueChange={(val) => onUpdate('unitType', val)}>
                    <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        {FEE_UNIT_TYPE_OPTIONS.filter(o => (unitOptions || ['flat', 'per_night', 'custom']).includes(o.value) || o.value === (item.unitType || unitDefault)).map(o => (
                            <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
            <div className="space-y-1">
                <Label className="text-xs">Due Date{!dueDateEnabled && ' (needs Pre-Show Delivery)'}</Label>
                <Input
                    type="date"
                    disabled={!dueDateEnabled}
                    value={dueDateEnabled ? (item.dueDate || '') : ''}
                    onChange={(e) => onUpdate('dueDate', e.target.value)}
                    className="h-8 text-xs"
                />
            </div>
            <div className="space-y-1">
                <Label className="text-xs">Late Fee / Price after due date ($)</Label>
                <Input
                    type="number"
                    min={0}
                    value={item.lateFee || ''}
                    onChange={(e) => onUpdate('lateFee', parseFloat(e.target.value) || 0)}
                    className="h-8 text-xs"
                    placeholder="$0"
                />
            </div>
        </div>
    </div>
    );
};

// Tick any combination of barns a stall fee applies to — "All barns" clears any
// individual picks (and vice versa), so the two never disagree.
const BarnScopePicker = ({ value, barns, onChange, disabled }) => {
    const scope = feeScope({ appliesTo: value });
    const isAll = scope === ALL_BARNS;
    const toggleBarn = (barnId) => {
        const current = isAll ? [] : scope;
        const next = current.includes(barnId) ? current.filter(id => id !== barnId) : [...current, barnId];
        onChange(next.length === 0 ? ALL_BARNS : next);
    };
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={disabled} className="h-8 w-full justify-between text-xs font-normal">
                    <span className="truncate">{scopeLabelForFee({ appliesTo: value }, barns)}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-2" align="start">
                <label className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/60 cursor-pointer text-sm">
                    {/* Unchecking this while it's on has to land somewhere real — there's no
                        "nothing selected" state (an empty list reads back as ALL_BARNS; see
                        feeScope), so it drops to an explicit list of every barn that exists
                        right now. That's exactly what ticking each barn by hand would give you. */}
                    <Checkbox checked={isAll} onCheckedChange={(checked) => onChange(checked ? ALL_BARNS : barns.map(b => b.id))} />
                    All barns (facility)
                </label>
                <div className="my-1 border-t" />
                {barns.map(b => (
                    <label key={b.id} className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/60 cursor-pointer text-sm">
                        <Checkbox checked={!isAll && scope.includes(b.id)} onCheckedChange={() => toggleBarn(b.id)} />
                        {b.name}
                    </label>
                ))}
            </PopoverContent>
        </Popover>
    );
};

// Tick any combination of RV areas a fee applies to — mirrors BarnScopePicker.
const RvScopePicker = ({ value, rvAreas, onChange, disabled }) => {
    const scope = feeScope({ appliesTo: value });
    const isAll = scope === ALL_RV_AREAS;
    const toggleArea = (rvId) => {
        const current = isAll ? [] : scope;
        const next = current.includes(rvId) ? current.filter(id => id !== rvId) : [...current, rvId];
        onChange(next.length === 0 ? ALL_RV_AREAS : next);
    };
    return (
        <Popover>
            <PopoverTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={disabled} className="h-8 w-full justify-between text-xs font-normal">
                    <span className="truncate">{scopeLabelForRvFee({ appliesTo: value }, rvAreas)}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-2" align="start">
                <label className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/60 cursor-pointer text-sm">
                    <Checkbox checked={isAll} onCheckedChange={(checked) => onChange(checked ? ALL_RV_AREAS : rvAreas.map(r => r.id))} />
                    All RV areas (facility)
                </label>
                <div className="my-1 border-t" />
                {rvAreas.map(r => {
                    const types = getCampingTypes(r);
                    return (
                        <React.Fragment key={r.id}>
                            <label className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted/60 cursor-pointer text-sm">
                                <Checkbox checked={!isAll && scope.includes(r.id)} onCheckedChange={() => toggleArea(r.id)} />
                                {r.name}
                                {types.length > 1 && <span className="text-[10px] text-muted-foreground">(all types)</span>}
                            </label>
                            {types.length > 1 && types.map((t, ti) => (
                                <label key={t.id} className="flex items-center gap-2 pl-7 pr-2 py-1 rounded hover:bg-muted/60 cursor-pointer text-xs">
                                    <Checkbox checked={!isAll && scope.includes(t.id)} onCheckedChange={() => toggleArea(t.id)} />
                                    {campingTypeLabel(t, ti)}
                                </label>
                            ))}
                        </React.Fragment>
                    );
                })}
            </PopoverContent>
        </Popover>
    );
};

// Raise or lower every fee in one section (Stall / RV / Supply) by the same
// dollar amount in one click, instead of opening each fee row individually.
// Locked fees are skipped so a frozen price never moves by accident.
const BulkAdjustControl = ({ label, onApply }) => {
    const [amount, setAmount] = useState('');
    const [open, setOpen] = useState(false);
    const apply = () => {
        const delta = parseFloat(amount);
        if (!Number.isFinite(delta) || delta === 0) return;
        onApply(delta);
        setAmount('');
        setOpen(false);
    };
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="h-7 text-xs">
                    <ArrowUpDown className="h-3.5 w-3.5 mr-1" /> Raise/Lower All
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-3" align="end">
                <Label className="text-xs">Change every {label} fee by ($)</Label>
                <div className="flex items-center gap-2 mt-1.5">
                    <Input
                        type="number"
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && apply()}
                        placeholder="e.g. 10 or -10"
                        className="h-8 text-xs"
                    />
                    <Button size="sm" className="h-8 text-xs shrink-0" onClick={apply}>Apply</Button>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1.5">Positive raises, negative lowers. Locked fees are skipped.</p>
            </PopoverContent>
        </Popover>
    );
};

// Restocking is additive — you sold 600 shavings and got a new pallet in, you
// don't retype the old count. This adds to stockQty instead of overwriting it
// (typing directly into Stock on hand still works for a one-off correction).
const AddStockControl = ({ onAdd, disabled }) => {
    const [amount, setAmount] = useState('');
    const [open, setOpen] = useState(false);
    const apply = () => {
        const qty = parseInt(amount, 10);
        if (!Number.isFinite(qty) || qty <= 0) return;
        onAdd(qty);
        setAmount('');
        setOpen(false);
    };
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button variant="outline" size="icon" className="h-8 w-8 shrink-0" disabled={disabled} title="Add stock">
                    <Plus className="h-3.5 w-3.5" />
                </Button>
            </PopoverTrigger>
            <PopoverContent className="w-52 p-3" align="start">
                <Label className="text-xs">Add to stock</Label>
                <div className="flex items-center gap-2 mt-1.5">
                    <Input
                        type="number"
                        min={1}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && apply()}
                        placeholder="e.g. 200"
                        className="h-8 text-xs"
                    />
                    <Button size="sm" className="h-8 text-xs shrink-0" onClick={apply}>Add</Button>
                </div>
                <p className="text-[10px] text-muted-foreground mt-1.5">Adds to current stock — doesn't replace it.</p>
            </PopoverContent>
        </Popover>
    );
};

// Per-section lock toggle — freeze one Barn / RV area / supply as you finish it so
// it can't be adjusted by accident. Independent of the page-wide "Locked" lifecycle.
const SectionLockToggle = ({ locked, onToggle }) => {
    const readOnly = useContext(ReadOnlyContext);
    if (readOnly) return null;
    return (
    <Button
        type="button"
        variant={locked ? 'default' : 'outline'}
        size="sm"
        className={cn('h-7 text-xs gap-1', locked && 'bg-amber-500 hover:bg-amber-600 text-white')}
        onClick={onToggle}
        title={locked ? 'Section locked — click to edit' : 'Lock this section so it stays as-is'}
    >
        <Lock className="h-3.5 w-3.5" />
        {locked ? 'Locked' : 'Lock'}
    </Button>
    );
};

// Thin occupancy bar used by the per-area analytics tables. Green until it gets
// tight, amber past 80%, red when full — readable at a glance across a long list.
const OccupancyBar = ({ pct }) => (
    <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden" title={`${pct}% occupied`}>
        <div
            className={cn('h-full rounded-full transition-all',
                pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500')}
            style={{ width: `${Math.min(pct, 100)}%` }}
        />
    </div>
);

const BOOKING_STATUSES = ['confirmed', 'pending', 'cancelled', 'checked_in', 'checked_out'];
const STATUS_COLORS = {
    confirmed: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
    pending: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
    paid: 'bg-teal-100 text-teal-800 dark:bg-teal-900/30 dark:text-teal-300',
    cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300',
    checked_in: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300',
    checked_out: 'bg-gray-100 text-gray-800 dark:bg-gray-900/30 dark:text-gray-300',
};

// Lifecycle of a housing setup:
//   draft     → organizer is still building it out (adding barns, fees, layouts)
//   locked    → frozen; inventory & fees can't be edited (holds the setup)
//   published → live; stalls & camping spots can be sold through it
const PUBLISH_STATUSES = [
    { id: 'draft', label: 'Draft', icon: Pencil, hint: 'Still building — add barns, spots & fees.', active: 'bg-amber-500 text-white', dot: 'bg-amber-500' },
    { id: 'locked', label: 'Locked', icon: Lock, hint: 'Frozen — inventory & fees are read-only.', active: 'bg-slate-600 text-white', dot: 'bg-slate-500' },
    { id: 'published', label: 'Published', icon: Globe, hint: 'Live — stalls & camping spots can be sold.', active: 'bg-emerald-600 text-white', dot: 'bg-emerald-500' },
];

// ── Helpers ──

// Fallback only — used before an organizer has set Move-In/Move-Out dates.
// Once those are set, nights should come from them, not the show's date span
// (Robert: the calculator was pulling the horse show's dates, not move-in/move-out).
function getShowNights(pd) {
    const sd = pd?.showDetails?.general?.startDate || pd?.startDate;
    const ed = pd?.showDetails?.general?.endDate || pd?.endDate;
    if (!sd) return 0;
    const start = new Date(sd);
    const end = ed ? new Date(ed) : start;
    const diff = Math.round((end - start) / (1000 * 60 * 60 * 24));
    return Math.max(diff, 1); // At least 1 night
}

// ── Stall Map (visual seating-chart style grid) ──

// Cell types so a barn diagram can match a real floor plan (not just stalls).
// Order matters: this drives the paint-palette button order. Robert wants the
// most-used types first — Stall, Aisle, Empty, Blocked — then the rooms to the right.
const CELL_TYPES = [
    { id: 'stall', label: 'Stall', cls: 'bg-background text-foreground/70 border-muted-foreground/40' },
    { id: 'aisle', label: 'Aisle', cls: 'bg-muted text-muted-foreground/50 border-dashed border-muted-foreground/30' },
    { id: 'empty', label: 'Empty', cls: 'bg-transparent border-dashed border-muted-foreground/20 text-transparent' },
    { id: 'blocked', label: 'Blocked', cls: 'bg-muted text-muted-foreground/60 border-muted-foreground/40 line-through' },
    { id: 'office', label: 'Office', cls: 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-900/30 dark:text-amber-200' },
    { id: 'feed', label: 'Feed', cls: 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-900/30 dark:text-emerald-200' },
    { id: 'wash', label: 'Wash', cls: 'bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-900/30 dark:text-sky-200' },
    { id: 'tack', label: 'Tack', cls: 'bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-900/30 dark:text-purple-200' },
];
const CELL_TYPE_MAP = Object.fromEntries(CELL_TYPES.map(t => [t.id, t]));
const ROOM_TYPES = new Set(['office', 'feed', 'wash', 'tack']);
// What the paint palette offers. Office / Feed / Wash / Tack are no longer needed (Robert
// 11-09): colour an Empty box and type a word on it instead. Boxes saved with the old types
// still draw correctly (see cellAppearance) and can be repainted.
const PAINT_TYPES = CELL_TYPES.filter(t => !ROOM_TYPES.has(t.id));

// "Zoom" slider for a grid (Robert 11-09: slide the boxes bigger and smaller instead of
// Small / Medium / Large). Only changes how big the grid is DRAWN in this editor.
// 12-16: floor lowered 40 -> 10 so a whole big barn / RV lot fits on one screen.
// Below ZOOM_TINY the text is hidden (see .grid-tiny in index.css).
const ZOOM_MIN = 10;
const ZOOM_MAX = 200;
const ZOOM_TINY = 30;
const zoomStep = (z) => (z <= 40 ? 5 : 10);
const GridZoomBar = ({ zoom, setZoom, onFit, className }) => (
    <div className={cn('flex items-center gap-2', className)}>
        <span className="text-xs text-muted-foreground shrink-0">Zoom</span>
        <Button type="button" variant="outline" size="icon" className="h-7 w-7 shrink-0" title="Smaller"
            disabled={zoom <= ZOOM_MIN} onClick={() => setZoom(Math.max(ZOOM_MIN, zoom - zoomStep(zoom - 1)))}><Minus className="h-3.5 w-3.5" /></Button>
        <input
            type="range" min={ZOOM_MIN} max={ZOOM_MAX} step={5} value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="flex-1 min-w-[6rem] max-w-xs accent-primary cursor-pointer"
            aria-label="Make the grid boxes smaller or bigger"
        />
        <Button type="button" variant="outline" size="icon" className="h-7 w-7 shrink-0" title="Bigger"
            disabled={zoom >= ZOOM_MAX} onClick={() => setZoom(Math.min(ZOOM_MAX, zoom + 10))}><Plus className="h-3.5 w-3.5" /></Button>
        <span className="text-xs font-mono w-10 text-right shrink-0">{zoom}%</span>
        {onFit && <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs shrink-0" title="Shrink or grow the grid so the whole width fits on screen" onClick={onFit}>Fit width</Button>}
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs shrink-0" disabled={zoom === 100} onClick={() => setZoom(100)}>100%</Button>
    </div>
);

// A grid header cell you can type into (row / column label). Holds a local buffer
// and commits on blur or Enter, so we don't re-render the whole barn per keystroke.
const GridLabelInput = ({ value, onCommit, className, title, disabled, placeholder }) => {
    const [v, setV] = useState(value);
    React.useEffect(() => { setV(value); }, [value]);
    if (disabled) {
        return <div className={cn(className, 'flex items-center justify-center')} title={title}>{value}</div>;
    }
    return (
        <input
            value={v}
            title={title}
            placeholder={placeholder}
            maxLength={40}
            onChange={(e) => setV(e.target.value)}
            onBlur={() => { if (v !== value) onCommit(v); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            className={className}
        />
    );
};

// The tiny [＋][🗑] pair that sits beside a row or above a column. It stays faint
// until you point at it, so the chart reads cleanly but the controls are always there.
const GridHandle = ({ onInsert, onDelete, canDelete, insertTitle, deleteTitle }) => (
    <div className="flex items-center justify-center gap-px opacity-30 hover:opacity-100 transition-opacity">
        <button
            type="button" onClick={onInsert} title={insertTitle}
            className="h-4 w-4 rounded-sm border bg-background text-[10px] leading-none text-muted-foreground hover:bg-primary hover:text-primary-foreground hover:border-primary flex items-center justify-center"
        >+</button>
        <button
            type="button" onClick={onDelete} disabled={!canDelete} title={deleteTitle}
            className="h-4 w-4 rounded-sm border bg-background text-[10px] leading-none text-muted-foreground hover:bg-destructive hover:text-destructive-foreground hover:border-destructive disabled:opacity-30 disabled:hover:bg-background disabled:hover:text-muted-foreground flex items-center justify-center"
        >−</button>
    </div>
);

// Barn diagram: boxes in rows × columns — the visual barn itself (like a floor
// plan / airplane seat map). Each box has a type (stall, office, feed, wash, tack,
// aisle, empty). When onCellClick is given, clicking a box paints its type.
//
// The gutters carry the SAME A,B,C / 1,2,3 labels the Assign Stalls board shows, so
// the two screens describe the same barn. Each gutter also holds an insert/delete
// handle for that exact row or column — the organizer never has to rebuild a layout
// just to squeeze one more row in.
const StallMap = ({
    stalls, cols, centerAisle = false, tight = false, onCellClick = null, liveBookingIds = null,
    aisleCols = [], aisleRows = [], onToggleAisleCol = null, onToggleAisleRow = null,
    rowLabels = [], colLabels = [], onRenameRow = null, onRenameCol = null,
    onInsertRow = null, onDeleteRow = null, onInsertCol = null, onDeleteCol = null,
    // Custom numbering: when given, stall/blocked boxes hold a typeable number instead of painting.
    onRenameStall = null, duplicateNumbers = null,
    // Type a word on a colour-coded Empty box (Arena, Restroom…). When given, Empty boxes hold a typeable label.
    onLabelCell = null,
}) => {
    // Zoom: scales the drawn grid only (CSS zoom keeps clicks and scrolling exact).
    const [zoom, setZoom] = React.useState(100);
    const fitWidth = () => {
        const el = scrollRef.current;
        const inner = el?.firstElementChild;
        if (!el || !inner) return;
        const natural = inner.getBoundingClientRect().width / (zoom / 100);
        if (!natural) return;
        setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.floor((el.clientWidth / natural) * 100))));
    };
    // Drag-to-paint: hold the pointer down and sweep across boxes to paint many.
    const paintingRef = React.useRef(false);
    React.useEffect(() => {
        const stop = () => { paintingRef.current = false; };
        window.addEventListener('pointerup', stop);
        return () => window.removeEventListener('pointerup', stop);
    }, []);

    // Wide barns (e.g. 28 columns) run past the screen — slide controls sit above the
    // map so they're never hidden at the bottom of a tall grid.
    const scrollRef = React.useRef(null);
    const [scrollInfo, setScrollInfo] = React.useState({ pos: 0, max: 0 });
    const syncScroll = React.useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const max = Math.max(0, el.scrollWidth - el.clientWidth);
        setScrollInfo(prev => (prev.pos === el.scrollLeft && prev.max === max ? prev : { pos: el.scrollLeft, max }));
    }, []);
    React.useEffect(() => {
        syncScroll();
        const el = scrollRef.current;
        if (!el || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(syncScroll);
        ro.observe(el);
        if (el.firstElementChild) ro.observe(el.firstElementChild);
        return () => ro.disconnect();
    }, [syncScroll, stalls?.length, cols, zoom]);
    const slideBy = (dir) => {
        const el = scrollRef.current;
        if (el) el.scrollBy({ left: dir * Math.max(200, el.clientWidth * 0.7), behavior: 'smooth' });
    };

    if (!stalls || stalls.length === 0) {
        return (
            <p className="text-xs text-muted-foreground italic">
                Set Rows and Columns above to build the barn layout.
            </p>
        );
    }
    const c = Math.max(1, cols || 1);
    const rowCount = Math.ceil(stalls.length / c);
    // Tight mode = Robert's preferred clean layout: stalls punched up close together,
    // no aisle walkways/lines. Center aisle and gap strips are skipped entirely.
    const useCenterAisle = centerAisle && !tight;
    const leftCount = useCenterAisle ? Math.ceil(c / 2) : c;
    const rows = Array.from({ length: rowCount }, (_, r) => stalls.slice(r * c, r * c + c));

    // Aisle gaps are thin walkways drawn BETWEEN columns/rows — they don't consume
    // a stall box, so the stall count is unaffected. `editing` shows faint clickable
    // strips; view mode only renders a gap where an aisle actually exists.
    const editing = !!onCellClick;
    const colGap = (index) => {
        if (tight) return null;
        const active = (aisleCols || []).includes(index);
        if (!editing && !active) return null;
        return (
            <div
                key={`cg-${index}`}
                onClick={editing && onToggleAisleCol ? () => onToggleAisleCol(index) : undefined}
                title={active ? 'Aisle — click to remove' : 'Click to add an aisle here'}
                className={cn(
                    'self-stretch flex-shrink-0 rounded-sm transition-colors',
                    editing ? 'w-2.5 cursor-pointer' : 'w-2',
                    active ? 'bg-orange-400 dark:bg-orange-500' : 'bg-muted-foreground/5 hover:bg-orange-300/50'
                )}
            />
        );
    };
    // A gap-shaped spacer so the label header lines up with the boxes underneath.
    const colGapGhost = (index) => {
        if (tight) return null;
        const active = (aisleCols || []).includes(index);
        if (!editing && !active) return null;
        return <div key={`cgg-${index}`} className={cn('flex-shrink-0', editing ? 'w-2.5' : 'w-2')} />;
    };
    const rowGap = (index) => {
        if (tight) return null;
        const active = (aisleRows || []).includes(index);
        if (!editing && !active) return null;
        return (
            <div
                key={`rg-${index}`}
                onClick={editing && onToggleAisleRow ? () => onToggleAisleRow(index) : undefined}
                title={active ? 'Aisle — click to remove' : 'Click to add an aisle here'}
                className={cn(
                    'w-full rounded-sm transition-colors',
                    editing ? 'h-2.5 cursor-pointer' : 'h-2',
                    active ? 'bg-orange-400 dark:bg-orange-500' : 'bg-muted-foreground/5 hover:bg-orange-300/50'
                )}
            />
        );
    };

    // Same smart defaults as the Assign Stalls board — letters on stall rows, numbers
    // on stall columns, blank on aisle-only lines. A typed label always wins.
    const { rowLabels: defRows, colLabels: defCols } = computeGridLabels(stalls, c);
    // Labels always show (a locked layout still needs to be readable); only the
    // rename inputs and the insert/delete handles disappear when locked.
    const showGutter = true;
    const canEditGrid = editing && !!onInsertRow;
    // Width of the left gutter: the two 16px handles + their gap + the 32px label.
    // The column header uses the same width, so labels sit exactly over their boxes.
    const GUTTER = canEditGrid ? 'w-[72px]' : 'w-8';
    const labelCls = 'h-9 w-8 shrink-0 text-center text-[10px] font-semibold text-muted-foreground bg-transparent outline-none cursor-text rounded-sm border border-dashed border-muted-foreground/25 hover:border-primary hover:bg-primary/5 focus:border-primary focus:border-solid focus:bg-primary/10 focus:text-foreground';
    const colLabelCls = 'h-6 w-12 text-center text-[10px] font-semibold text-muted-foreground bg-transparent outline-none cursor-text rounded-sm border border-dashed border-muted-foreground/25 hover:border-primary hover:bg-primary/5 focus:border-primary focus:border-solid focus:bg-primary/10 focus:text-foreground';

    return (
        <div className="space-y-2 w-full max-w-full min-w-0">
            <GridZoomBar zoom={zoom} setZoom={setZoom} onFit={fitWidth} />
            {scrollInfo.max > 0 && (
                <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs shrink-0"
                        disabled={scrollInfo.pos <= 0} onClick={() => slideBy(-1)}>
                        <ChevronLeft className="h-3.5 w-3.5" /> Slide left
                    </Button>
                    <input
                        type="range" min={0} max={scrollInfo.max} value={Math.min(scrollInfo.pos, scrollInfo.max)}
                        onChange={(e) => { if (scrollRef.current) scrollRef.current.scrollLeft = Number(e.target.value); }}
                        className="flex-1 min-w-0 accent-primary cursor-pointer"
                        aria-label="Slide the barn layout left and right"
                    />
                    <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs shrink-0"
                        disabled={scrollInfo.pos >= scrollInfo.max - 1} onClick={() => slideBy(1)}>
                        Slide right <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                </div>
            )}
            <div ref={scrollRef} onScroll={syncScroll} className="overflow-x-auto w-full max-w-full">
                <div style={zoom !== 100 ? { zoom: zoom / 100 } : undefined} className={cn('inline-flex flex-col rounded-md border bg-background/60 p-3', tight ? 'gap-0' : 'gap-1.5', zoom < ZOOM_TINY && 'grid-tiny')}>
                    {/* Column handles — insert a column here / remove this column */}
                    {canEditGrid && (
                        <div className={cn('flex items-stretch', tight ? 'gap-0' : 'gap-1.5')}>
                            <div className={cn(GUTTER, 'shrink-0')} />
                            {Array.from({ length: c }).map((_, ci) => (
                                <React.Fragment key={`ch-${ci}`}>
                                    {ci > 0 && colGapGhost(ci)}
                                    <div className="w-12 shrink-0">
                                        <GridHandle
                                            onInsert={() => onInsertCol?.(ci)}
                                            onDelete={() => onDeleteCol?.(ci)}
                                            canDelete={c > 1}
                                            insertTitle={`Insert a column here (pushes column ${ci + 1} right)`}
                                            deleteTitle="Delete this column"
                                        />
                                    </div>
                                </React.Fragment>
                            ))}
                            <div className="w-12 shrink-0 pl-1">
                                <GridHandle
                                    onInsert={() => onInsertCol?.(c)}
                                    onDelete={() => onDeleteCol?.(c - 1)}
                                    canDelete={c > 1}
                                    insertTitle="Add a column on the right"
                                    deleteTitle="Remove the rightmost column"
                                />
                            </div>
                        </div>
                    )}

                    {/* Column labels — 1, 2, 3… by default, click to rename */}
                    {showGutter && (
                        <div className={cn('flex items-stretch', tight ? 'gap-0' : 'gap-1.5')}>
                            <div className={cn(GUTTER, 'shrink-0')} />
                            {Array.from({ length: c }).map((_, ci) => (
                                <React.Fragment key={`cl-${ci}`}>
                                    {ci > 0 && colGapGhost(ci)}
                                    <GridLabelInput
                                        value={labelValue(colLabels, defCols, ci)}
                                        disabled={!onRenameCol}
                                        title="Column label — click to rename"
                                        onCommit={(val) => onRenameCol?.(ci, val)}
                                        className={cn(colLabelCls, tight && ci > 0 && '-ml-px')}
                                    />
                                </React.Fragment>
                            ))}
                        </div>
                    )}

                    {rows.map((rowStalls, ri) => (
                        <React.Fragment key={ri}>
                            {ri > 0 && rowGap(ri)}
                            <div className={cn('flex items-stretch', tight ? 'gap-0' : 'gap-1.5')}>
                                {/* Row handle + row label */}
                                {showGutter && (
                                    <div className={cn(GUTTER, 'shrink-0 flex items-center gap-1')}>
                                        {canEditGrid && (
                                            <GridHandle
                                                onInsert={() => onInsertRow?.(ri)}
                                                onDelete={() => onDeleteRow?.(ri)}
                                                canDelete={rowCount > 1}
                                                insertTitle={`Insert a row here (pushes this row down)`}
                                                deleteTitle="Delete this row"
                                            />
                                        )}
                                        <GridLabelInput
                                            value={labelValue(rowLabels, defRows, ri)}
                                            disabled={!onRenameRow}
                                            title="Row label — click to rename"
                                            onCommit={(val) => onRenameRow?.(ri, val)}
                                            className={cn(labelCls, tight && ri > 0 && '-mt-px')}
                                        />
                                    </div>
                                )}
                                {rowStalls.map((stall, ci) => {
                                    const type = stall.type || 'stall';
                                    const isStall = type === 'stall';
                                    const isPhysical = isStall || type === 'blocked';
                                    // A stall left pinned to a cancelled booking is free, whatever it
                                    // still says — shows cancelled before stalls were released on
                                    // cancel would otherwise keep showing those boxes as sold.
                                    const isBooked = isStall && isStallHeld(stall, liveBookingIds);
                                    const typeInfo = CELL_TYPE_MAP[type] || CELL_TYPE_MAP.stall;
                                    const label = isPhysical ? stall.number : '';
                                    // Colour-coded Empty box (or an old Office / Feed / Wash / Tack box).
                                    const look = cellAppearance(stall);
                                    const labelable = !!onLabelCell && type === 'empty';
                                    const showCenter = useCenterAisle && ci === leftCount;
                                    // Typing numbers replaces painting for the whole map.
                                    const paintable = !!onCellClick && !onRenameStall && !onLabelCell;
                                    const typeable = !!onRenameStall && isPhysical;
                                    const isDuplicate = isPhysical && !!stall.number && !!duplicateNumbers?.has(String(stall.number).toLowerCase());
                                    return (
                                        <React.Fragment key={stall.id}>
                                            {ci > 0 && !showCenter && colGap(ci)}
                                            {showCenter && (
                                                <div className="w-8 flex items-center justify-center">
                                                    <span className="text-[8px] uppercase tracking-widest text-muted-foreground/60">aisle</span>
                                                </div>
                                            )}
                                            <div
                                                onPointerDown={paintable ? (e) => { e.preventDefault(); paintingRef.current = true; onCellClick(stall.id); } : undefined}
                                                onPointerEnter={paintable ? () => { if (paintingRef.current) onCellClick(stall.id); } : undefined}
                                                title={isStall ? `${stall.number}${isBooked ? ' · booked' : ' · available'}` : (type === 'blocked' ? `${stall.number} · blocked` : (look?.label || typeInfo.label))}
                                                style={look?.fill ? { background: look.fill, borderColor: look.fill } : undefined}
                                                className={cn(
                                                    'relative flex items-center justify-center border text-[9px] font-mono font-semibold h-9 w-12 select-none',
                                                    look && 'border-solid',
                                                    look?.label && 'z-[2]',
                                                    // Tight: square corners + overlap borders so stalls read as one clean grid (fewer lines).
                                                    tight ? 'rounded-none' : 'rounded-md',
                                                    tight && ci > 0 && '-ml-px',
                                                    tight && ri > 0 && '-mt-px',
                                                    paintable && 'cursor-pointer hover:ring-2 hover:ring-primary/40 hover:z-10',
                                                    isDuplicate && 'ring-2 ring-amber-500 z-10',
                                                    isBooked ? 'bg-blue-600 text-white border-blue-700' : (look ? '' : typeInfo.cls)
                                                )}
                                            >
                                                {labelable ? (
                                                    <GridLabelInput
                                                        value={stall.label || ''}
                                                        onCommit={(val) => onLabelCell(stall.id, val)}
                                                        title="Type a word for this area (Arena, Restroom…) and press Enter"
                                                        className="h-full w-full min-w-0 bg-transparent text-center text-[9px] font-semibold text-inherit outline-none cursor-text placeholder:text-muted-foreground/40 hover:bg-primary/10 focus:absolute focus:left-1/2 focus:top-0 focus:-translate-x-1/2 focus:z-30 focus:w-40 focus:bg-background focus:text-foreground focus:border focus:border-primary focus:rounded-sm"
                                                        placeholder="label"
                                                    />
                                                ) : look?.label ? (
                                                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center whitespace-nowrap font-sans text-[11px] font-semibold" style={{ color: look.ink || undefined }}>{look.label}</span>
                                                ) : typeable ? (
                                                    <GridLabelInput
                                                        value={stall.number || ''}
                                                        onCommit={(val) => onRenameStall(stall.id, val)}
                                                        title="Stall number — click to type your own"
                                                        className="h-full w-full min-w-0 bg-transparent text-center text-[9px] font-mono font-semibold text-inherit outline-none cursor-text hover:bg-primary/10 focus:bg-primary/20"
                                                    />
                                                ) : label}
                                            </div>
                                        </React.Fragment>
                                    );
                                })}
                            </div>
                        </React.Fragment>
                    ))}

                    {/* Add a row at the very bottom — the move Robert asked for by name */}
                    {canEditGrid && (
                        <div className={cn('flex items-stretch', tight ? 'gap-0 pt-1' : 'gap-1.5')}>
                            <div className={cn(GUTTER, 'shrink-0 flex items-center justify-end pr-1')}>
                                <GridHandle
                                    onInsert={() => onInsertRow?.(rowCount)}
                                    onDelete={() => onDeleteRow?.(rowCount - 1)}
                                    canDelete={rowCount > 1}
                                    insertTitle="Add a row at the bottom"
                                    deleteTitle="Remove the bottom row"
                                />
                            </div>
                            <button
                                type="button"
                                onClick={() => onInsertRow?.(rowCount)}
                                className="flex-1 h-6 rounded-sm border border-dashed border-muted-foreground/30 text-[10px] text-muted-foreground hover:border-primary hover:text-primary hover:bg-primary/5 transition-colors"
                            >
                                + Add a row at the bottom
                            </button>
                        </div>
                    )}
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm bg-blue-600 border border-blue-700" /> Booked</span>
                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm border border-muted-foreground/40 bg-background" /> Stall</span>
                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm bg-orange-400" /> Aisle</span>
                <span className="flex items-center gap-1"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: 'linear-gradient(135deg,#bbf7d0 50%,#bfdbfe 50%)' }} /> Colour-coded Empty (Arena, Restroom…)</span>
            </div>
        </div>
    );
};

// ── Barn/Area Card ──

const BarnCard = ({ barn, onUpdate, onUpdateFields, onRemove, onDuplicate, showId, venueName = '', showName = '', liveBookingIds, moveInDate, moveOutDate, datesLocked, setMoveInDate, setMoveOutDate, setDatesLocked }) => {
    const { toast } = useToast();
    const [saveLayoutOpen, setSaveLayoutOpen] = useState(false);
    const [loadLayoutOpen, setLoadLayoutOpen] = useState(false);
    const fileInputRef = useRef(null);
    const [uploadingImage, setUploadingImage] = useState(false);
    const [paintType, setPaintType] = useState('stall');
    // Empty boxes can be coloured and named (Robert 11-09). Colour = paint with a colour;
    // label = click an Empty box and type a word on it.
    const [emptyColor, setEmptyColor] = useState('gray');
    const [emptyTool, setEmptyTool] = useState('color');
    // Starts closed so a long page is easy to scan; open it with the arrow.
    const [expanded, setExpanded] = useState(false);
    const [showLayout, setShowLayout] = useState(false);
    // Custom numbering: true = click a box to type its number; false = click to paint its type.
    const [editingNumbers, setEditingNumbers] = useState(true);
    const [fillStart, setFillStart] = useState('1001');
    const totalStalls = (barn.stalls || []).filter(s => (s.type || 'stall') === 'stall').length;
    const booked = (barn.stalls || []).filter(s => s.bookingId && (s.type || 'stall') === 'stall').length;
    const typeInfo = STALL_TYPES.find(t => t.id === barn.stallType) || STALL_TYPES[0];
    const TypeIcon = typeInfo.icon;

    // Rows × Columns layout. For older barns with only a count, derive sensible
    // defaults so the grid shows something until the organizer adjusts it.
    const cols = gridCols(barn);
    const rows = gridRows(barn);
    // Plain-language shape of the barn: "10 stall rows · 3 aisle rows · 99 stalls".
    const shape = describeGrid(barn.stalls || [], cols);
    // When locked the grid "holds still" — no painting, no row/col changes, no aisle edits.
    const locked = barn.layoutLocked || false;
    const readOnly = useContext(ReadOnlyContext);
    // Section lock — freezes the whole barn (inventory + its fees) once the organizer
    // is done with it. Separate from layoutLocked (which only holds the grid still).
    const sectionLocked = barn.locked || false;
    // Robert prefers the clean, tight layout (stalls punched up close, no aisle lines)
    // by default. Turning aisles on switches to the walkway/gap view.
    const showAisles = barn.showAisles || false;

    // Every reshape lands as ONE patch, so the barn never sits in a half-updated state
    // where stalls[] and layoutCols disagree.
    const applyPatch = (patch) => { if (patch) onUpdateFields(patch); };

    // Set an exact rows × columns from the number inputs. Boxes keep their (row, col)
    // coordinate, so painted aisles / offices and bookings never scramble.
    const setGrid = (nextRows, nextCols) => applyPatch(resizeGrid(barn, nextRows, nextCols));

    // Edge steppers — add/remove a single row (bottom) or column (right).
    const stepRows = (delta) => (delta > 0 ? applyPatch(insertRowAt(barn, rows)) : askDeleteRow(rows - 1));
    const stepCols = (delta) => (delta > 0 ? applyPatch(insertColAt(barn, cols)) : askDeleteCol(cols - 1));

    // Deleting a row / column that holds assigned stalls would silently drop those
    // exhibitors off the chart — always ask first.
    const askDeleteRow = (index) => {
        if (rows <= 1) return;
        const n = bookedInRow(barn, index);
        if (n > 0 && !window.confirm(`Row ${index + 1} has ${n} assigned stall${n > 1 ? 's' : ''}. Deleting it removes ${n === 1 ? 'that assignment' : 'those assignments'}. Continue?`)) return;
        applyPatch(deleteRowAt(barn, index));
    };
    const askDeleteCol = (index) => {
        if (cols <= 1) return;
        const n = bookedInCol(barn, index);
        if (n > 0 && !window.confirm(`Column ${index + 1} has ${n} assigned stall${n > 1 ? 's' : ''}. Deleting it removes ${n === 1 ? 'that assignment' : 'those assignments'}. Continue?`)) return;
        applyPatch(deleteColAt(barn, index));
    };

    // Custom row / column names (A, B… and 1, 2… by default). Stored on the barn and
    // shown identically on the Assign Stalls board and the printed chart.
    // In row-numbering mode the stall names are BUILT from these labels, so a rename
    // has to renumber the barn as well.
    const renameLine = (field, index, value) => {
        const arr = [...(barn[field] || [])];
        arr[index] = value;
        if (numberingMode(barn) !== NUMBERING_ROW) {
            onUpdate(field, arr);
            return;
        }
        const nextBarn = { ...barn, [field]: arr };
        onUpdateFields({
            [field]: arr,
            stalls: renumberStalls(barn.stalls || [], nextBarn, gridCols(barn)),
        });
    };
    const hasCustomLabels = (barn.rowLabels || []).some(Boolean) || (barn.colLabels || []).some(Boolean);

    // Copy a saved layout from the shared catalog into this barn. Only the shape
    // changes; the barn keeps its name, prices, dates and fees. Refused while
    // exhibitors are on its stalls — the new boxes would lose those assignments.
    const [pendingLayout, setPendingLayout] = useState(null);
    const loadSavedLayout = (row) => {
        if (barnHasAssignments(barn)) {
            toast({
                title: 'This barn has assigned stalls',
                description: 'Remove the stall assignments first, then load a layout.',
                variant: 'destructive',
            });
            return;
        }
        setPendingLayout(row); // asks first — see the confirm window below
    };
    const confirmLoadLayout = () => {
        const row = pendingLayout;
        setPendingLayout(null);
        if (!row) return;
        const label = `${row.facility_name} · ${row.barn_name}`;
        const patch = applyBarnLayout(barn, row.layout, uuidv4);
        if (!patch) {
            toast({ title: 'That layout can not be used', description: 'It looks damaged. Try another one.', variant: 'destructive' });
            return;
        }
        onUpdateFields(patch);
        setLoadLayoutOpen(false);
        toast({ title: 'Layout loaded', description: `${label} · ${patch.stallCount} stalls` });
    };

    // Switching scheme renames every stall in this barn at once. Going to Custom
    // starts from the numbers the barn shows now, so nothing jumps.
    const setNumberingMode = (mode) => {
        const nextBarn = { ...barn, numberingMode: mode };
        const source = mode === NUMBERING_CUSTOM ? seedCustomNumbers(barn.stalls || []) : (barn.stalls || []);
        onUpdateFields({
            numberingMode: mode,
            stalls: renumberStalls(source, nextBarn, gridCols(barn)),
        });
    };

    // Custom numbering: type a stall's number, fill a run from a start number, or reset.
    const isCustomNumbering = numberingMode(barn) === NUMBERING_CUSTOM;
    const duplicateNumbers = isCustomNumbering ? duplicateStallNumbers(barn.stalls || []) : new Set();
    const renameStall = (stallId, value) => applyPatch(setCustomNumber(barn, stallId, value));
    const applyFill = (direction = 'ltr') => {
        const patch = fillCustomSequence(barn, fillStart, direction);
        if (!patch) {
            toast({ title: 'Enter a starting number', description: 'For example 1001, or A101.', variant: 'destructive' });
            return;
        }
        applyPatch(patch);
    };

    // Paint a box's type, then renumber so stall numbers stay continuous and the
    // stall count reflects only the boxes that are actually stalls.
    const paintCell = (cellId) => {
        const updated = paintType === 'empty'
            // Empty takes the chosen colour ('none' = a plain empty box).
            ? paintEmptyCell(barn.stalls || [], cellId, emptyColor === 'none' ? null : emptyColor)
            : (barn.stalls || []).map(s => {
                if (s.id !== cellId) return s;
                // Any other type forgets the colour and word an Empty box carried.
                const next = { ...clearEmptyLook(s), type: paintType };
                if (paintType !== 'stall') next.bookingId = null; // rooms/blocked can't hold a booking
                return next;
            });
        const newStalls = renumberStalls(updated, barn, gridCols(barn));
        onUpdateFields({
            stalls: newStalls,
            stallCount: newStalls.filter(s => (s.type || 'stall') === 'stall').length,
        });
    };

    // Type a word on an Empty box. Only a picture: no numbers or stall counts change.
    const labelCell = (cellId, text) => onUpdateFields({ stalls: setCellLabel(barn.stalls || [], cellId, text) });

    // Aisle walkways drawn between columns/rows — toggling never touches stalls.
    const toggleAisle = (field, index) => {
        const cur = barn[field] || [];
        const next = cur.includes(index) ? cur.filter(i => i !== index) : [...cur, index].sort((a, b) => a - b);
        onUpdate(field, next);
    };

    // Barn floor-plan image — stored in the show_logos bucket, URL saved on the barn.
    const handleImageUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (!showId) {
            toast({ title: 'Save the show first', description: 'A show is needed before uploading images.', variant: 'destructive' });
            return;
        }
        setUploadingImage(true);
        try {
            const ext = file.name.split('.').pop();
            const filePath = `${showId}/barn_${barn.id}_${uuidv4()}.${ext}`;
            if (barn.layoutImageUrl) {
                const oldPath = barn.layoutImageUrl.split('/show_logos/').pop();
                if (oldPath) await supabase.storage.from('show_logos').remove([oldPath]);
            }
            const { error } = await supabase.storage.from('show_logos').upload(filePath, file, { cacheControl: '3600', upsert: false });
            if (error) throw error;
            const { data } = supabase.storage.from('show_logos').getPublicUrl(filePath);
            onUpdate('layoutImageUrl', data.publicUrl);
            toast({ title: 'Image uploaded', description: 'Remember to click Save All.' });
        } catch (err) {
            toast({ title: 'Upload failed', description: err.message, variant: 'destructive' });
        } finally {
            setUploadingImage(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleRemoveImage = async () => {
        if (barn.layoutImageUrl) {
            const oldPath = barn.layoutImageUrl.split('/show_logos/').pop();
            if (oldPath) await supabase.storage.from('show_logos').remove([oldPath]);
        }
        onUpdate('layoutImageUrl', '');
    };


    return (
        <Card className="border-l-4 border-l-primary">
            <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 flex-1">
                        <ExpandArrow expanded={expanded} title={expanded ? 'Minimize barn' : 'Open barn'} onToggle={() => setExpanded(!expanded)} />
                        <TypeIcon className="h-4 w-4 text-primary shrink-0" />
                        <Input
                            value={barn.name}
                            onChange={(e) => onUpdate('name', e.target.value)}
                            disabled={sectionLocked}
                            className="h-8 text-base font-semibold border-none shadow-none px-0 focus-visible:ring-0 max-w-xs"
                            placeholder="Barn/Area name..."
                        />
                        <Badge variant="outline" className="text-xs">
                            {totalStalls} unit{totalStalls !== 1 ? 's' : ''} ({booked} booked)
                        </Badge>
                    </div>
                    <div className="flex items-center gap-1">
                        <SectionLockToggle locked={sectionLocked} onToggle={() => onUpdate('locked', !sectionLocked)} />
                        <Button variant="ghost" size="icon" className="h-7 w-7" title="Duplicate this barn" disabled={sectionLocked} onClick={onDuplicate}>
                            <Copy className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10" disabled={sectionLocked} onClick={onRemove}>
                            <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                    </div>
                </div>
            </CardHeader>
            {expanded && (
                <CardContent className="pt-2">
                  <fieldset disabled={sectionLocked} className={cn('space-y-3 block min-w-0', sectionLocked && READONLY_FIELDS)}>
                    <MoveInOutCard
                        moveInDate={moveInDate}
                        moveOutDate={moveOutDate}
                        datesLocked={datesLocked}
                        setMoveInDate={setMoveInDate}
                        setMoveOutDate={setMoveOutDate}
                        setDatesLocked={setDatesLocked}
                    />
                    <div className="rounded-lg border border-dashed p-3 space-y-2">
                        <div className="flex items-center gap-2">
                            <Checkbox
                                id={`custom-dates-${barn.id}`}
                                checked={barn.useCustomDates || false}
                                onCheckedChange={(checked) => onUpdate('useCustomDates', !!checked)}
                            />
                            <Label htmlFor={`custom-dates-${barn.id}`} className="text-xs font-medium cursor-pointer">
                                This barn moves in/out on different dates than the show default above
                            </Label>
                        </div>
                        {barn.useCustomDates && (
                            <div className="flex flex-wrap items-end gap-4 pt-1">
                                <div className="space-y-1">
                                    <Label className="text-xs">Move-in date{barn.moveInDate && <span className="ml-1 font-normal text-muted-foreground">· {formatDateLong(barn.moveInDate)}</span>}</Label>
                                    <Input
                                        type="date"
                                        value={barn.moveInDate || ''}
                                        max={barn.moveOutDate || undefined}
                                        onChange={(e) => onUpdate('moveInDate', e.target.value)}
                                        className="h-8 text-xs w-44"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Move-out date{barn.moveOutDate && <span className="ml-1 font-normal text-muted-foreground">· {formatDateLong(barn.moveOutDate)}</span>}</Label>
                                    <Input
                                        type="date"
                                        value={barn.moveOutDate || ''}
                                        min={barn.moveInDate || undefined}
                                        onChange={(e) => onUpdate('moveOutDate', e.target.value)}
                                        className="h-8 text-xs w-44"
                                    />
                                </div>
                            </div>
                        )}
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="space-y-1">
                            <Label className="text-xs">Housing Type</Label>
                            <Select value={barn.stallType || 'standard'} onValueChange={(val) => onUpdate('stallType', val)}>
                                <SelectTrigger className="h-8 text-xs">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {STALL_TYPES.map(t => (
                                        <SelectItem key={t.id} value={t.id} className="text-xs">{t.name}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="space-y-1">
                            <Label className="text-xs"># of Stalls</Label>
                            <Input
                                type="number"
                                value={barn.stallCount || 0}
                                readOnly
                                disabled
                                title="Set by Rows × Columns in Barn Layout below"
                                className="h-8 text-xs bg-muted/50"
                            />
                        </div>
                        <div className="space-y-1">
                            <Label className="text-xs">Size</Label>
                            <Input
                                value={barn.stallSize || ''}
                                onChange={(e) => onUpdate('stallSize', e.target.value)}
                                className="h-8 text-xs"
                                placeholder="e.g., 10x10"
                            />
                        </div>
                    </div>
                    <div className="space-y-1">
                        <Label className="text-xs">Notes / Amenities</Label>
                        <Textarea
                            value={barn.notes || ''}
                            onChange={(e) => onUpdate('notes', e.target.value)}
                            className="text-xs min-h-[50px]"
                            placeholder="Water, electricity, fans, etc."
                        />
                    </div>

                    {/* Barn Layout — design the barn as a Rows × Columns grid of stalls */}
                    <div className="border-t pt-3">
                        <div className="flex items-center justify-between gap-2">
                            <button
                                type="button"
                                onClick={() => setShowLayout(o => !o)}
                                className="text-xs font-semibold text-muted-foreground hover:text-foreground flex items-center gap-1"
                            >
                                {showLayout ? '▾' : '▸'} Barn Layout ({booked}/{totalStalls} booked)
                                {locked && <Lock className="h-3 w-3 text-amber-600" />}
                            </button>
                            {showLayout && (
                                <div className="flex items-center gap-2">
                                    {/* Saving to the shared catalog changes nothing in this show, so it
                                        stays available even when the layout or show is locked. */}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-7 text-xs gap-1"
                                        onClick={() => setSaveLayoutOpen(true)}
                                    >
                                        <Save className="h-3.5 w-3.5" />
                                        Save layout
                                    </Button>
                                    {!readOnly && !locked && (
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            className="h-7 text-xs gap-1"
                                            onClick={() => setLoadLayoutOpen(true)}
                                        >
                                            <Search className="h-3.5 w-3.5" />
                                            Load saved layout
                                        </Button>
                                    )}
                                    {!readOnly && (
                                        <Button
                                            type="button"
                                            variant={locked ? 'default' : 'outline'}
                                            size="sm"
                                            className={cn('h-7 text-xs gap-1', locked && 'bg-amber-500 hover:bg-amber-600 text-white')}
                                            onClick={() => onUpdate('layoutLocked', !locked)}
                                        >
                                            <Lock className="h-3.5 w-3.5" />
                                            {locked ? 'Locked — click to edit' : 'Lock layout'}
                                        </Button>
                                    )}
                                </div>
                            )}
                        </div>
                        <LoadBarnLayoutDialog
                            open={loadLayoutOpen}
                            onOpenChange={setLoadLayoutOpen}
                            onPick={loadSavedLayout}
                        />
                        <AlertDialog open={!!pendingLayout} onOpenChange={(o) => { if (!o) setPendingLayout(null); }}>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Replace this barn's layout?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                        This barn will take the shape and stall numbers of
                                        {' '}<span className="font-semibold text-foreground">{pendingLayout ? `${pendingLayout.facility_name} · ${pendingLayout.barn_name}` : ''}</span>
                                        {pendingLayout ? ` (${pendingLayout.stall_count} stalls).` : '.'} Its prices, dates and fees stay as they are.
                                    </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction onClick={confirmLoadLayout}>Replace layout</AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>
                        <SaveBarnLayoutDialog
                            open={saveLayoutOpen}
                            onOpenChange={setSaveLayoutOpen}
                            barn={barn}
                            defaultFacility={venueName}
                            defaultLabel={showName}
                        />
                        {showLayout && (
                            <div className="mt-3 space-y-3 rounded-md border border-dashed bg-muted/30 p-3">
                                {/* Build the barn: Rows × Columns (+ optional center aisle) */}
                                <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                                    <div className="space-y-1">
                                        <Label className="text-xs">Rows (top → bottom)</Label>
                                        <div className="flex flex-wrap items-center gap-1">
                                            {/* Add or remove a row on the TOP or the BOTTOM (Robert 11-09). Adding on top pushes everything down. */}
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked} title="Add a row at the top — everything moves down one row"
                                                onClick={() => applyPatch(insertRowAt(barn, 0))}>
                                                <Plus className="h-3.5 w-3.5" /> Top
                                            </Button>
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked || rows <= 1} title="Remove the top row"
                                                onClick={() => askDeleteRow(0)}>
                                                <Minus className="h-3.5 w-3.5" /> Top
                                            </Button>
                                            <Input
                                                type="number"
                                                min={1}
                                                value={rows}
                                                disabled={locked}
                                                onChange={(e) => setGrid(e.target.value, cols)}
                                                className="h-8 text-xs w-14 text-center"
                                            />
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked || rows <= 1} title="Remove the bottom row"
                                                onClick={() => stepRows(-1)}>
                                                <Minus className="h-3.5 w-3.5" /> Bottom
                                            </Button>
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked} title="Add a row at the bottom — nothing above it moves"
                                                onClick={() => stepRows(1)}>
                                                <Plus className="h-3.5 w-3.5" /> Bottom
                                            </Button>
                                        </div>
                                    </div>
                                    <span className="pb-2 text-muted-foreground">×</span>
                                    <div className="space-y-1">
                                        <Label className="text-xs">Columns (left → right)</Label>
                                        <div className="flex flex-wrap items-center gap-1">
                                            {/* Add or remove a column on the LEFT or the RIGHT. Adding on the left pushes everything right. */}
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked} title="Add a column on the left — everything moves right one column"
                                                onClick={() => applyPatch(insertColAt(barn, 0))}>
                                                <Plus className="h-3.5 w-3.5" /> Left
                                            </Button>
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked || cols <= 1} title="Remove the leftmost column"
                                                onClick={() => askDeleteCol(0)}>
                                                <Minus className="h-3.5 w-3.5" /> Left
                                            </Button>
                                            <Input
                                                type="number"
                                                min={1}
                                                value={cols}
                                                disabled={locked}
                                                onChange={(e) => setGrid(rows, e.target.value)}
                                                className="h-8 text-xs w-14 text-center"
                                            />
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked || cols <= 1} title="Remove the rightmost column"
                                                onClick={() => stepCols(-1)}>
                                                <Minus className="h-3.5 w-3.5" /> Right
                                            </Button>
                                            <Button type="button" variant="outline" size="sm" className="h-8 px-2 shrink-0 gap-1 text-xs"
                                                disabled={locked} title="Add a column on the right — nothing to its left moves"
                                                onClick={() => stepCols(1)}>
                                                <Plus className="h-3.5 w-3.5" /> Right
                                            </Button>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 pb-2">
                                        <Checkbox
                                            id={`showaisles-${barn.id}`}
                                            checked={showAisles}
                                            disabled={locked}
                                            onCheckedChange={(checked) => onUpdate('showAisles', !!checked)}
                                        />
                                        <Label htmlFor={`showaisles-${barn.id}`} className="text-xs cursor-pointer">Show aisles</Label>
                                    </div>
                                    {showAisles && (
                                        <div className="flex items-center gap-2 pb-2">
                                            <Checkbox
                                                id={`aisle-${barn.id}`}
                                                checked={barn.centerAisle || false}
                                                disabled={locked}
                                                onCheckedChange={(checked) => onUpdate('centerAisle', !!checked)}
                                            />
                                            <Label htmlFor={`aisle-${barn.id}`} className="text-xs cursor-pointer">Center aisle</Label>
                                        </div>
                                    )}
                                </div>

                                {/* What the grid actually is, in words — the "13 rows" that showed
                                    only 10 rows of stalls was the confusing part. */}
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                    <span className="font-semibold text-primary">{shape.stalls} stalls</span>
                                    <span className="text-muted-foreground">
                                        · {shape.stallRows} stall row{shape.stallRows !== 1 ? 's' : ''}
                                        {shape.aisleRows > 0 && ` · ${shape.aisleRows} aisle row${shape.aisleRows !== 1 ? 's' : ''}`}
                                        {' '}· {shape.rows} × {shape.cols} = {shape.boxes} boxes
                                    </span>
                                    {hasCustomLabels && !locked && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                // Row-mode stall names are built from these labels,
                                                // so clearing them has to renumber too.
                                                const nextBarn = { ...barn, rowLabels: [], colLabels: [] };
                                                onUpdateFields({
                                                    rowLabels: [],
                                                    colLabels: [],
                                                    stalls: renumberStalls(barn.stalls || [], nextBarn, gridCols(barn)),
                                                });
                                            }}
                                            className="text-muted-foreground hover:text-primary underline ml-auto"
                                        >
                                            Reset row / column names
                                        </button>
                                    )}
                                </div>

                                {/* How stalls are named. Continuous counts straight through the
                                    barn; By row joins the row + column labels, so the name on the
                                    chart is the name the groom is looking for. */}
                                {!locked && (
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                        <span className="text-muted-foreground">Stall numbering:</span>
                                        {[
                                            { mode: NUMBERING_CONTINUOUS, label: 'Continuous' },
                                            { mode: NUMBERING_ROW, label: 'By row' },
                                            { mode: NUMBERING_CUSTOM, label: 'Custom' },
                                        ].map(({ mode, label }) => {
                                            const active = numberingMode(barn) === mode;
                                            const sample = renumberStalls(barn.stalls || [], { ...barn, numberingMode: mode }, gridCols(barn))
                                                .filter(s => s.number)
                                                .slice(0, 2)
                                                .map(s => s.number)
                                                .join(', ');
                                            return (
                                                <button
                                                    key={mode}
                                                    type="button"
                                                    onClick={() => setNumberingMode(mode)}
                                                    className={cn(
                                                        'px-2 py-1 rounded border transition-colors',
                                                        active
                                                            ? 'bg-primary text-primary-foreground border-primary'
                                                            : 'bg-background hover:bg-muted border-border text-muted-foreground',
                                                    )}
                                                >
                                                    {label}
                                                    {sample && <span className="opacity-70 ml-1">({sample}…)</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}

                                {/* Custom numbering tools — for facilities with their own labels (1001, 1002…) */}
                                {!locked && isCustomNumbering && (
                                    <div className="rounded-md border border-dashed p-3 space-y-2 text-xs">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-muted-foreground">Fill all stalls from:</span>
                                            <Input
                                                value={fillStart}
                                                onChange={(e) => setFillStart(e.target.value)}
                                                onKeyDown={(e) => { if (e.key === 'Enter') applyFill('ltr'); }}
                                                className="h-7 w-24 text-xs"
                                                placeholder="1001"
                                            />
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyFill('ltr')}>Fill left → right</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyFill('rtl')}>Fill right → left</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => applyFill('zigzag')} title="Row 1 left → right, row 2 right → left, and so on">Fill zigzag</Button>
                                            <span className="text-muted-foreground">(1001, 1002, 1003… each row top to bottom)</span>
                                            <button
                                                type="button"
                                                onClick={() => applyPatch(clearCustomNumbers(barn))}
                                                className="text-muted-foreground hover:text-primary underline ml-auto"
                                            >
                                                Reset custom numbers
                                            </button>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-muted-foreground">Click a box to:</span>
                                            <Button type="button" size="sm" className="h-7 text-xs" variant={editingNumbers ? 'default' : 'outline'} onClick={() => setEditingNumbers(true)}>Type its number</Button>
                                            <Button type="button" size="sm" className="h-7 text-xs" variant={editingNumbers ? 'outline' : 'default'} onClick={() => setEditingNumbers(false)}>Paint its type</Button>
                                        </div>
                                        {duplicateNumbers.size > 0 && (
                                            <p className="text-amber-600 dark:text-amber-400">
                                                Two or more stalls share a number ({[...duplicateNumbers].slice(0, 5).join(', ')}{duplicateNumbers.size > 5 ? '…' : ''}). Give each stall its own number so the chart is clear.
                                            </p>
                                        )}
                                    </div>
                                )}

                                {locked ? (
                                    /* Locked — read-only notice instead of the paint palette */
                                    <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200 dark:border-amber-700">
                                        <Lock className="h-3.5 w-3.5 shrink-0" />
                                        Layout is locked and held in place. Click <span className="font-semibold">"Locked — click to edit"</span> above to make changes.
                                    </div>
                                ) : (
                                    <>
                                        {/* Paint palette — pick a type, then click boxes to set them */}
                                        {!(isCustomNumbering && editingNumbers) && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-xs text-muted-foreground mr-1">Click a box to set it as:</span>
                                            {PAINT_TYPES.map(t => (
                                                <Button
                                                    key={t.id}
                                                    type="button"
                                                    variant={paintType === t.id ? 'default' : 'outline'}
                                                    size="sm"
                                                    className="h-7 text-xs"
                                                    onClick={() => setPaintType(t.id)}
                                                >
                                                    {t.label}
                                                </Button>
                                            ))}
                                        </div>
                                        )}

                                        {/* Empty boxes can be colour-coded and named — draw the arena, restrooms, vet clinic… around the barn. */}
                                        {!(isCustomNumbering && editingNumbers) && paintType === 'empty' && (
                                            <div className="rounded-md border border-dashed bg-background/60 p-2 space-y-2">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="text-xs text-muted-foreground mr-1">Click a box to:</span>
                                                    <Button type="button" size="sm" className="h-7 text-xs" variant={emptyTool === 'color' ? 'default' : 'outline'} onClick={() => setEmptyTool('color')}>Paint with a colour</Button>
                                                    <Button type="button" size="sm" className="h-7 text-xs" variant={emptyTool === 'label' ? 'default' : 'outline'} onClick={() => setEmptyTool('label')}>Type a label</Button>
                                                </div>
                                                {emptyTool === 'color' ? (
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className="text-xs text-muted-foreground mr-1">Colour:</span>
                                                        <button
                                                            type="button" title="No colour (plain empty box)"
                                                            onClick={() => setEmptyColor('none')}
                                                            className={cn('h-6 w-6 rounded-sm border border-dashed border-muted-foreground/50 text-[9px] text-muted-foreground', emptyColor === 'none' && 'ring-2 ring-primary ring-offset-1')}
                                                        >none</button>
                                                        {EMPTY_COLORS.map(c => (
                                                            <button
                                                                key={c.id} type="button" title={c.name}
                                                                onClick={() => setEmptyColor(c.id)}
                                                                style={{ background: c.hex }}
                                                                className={cn('h-6 w-6 rounded-sm border border-black/10', emptyColor === c.id && 'ring-2 ring-primary ring-offset-1')}
                                                            />
                                                        ))}
                                                        <span className="text-[11px] text-muted-foreground">Drag across boxes to colour a whole area, then switch to “Type a label” and write one word in the middle.</span>
                                                    </div>
                                                ) : (
                                                    <p className="text-[11px] text-muted-foreground">Click a coloured Empty box, type a word (Arena, Restroom, Vet Clinic…) and press Enter. Only Empty boxes take a label.</p>
                                                )}
                                            </div>
                                        )}

                                        <p className="text-[11px] text-muted-foreground">
                                            {showAisles
                                                ? <>Tip: click a <span className="font-medium text-orange-500">thin gap between boxes</span> to draw an aisle — stalls aren't removed.</>
                                                : <>Clean layout — stalls packed close, no aisle lines. Tick <span className="font-medium">Show aisles</span> to add walkways.</>}
                                            {' '}Use the small <span className="font-mono font-semibold">+</span> / <span className="font-mono font-semibold">−</span> beside any row or column to add or delete just that one, and click a
                                            {' '}<span className="font-medium text-foreground">row (A, B…)</span> or <span className="font-medium text-foreground">column (1, 2…)</span> name to rename it.
                                        </p>
                                    </>
                                )}

                                {/* The barn diagram (boxes = the barn) — click to paint types. Locked = view only. */}
                                <StallMap
                                    stalls={barn.stalls}
                                    liveBookingIds={liveBookingIds}
                                    cols={cols}
                                    centerAisle={barn.centerAisle}
                                    tight={!showAisles}
                                    onCellClick={locked ? undefined : paintCell}
                                    onRenameStall={locked || !isCustomNumbering || !editingNumbers ? undefined : renameStall}
                                    onLabelCell={locked || paintType !== 'empty' || emptyTool !== 'label' || (isCustomNumbering && editingNumbers) ? undefined : labelCell}
                                    duplicateNumbers={duplicateNumbers}
                                    aisleCols={barn.aisleCols || []}
                                    aisleRows={barn.aisleRows || []}
                                    onToggleAisleCol={locked ? undefined : (i) => toggleAisle('aisleCols', i)}
                                    onToggleAisleRow={locked ? undefined : (i) => toggleAisle('aisleRows', i)}
                                    rowLabels={barn.rowLabels || []}
                                    colLabels={barn.colLabels || []}
                                    onRenameRow={locked ? undefined : (i, v) => renameLine('rowLabels', i, v)}
                                    onRenameCol={locked ? undefined : (i, v) => renameLine('colLabels', i, v)}
                                    onInsertRow={locked ? undefined : (i) => applyPatch(insertRowAt(barn, i))}
                                    onDeleteRow={locked ? undefined : askDeleteRow}
                                    onInsertCol={locked ? undefined : (i) => applyPatch(insertColAt(barn, i))}
                                    onDeleteCol={locked ? undefined : askDeleteCol}
                                />

                                {/* Optional reference image — a separate picture to copy the layout from */}
                                <div className="border-t pt-3 space-y-2">
                                    <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                                    <div className="flex items-center gap-2">
                                        <Label className="text-xs text-muted-foreground">Reference image (optional)</Label>
                                        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => fileInputRef.current?.click()} disabled={uploadingImage}>
                                            {uploadingImage ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <ImagePlus className="h-3 w-3 mr-1" />}
                                            {barn.layoutImageUrl ? 'Replace' : 'Upload'}
                                        </Button>
                                        {barn.layoutImageUrl && (
                                            <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-destructive" onClick={handleRemoveImage} disabled={uploadingImage}>
                                                <Trash2 className="h-3 w-3 mr-1" /> Remove
                                            </Button>
                                        )}
                                    </div>
                                    {barn.layoutImageUrl && (
                                        <button type="button" onClick={() => window.open(barn.layoutImageUrl, '_blank')} title="Click to view full size">
                                            <img
                                                src={barn.layoutImageUrl}
                                                alt="Barn reference"
                                                className="max-h-32 rounded-md border bg-background hover:opacity-90 transition"
                                            />
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                  </fieldset>
                </CardContent>
            )}
        </Card>
    );
};

// ── RV Area Card ──
// One component, two faces:
//   variant="inventory" → only the physical inventory (spots, hookup, power, notes)
//   variant="fees"       → only the money (pricing model + price, timing, late/early fees, overflow)
// The Inventory tab builds the spots; the Fees tab prices them — they never mix.

const RvAreaCard = ({ rvArea, onUpdate, onRemove, otherRvAreas = [], venueName = '', showName = '', extraRvFees = [], onAddFee, bookings = [], variant = 'inventory', moveInDate, moveOutDate, datesLocked, setMoveInDate, setMoveOutDate, setDatesLocked }) => {
    // Starts closed (Robert/Denish 11-07) so a long page is easy to scan; open it with the arrow.
    const [expanded, setExpanded] = useState(false);
    const { toast } = useToast();
    // Inventory and fees lock independently: locking the area in the Inventory tab
    // must not freeze its price in the Fees tab, and vice-versa.
    const lockField = variant === 'inventory' ? 'locked' : 'feeLocked';
    const sectionLocked = rvArea[lockField] || false;

    // Custom spot numbers (1001, 1002…) — there is no RV map yet, so they are typed
    // in a simple list. Each is stored on its spot and follows it; bookings stay put.
    const [showSpotNumbers, setShowSpotNumbers] = useState(false);
    const [fillStart, setFillStart] = useState('1001');
    const rvSpots = variant === 'inventory' ? ensureRvSpots(rvArea).spots : [];
    const rvDuplicates = duplicateRvNumbers(rvSpots);
    const hasCustomSpotNumbers = rvSpots.some(s => s.customNumber);
    const rvPerRow = Math.max(1, Number(rvArea.layoutPerRow) || 10);
    // Camping types: edits write the list AND keep spotCount/hookup/power on the area in step.
    // The grid is NOT touched: its size lives in layoutCells, so typing a type count never adds,
    // removes or re-figures spots. An older area gets its grid size pinned here on its first edit.
    const assignedByType = assignedCountByType(rvSpots);
    // The area total (spotCount) is the spots that can really be sold on the grid, never the sum of the typed counts.
    const sellableNow = variant === 'inventory' ? sellableRvSpotCount(rvSpots) : (Number(rvArea.spotCount) || 0);
    const saveCampingTypes = (types, spotsNow = rvSpots) => {
        const fields = areaFieldsFromTypes(types);
        if (variant === 'inventory') {
            fields.spotCount = sellableRvSpotCount(spotsNow);
            if (rvArea.layoutCells === undefined || rvArea.layoutCells === null) onUpdate('layoutCells', spotsNow.length);
        }
        Object.entries(fields).forEach(([k, v]) => onUpdate(k, v));
    };
    // Every change to the grid saves the spots AND the new sellable total together.
    const writeSpots = (next) => {
        onUpdate('spots', next);
        onUpdate('spotCount', sellableRvSpotCount(next));
    };
    // Delete a camping type — refused while live bookings point at it. Painted spots just lose the paint.
    const deleteCampingType = (typeId) => {
        const guard = campingTypeDeleteBlock(campingTypes, typeId, bookings);
        if (guard.blocked) {
            toast({ title: "This camping type can't be deleted yet", description: guard.reason, variant: 'destructive' });
            return;
        }
        if (rvSpots.some(s => s.campingTypeId === typeId)) {
            onUpdate('spots', rvSpots.map(s => {
                if (s.campingTypeId !== typeId) return s;
                const { campingTypeId: _c, ...rest } = s;
                return rest;
            }));
        }
        saveCampingTypes(removeCampingType(campingTypes, typeId));
    };
    const editCampingType = (typeId, patch) => saveCampingTypes(updateCampingType(campingTypes, typeId, patch));
    const campingTypes = getCampingTypes(rvArea);
    // Saved RV layouts (shared catalog): save this area's shape, or copy one in.
    const [saveRvOpen, setSaveRvOpen] = useState(false);
    const [loadRvOpen, setLoadRvOpen] = useState(false);
    const [pendingRv, setPendingRv] = useState(null);
    const pickSavedRv = (row) => {
        const bookedTypes = Object.values(bookedQtyByType(campingTypes, bookings)).reduce((n, q) => n + q, 0);
        if (campingTypes.length > 1 && bookedTypes > 0) {
            toast({ title: 'This area has camping type bookings', description: 'Cancel or move them first, then load a saved layout.', variant: 'destructive' });
            return;
        }
        if (rvAreaHasAssignments({ spots: rvSpots })) {
            toast({ title: 'This area has exhibitors on its spots', description: 'Move them to another area first, then load a saved layout.', variant: 'destructive' });
            return;
        }
        setLoadRvOpen(false);
        setPendingRv(row);
    };
    const confirmLoadRv = () => {
        const patch = applyRvLayout(rvArea, pendingRv?.layout, (i) => newCampingType(rvArea.id, i).id);
        setPendingRv(null);
        if (!patch) { toast({ title: 'That layout cannot be used', variant: 'destructive' }); return; }
        Object.entries(patch).forEach(([k, v]) => onUpdate(k, v));
        toast({ title: 'Layout loaded', description: `${patch.spotCount} spots and ${patch.campingTypes.length} camping type${patch.campingTypes.length === 1 ? '' : 's'}.` });
    };
    const typeById = Object.fromEntries(campingTypes.map(t => [t.id, t]));
    const [rvTool, setRvTool] = useState('number');
    // How big the spots are drawn in this editor only (Robert 11-03). Never saved: it does not touch the layout, the printed chart or the public chart.
    // A slider now (Robert 11-09): 10% to 200% (12-16), 100% = the old Normal size.
    const [rvZoom, setRvZoom] = useState(100);
    // Upright spot = 56x96px; a sideways (90°) spot is the same box turned: 96x56px (Robert 12-16).
    // An area with any turned spot is drawn with no gaps so spots can line up edge to edge (Robert 12-17).
    const rvAreaTurned = rvSpots.some(s => s?.rotation || s?.stackOf);
    const rvCellSize = (spot) => (spot?.rotation === 90 ? 'h-12 w-24' : 'h-24 w-12');
    // Colour-coded Empty spots, like the barn map: pick a colour, drag across spots, then type a word.
    const [rvEmptyColor, setRvEmptyColor] = useState('gray');
    const rvScrollRef = useRef(null);
    const fitRvWidth = () => {
        const el = rvScrollRef.current;
        const inner = el?.firstElementChild;
        if (!el || !inner) return;
        const natural = inner.getBoundingClientRect().width / (rvZoom / 100);
        if (natural) setRvZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.floor((el.clientWidth / natural) * 100))));
    };
    const rvPaintingRef = useRef(false);
    // "Select & rotate" tool (Robert 12-16): spots you picked, and whether a drag is adding or removing.
    const [rvSelected, setRvSelected] = useState(() => new Set());
    const rvSelModeRef = useRef(null);
    const toggleRvSelected = (id, mode) => setRvSelected(prev => {
        const next = new Set(prev);
        if (mode === 'remove') next.delete(id); else next.add(id);
        return next;
    });
    useEffect(() => {
        const stop = () => { rvPaintingRef.current = false; rvSelModeRef.current = null; };
        window.addEventListener('pointerup', stop);
        return () => window.removeEventListener('pointerup', stop);
    }, []);
    const [paintTypeId, setPaintTypeId] = useState(null);
    const paintType = campingTypes.find(t => t.id === paintTypeId) || campingTypes[0];
    // Grow or shrink the grid only. Camping type counts are separate and are left as they are.
    const resizeGrid = (kind) => {
        // kind = 'add-row-top', 'remove-column-left', … (side defaults to bottom / right).
        const [verb, what, side] = kind.split('-');
        const fn = { 'add-row': addRvRow, 'add-column': addRvColumn, 'remove-row': removeRvRow, 'remove-column': removeRvColumn }[`${verb}-${what}`];
        const grown = fn(rvArea, side);
        if (!grown) {
            toast({ title: "Can't remove that", description: 'An exhibitor is on one of those spots (or the grid is already at its smallest). Move them first.', variant: 'destructive' });
            return;
        }
        onUpdate('layoutCells', grown.spots.length);
        onUpdate('layoutPerRow', grown.perRow);
        onUpdate('layoutRoadsAfter', grown.roadsAfter || []);
        writeSpots(grown.spots);
        toast({ title: `${what === 'row' ? 'Row' : 'Column'} ${verb === 'add' ? 'added' : 'removed'}${side ? ` (${side})` : ''}`, description: `The grid now has ${grown.spots.length} spots (${sellableRvSpotCount(grown.spots)} can be sold). Camping type counts did not change.` });
    };
    // Painting never lowers a typed count, but a type cannot have more painted spots than its count: raise it.
    const paintSpot = (spotId) => {
        const next = paintCampingType(rvSpots, spotId, paintType);
        writeSpots(next);
        const painted = assignedCountByType(next);
        const raised = campingTypes.map(t => ((painted[t.id] || 0) > (Number(t.count) || 0) ? { ...t, count: painted[t.id] } : t));
        if (raised.some((t, i) => t !== campingTypes[i])) saveCampingTypes(raised, next);
    };
    const rvRoads = rvArea.layoutRoadsAfter || [];
    const toggleRoad = (rowIndex) => onUpdate('layoutRoadsAfter',
        rvRoads.includes(rowIndex) ? rvRoads.filter(i => i !== rowIndex) : [...rvRoads, rowIndex].sort((x, y) => x - y));
    // Paint a spot as a colour-coded Empty one. Drag-safe: a booked spot is skipped quietly while sweeping.
    const paintEmptySpot = (spot, announce = false) => {
        if (spot.bookingId) {
            if (announce) toast({ title: 'That spot is booked', description: 'Move the exhibitor to another spot first.', variant: 'destructive' });
            return;
        }
        const next = paintRvEmpty(rvArea, spot.id, rvEmptyColor === 'none' ? null : rvEmptyColor);
        if (next) writeSpots(next);
    };
    const labelSpot = (spotId, text) => onUpdate('spots', setRvSpotLabel(rvArea, spotId, text));
    const setSpotType = (spotId, type) => {
        const next = setRvSpotType(rvArea, spotId, type);
        if (!next) {
            toast({ title: 'That spot is booked', description: 'Move the exhibitor to another spot first.', variant: 'destructive' });
            return;
        }
        writeSpots(next);
    };
    // Rows of cells: a cell is a spot plus any spots stacked below / beside it (Robert 12-17).
    const rvRows = rvRowCells(rvSpots, rvPerRow);
    // Put a new spot below / beside every picked spot. New spots take the next free numbers.
    const addStacked = (dir) => {
        const next = addRvStackedSpots(rvArea, [...rvSelected], dir);
        if (!next) return;
        onUpdate('layoutCells', next.length);
        writeSpots(next);
        setRvSelected(new Set());
        toast({ title: `${rvSelected.size} spot${rvSelected.size === 1 ? '' : 's'} added ${dir}`, description: 'They took the next free numbers.' });
    };
    // Delete the picked spots from the grid (Robert 12-19). Spots after them close up; refused when an exhibitor is on one.
    const clearPickedSpots = () => {
        const ids = [...rvSelected];
        if (!ids.length) return;
        const result = clearRvSpots(rvArea, ids);
        if (!result) {
            toast({ title: "Can't clear that", description: 'An exhibitor is on one of those spots (or on a spot stacked on it). Move them first.', variant: 'destructive' });
            return;
        }
        const before = rvSpots.length;
        onUpdate('layoutCells', result.spots.length);
        onUpdate('layoutRoadsAfter', result.roadsAfter || []);
        writeSpots(result.spots);
        setRvSelected(new Set());
        toast({ title: `${ids.length} spot${ids.length === 1 ? '' : 's'} cleared`, description: `The grid now has ${result.spots.length} spots (was ${before}). Camping type counts did not change.` });
    };
    // ── Back / Forward (Robert 12-19) ──
    // Every change to the grid (spots, size, roadways) is remembered while this page is open (last 50).
    // Back / Forward put the layout shape back; exhibitors are never moved by it: if bookings on the
    // spots changed since, Back stops there instead of guessing.
    const rvHistRef = useRef({ undo: [], redo: [], last: null, key: '', restoring: false, pushedAt: 0 });
    const [rvHistTick, setRvHistTick] = useState(0);
    const rvHotRef = useRef(false);
    const rvTakeSnap = () => ({
        spots: ensureRvSpots(rvArea).spots,
        layoutCells: rvArea.layoutCells,
        layoutPerRow: rvArea.layoutPerRow,
        layoutRoadsAfter: rvArea.layoutRoadsAfter || [],
    });
    // What counts as "a layout change": everything except who is booked on a spot.
    const rvSnapKey = (s) => JSON.stringify([s.spots.map(({ bookingId: _b, ...rest }) => rest), s.layoutCells ?? null, s.layoutPerRow ?? null, s.layoutRoadsAfter]);
    const rvBookingSig = (spots) => JSON.stringify(spots.filter(s => s.bookingId).map(s => [s.id, s.bookingId]));
    useEffect(() => {
        if (variant !== 'inventory') return;
        const h = rvHistRef.current;
        const snap = rvTakeSnap();
        const key = rvSnapKey(snap);
        if (h.last === null) { h.last = snap; h.key = key; return; }
        if (key !== h.key) {
            if (h.restoring) h.restoring = false;
            else if (Date.now() - h.pushedAt > 150) {
                // (a change that lands in several renders back to back is still ONE step)
                h.undo.push(h.last);
                if (h.undo.length > 50) h.undo.shift();
                h.redo = [];
                h.pushedAt = Date.now();
                setRvHistTick(t => t + 1);
            }
            h.key = key;
        }
        h.last = snap;
    }, [rvArea]); // eslint-disable-line react-hooks/exhaustive-deps
    const rvRestore = (snap) => {
        const h = rvHistRef.current;
        if (rvBookingSig(snap.spots) !== rvBookingSig(ensureRvSpots(rvArea).spots)) {
            h.undo = []; h.redo = [];
            setRvHistTick(t => t + 1);
            toast({ title: "Can't go back any further", description: 'Exhibitors were moved on these spots since then. Back never moves an exhibitor.', variant: 'destructive' });
            return false;
        }
        const liveTypeIds = new Set(campingTypes.map(t => t.id));
        const spots = snap.spots.map(s => {
            if (!s.campingTypeId || liveTypeIds.has(s.campingTypeId)) return s;
            const { campingTypeId: _c, ...rest } = s;
            return rest;
        });
        if (rvSnapKey({ ...snap, spots }) !== h.key) h.restoring = true;
        onUpdate('layoutCells', snap.layoutCells ?? spots.length);
        if (snap.layoutPerRow !== undefined) onUpdate('layoutPerRow', snap.layoutPerRow);
        onUpdate('layoutRoadsAfter', snap.layoutRoadsAfter || []);
        writeSpots(spots);
        setRvSelected(new Set());
        return true;
    };
    const rvUndo = () => {
        const h = rvHistRef.current;
        const prev = h.undo[h.undo.length - 1];
        if (!prev) return;
        const current = h.last;
        if (!rvRestore(prev)) return;
        h.undo.pop();
        h.redo.push(current);
        setRvHistTick(t => t + 1);
    };
    const rvRedo = () => {
        const h = rvHistRef.current;
        const next = h.redo[h.redo.length - 1];
        if (!next) return;
        const current = h.last;
        if (!rvRestore(next)) return;
        h.redo.pop();
        h.undo.push(current);
        setRvHistTick(t => t + 1);
    };
    const rvCanUndo = rvHistRef.current.undo.length > 0;
    const rvCanRedo = rvHistRef.current.redo.length > 0;
    // Cmd/Ctrl+Z = Back, Cmd/Ctrl+Shift+Z (or Ctrl+Y) = Forward, Delete = Clear spots. Only while the
    // mouse is over this editor and the cursor is not in a text box.
    const rvKeysRef = useRef(null);
    rvKeysRef.current = { rvUndo, rvRedo, clearPickedSpots, tool: rvTool, picked: rvSelected.size, active: expanded && variant === 'inventory' && !rvArea.layoutLocked && !sectionLocked };
    useEffect(() => {
        const onKey = (e) => {
            const k = rvKeysRef.current;
            if (!k?.active || !rvHotRef.current) return;
            const el = e.target;
            if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
            const mod = e.metaKey || e.ctrlKey;
            const key = e.key.toLowerCase();
            if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) k.rvRedo(); else k.rvUndo(); }
            else if (mod && key === 'y') { e.preventDefault(); k.rvRedo(); }
            else if ((e.key === 'Delete' || e.key === 'Backspace') && k.tool === 'select' && k.picked) { e.preventDefault(); k.clearPickedSpots(); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    const renameSpot = (spotId, value) => {
        const next = setRvCustomNumber(rvArea, spotId, value);
        if (next) onUpdate('spots', next);
    };
    const applySpotFill = () => {
        const next = fillRvSequence(rvArea, fillStart);
        if (!next) {
            toast({ title: 'Enter a starting number', description: 'For example 1001, or A101.', variant: 'destructive' });
            return;
        }
        onUpdate('spots', next);
    };

    return (
        <Card className={cn('border-l-4 border-l-cyan-500', rvArea.isOverflow && 'border-l-amber-500 bg-amber-50/30 dark:bg-amber-950/10')}>
            <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 flex-1">
                        <ExpandArrow expanded={expanded} title={expanded ? 'Minimize area' : 'Open area'} onToggle={() => setExpanded(!expanded)} />
                        <Car className={cn('h-4 w-4 shrink-0', rvArea.isOverflow ? 'text-amber-600' : 'text-cyan-600')} />
                        {variant === 'inventory' ? (
                            <Input
                                value={rvArea.name}
                                onChange={(e) => onUpdate('name', e.target.value)}
                                disabled={sectionLocked}
                                className="h-8 text-base font-semibold border-none shadow-none px-0 focus-visible:ring-0 max-w-xs"
                                placeholder="RV area name..."
                            />
                        ) : (
                            // Fees view — name the fee itself; the area name stays on the badge.
                            <>
                                <Input
                                    value={rvArea.feeLabel || ''}
                                    onChange={(e) => onUpdate('feeLabel', e.target.value)}
                                    disabled={sectionLocked}
                                    placeholder={rvArea.name || 'RV Area'}
                                    title="Name this fee — leave blank to use the area name"
                                    className="h-8 text-base font-semibold border-none shadow-none px-0 focus-visible:ring-0 max-w-xs bg-transparent"
                                />
                                <Badge variant="outline" className="text-[10px] font-normal">{rvArea.name || 'RV Area'}</Badge>
                            </>
                        )}
                        <Badge variant="outline" className="text-xs">
                            {sellableNow} spots
                        </Badge>
                        {rvArea.isOverflow && (
                            <Badge className="text-xs bg-amber-500 text-white">Overflow</Badge>
                        )}
                        {rvArea.maxLength > 0 && (
                            <Badge variant="outline" className="text-xs">Max {rvArea.maxLength}ft</Badge>
                        )}
                    </div>
                    <div className="flex items-center gap-1">
                        <SectionLockToggle locked={sectionLocked} onToggle={() => onUpdate(lockField, !sectionLocked)} />
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10" disabled={sectionLocked} onClick={onRemove}>
                            <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                    </div>
                </div>
            </CardHeader>
            {expanded && variant === 'inventory' && (
                <CardContent className="pt-2">
                  <fieldset disabled={sectionLocked} className={cn('space-y-3 block', sectionLocked && READONLY_FIELDS)}>
                    <MoveInOutCard
                        moveInDate={moveInDate}
                        moveOutDate={moveOutDate}
                        datesLocked={datesLocked}
                        setMoveInDate={setMoveInDate}
                        setMoveOutDate={setMoveOutDate}
                        setDatesLocked={setDatesLocked}
                    />
                    {/* Robert 11-02: one RV area, many camping types — each type is a box. */}
                    <div className="space-y-3">
                        {campingTypes.map((t, ti) => (
                            <div key={t.id} className="rounded-md border p-3 space-y-3" style={{ borderLeftWidth: 4, borderLeftColor: CAMPING_TYPE_HEX[t.color] || CAMPING_TYPE_HEX.sky }}>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-semibold shrink-0">Camping Type {ti + 1}</span>
                                    <Input
                                        value={t.label || ''}
                                        onChange={(e) => editCampingType(t.id, { label: e.target.value })}
                                        className="h-7 text-xs max-w-[220px]"
                                        placeholder="Label (e.g. Full Hookup 50A)"
                                    />
                                    <Badge variant="outline" className="text-[10px] font-normal ml-auto" title="Spots painted on the grid with this type">
                                        Assigned on grid: {assignedByType[t.id] || 0} of {t.count || 0}
                                    </Badge>
                                    <Button type="button" variant="ghost" size="sm" className="h-7 text-xs gap-1" onClick={() => saveCampingTypes(duplicateCampingType(rvArea.id, campingTypes, t.id))}>
                                        <Copy className="h-3.5 w-3.5" /> Duplicate
                                    </Button>
                                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10" disabled={campingTypes.length <= 1} title={campingTypes.length <= 1 ? 'An RV area needs at least one camping type' : 'Delete this camping type'} onClick={() => deleteCampingType(t.id)}>
                                        <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                    <div className="space-y-1">
                                        <Label className="text-xs"># of Camping Spots</Label>
                                        <Input
                                            type="number"
                                            min={0}
                                            value={t.count || 0}
                                            onChange={(e) => editCampingType(t.id, { count: Math.max(0, parseInt(e.target.value) || 0) })}
                                            className="h-8 text-xs"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-xs">Hookup Type</Label>
                                        <Select value={t.hookupType || 'full'} onValueChange={(val) => editCampingType(t.id, { hookupType: val })}>
                                            <SelectTrigger className="h-8 text-xs">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {RV_HOOKUP_TYPES.map(h => (
                                                    <SelectItem key={h.id} value={h.id} className="text-xs">{h.name}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                    <div className="space-y-1">
                                        <Label className="text-xs">Power Type</Label>
                                        <Select value={t.powerType || '50amp'} onValueChange={(val) => editCampingType(t.id, { powerType: val })}>
                                            <SelectTrigger className="h-8 text-xs">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                {RV_POWER_TYPES.filter(h => !h.legacy || h.id === t.powerType).map(h => (
                                                    <SelectItem key={h.id} value={h.id} className="text-xs">{h.name}</SelectItem>
                                                ))}
                                            </SelectContent>
                                        </Select>
                                    </div>
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Notes</Label>
                                    <Textarea
                                        value={t.notes || ''}
                                        onChange={(e) => editCampingType(t.id, { notes: e.target.value })}
                                        className="text-xs min-h-[50px]"
                                        placeholder="Water hookups, dump station, etc."
                                    />
                                </div>
                            </div>
                        ))}
                        <div className="flex items-center justify-between">
                            <Button type="button" variant="outline" size="sm" className="h-8 text-xs gap-1" onClick={() => saveCampingTypes([...campingTypes, newCampingType(rvArea.id, campingTypes.length)])}>
                                <Plus className="h-3.5 w-3.5" /> Add Camping Type
                            </Button>
                            <span className="text-xs text-muted-foreground text-right">
                                Total: {sellableNow} spots in this area
                                {rvSpots.length > sellableNow && ` (${rvSpots.length - sellableNow} are roadway, empty or blocked)`}
                                {campingTypeTotal(campingTypes) !== sellableNow && (
                                    <span className="block text-amber-600">Camping types add up to {campingTypeTotal(campingTypes)}, but the grid has {sellableNow} spots that can be sold.</span>
                                )}
                                {campingTypes.length > 1 && sellableNow > Object.values(assignedByType).reduce((n, q) => n + q, 0) && (
                                    <span className="block">{sellableNow - Object.values(assignedByType).reduce((n, q) => n + q, 0)} not painted with a camping type yet.</span>
                                )}
                            </span>
                        </div>
                    </div>

                    {/* Custom spot numbers — for facilities that label their own sites */}
                    {(rvArea.spotCount || 0) > 0 && (
                        <div className="border-t pt-3 space-y-2">
                            <button
                                type="button"
                                onClick={() => setShowSpotNumbers(v => !v)}
                                className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                            >
                                {showSpotNumbers ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                                Spot numbers
                                <span className="font-normal opacity-70">
                                    ({rvSpots.slice(0, 2).map(s => s.number).join(', ')}…{hasCustomSpotNumbers ? ' custom' : ''})
                                </span>
                            </button>
                            {showSpotNumbers && (
                                <div className="rounded-md border border-dashed p-3 space-y-3 text-xs">
                                    <div className="flex flex-wrap items-center justify-end gap-2">
                                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setSaveRvOpen(true)}>Save layout</Button>
                                        {!rvArea.layoutLocked && (
                                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => setLoadRvOpen(true)}>Load saved layout</Button>
                                        )}
                                        {otherRvAreas.length > 0 && !rvArea.layoutLocked && (
                                            <Select
                                                value=""
                                                onValueChange={(id) => {
                                                    const src = otherRvAreas.find(r => r.id === id);
                                                    if (!src) return;
                                                    const copy = copyRvLayout(src, rvArea);
                                                    onUpdate('layoutPerRow', copy.layoutPerRow);
                                                    onUpdate('layoutRoadsAfter', copy.layoutRoadsAfter);
                                                    writeSpots(copy.spots);
                                                    toast({ title: 'Layout copied', description: `Copied from ${src.name || 'the other RV area'}.` });
                                                }}
                                            >
                                                <SelectTrigger className="h-7 w-52 text-xs"><SelectValue placeholder="Copy layout from…" /></SelectTrigger>
                                                <SelectContent>
                                                    {otherRvAreas.map(r => <SelectItem key={r.id} value={r.id}>{r.name || 'RV area'}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        )}
                                        <Button
                                            type="button" size="sm"
                                            variant={rvArea.layoutLocked ? 'default' : 'outline'}
                                            className={cn('h-7 text-xs gap-1', rvArea.layoutLocked && 'bg-amber-500 hover:bg-amber-600 text-white')}
                                            onClick={() => onUpdate('layoutLocked', !rvArea.layoutLocked)}
                                        >
                                            <Lock className="h-3.5 w-3.5" />
                                            {rvArea.layoutLocked ? 'Locked — click to edit' : 'Lock layout'}
                                        </Button>
                                    </div>
                                    <fieldset disabled={!!rvArea.layoutLocked} className="space-y-3 min-w-0 border-0 p-0 m-0 disabled:opacity-70"
                                        onPointerEnter={() => { rvHotRef.current = true; }} onPointerLeave={() => { rvHotRef.current = false; }}>
                                    <div className="flex flex-wrap items-center gap-2" data-hist={rvHistTick}>
                                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1" disabled={!rvCanUndo}
                                            title="Back: undo the last layout change (Ctrl/Cmd+Z)" onClick={rvUndo}><Undo2 className="h-3.5 w-3.5" /> Back</Button>
                                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1" disabled={!rvCanRedo}
                                            title="Forward: put back what Back undid (Ctrl/Cmd+Shift+Z)" onClick={rvRedo}>Forward <Redo2 className="h-3.5 w-3.5" /></Button>
                                        <span className="text-muted-foreground">Made a mistake? Back puts the layout as it was. It never moves an exhibitor.</span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-muted-foreground">Fill all spots from:</span>
                                        <Input
                                            value={fillStart}
                                            onChange={(e) => setFillStart(e.target.value)}
                                            onKeyDown={(e) => { if (e.key === 'Enter') applySpotFill(); }}
                                            className="h-7 w-24 text-xs"
                                            placeholder="1001"
                                        />
                                        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={applySpotFill}>Fill</Button>
                                        <span className="text-muted-foreground">(1001, 1002, 1003…)</span>
                                        {hasCustomSpotNumbers && (
                                            <button
                                                type="button"
                                                onClick={() => onUpdate('spots', clearRvCustomNumbers(rvArea))}
                                                className="text-muted-foreground hover:text-primary underline ml-auto"
                                            >
                                                Reset custom numbers
                                            </button>
                                        )}
                                    </div>
                                    <p className="text-muted-foreground">Or click any spot below and type its own number, then press Enter.</p>
                                    {/* Robert 11-01: RV sites are long, so draw them as tall rectangles in rows, like the barn map. */}
                                    <div className="flex items-center gap-2">
                                        <span className="text-muted-foreground">Spots per row:</span>
                                        <Input
                                            type="number" min={1} max={40}
                                            value={rvPerRow}
                                            onChange={(e) => onUpdate('layoutPerRow', Math.min(40, Math.max(1, parseInt(e.target.value) || 1)))}
                                            className="h-7 w-16 text-xs"
                                        />
                                        <span className="text-muted-foreground">Grid: {rvSpots.length} spots. Camping type counts do not change it. New spots start with no camping type.</span>
                                    </div>
                                    {/* Add or remove a row / column on any of the four sides (Robert 11-09), like the barn map. */}
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                        <div className="flex flex-wrap items-center gap-1">
                                            <span className="text-muted-foreground mr-1">Rows:</span>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Add a row at the top — everything moves down" onClick={() => resizeGrid('add-row-top')}><Plus className="h-3 w-3" /> Top</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Add a row at the bottom" onClick={() => resizeGrid('add-row-bottom')}><Plus className="h-3 w-3" /> Bottom</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Remove the top row" onClick={() => resizeGrid('remove-row-top')}><Minus className="h-3 w-3" /> Top</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Remove the bottom row" onClick={() => resizeGrid('remove-row-bottom')}><Minus className="h-3 w-3" /> Bottom</Button>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-1">
                                            <span className="text-muted-foreground mr-1">Columns:</span>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Add a column on the left — everything moves right" onClick={() => resizeGrid('add-column-left')}><Plus className="h-3 w-3" /> Left</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Add a column on the right" onClick={() => resizeGrid('add-column-right')}><Plus className="h-3 w-3" /> Right</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Remove the leftmost column" onClick={() => resizeGrid('remove-column-left')}><Minus className="h-3 w-3" /> Left</Button>
                                            <Button type="button" variant="outline" size="sm" className="h-7 text-xs gap-1" title="Remove the rightmost column" onClick={() => resizeGrid('remove-column-right')}><Minus className="h-3 w-3" /> Right</Button>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-muted-foreground">Click a spot to:</span>
                                        {[['number', 'Type its number'], ['empty', 'Colour an empty area'], ['label', 'Type a label'], ['clear', 'Make a normal spot'], ['blocked', 'Mark blocked'], ['roadway', 'Mark roadway'], ['power', 'Camping type'], ['rotate', 'Rotate spot'], ['select', 'Select & rotate']].map(([key, label]) => (
                                            <Button
                                                key={key} type="button" size="sm" className="h-7 text-xs"
                                                variant={rvTool === key ? 'default' : 'outline'}
                                                onClick={() => { setRvTool(key); if (key !== 'select') setRvSelected(new Set()); }}
                                            >{label}</Button>
                                        ))}
                                    </div>
                                    {rvTool === 'select' && (
                                        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/30 p-2">
                                            <span className="text-muted-foreground">Click or drag across spots to pick them, then turn them together.</span>
                                            <span className="font-semibold">{rvSelected.size} selected</span>
                                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs"
                                                onClick={() => setRvSelected(new Set(rvSpots.map(s => s.id)))}>Select all</Button>
                                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={!rvSelected.size}
                                                title="Un-pick everything (the spots stay in the grid)" onClick={() => setRvSelected(new Set())}>Unpick</Button>
                                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs gap-1 border-destructive/50 text-destructive hover:bg-destructive/10" disabled={!rvSelected.size}
                                                title="Delete the picked spots from the grid. The spots after them close up." onClick={clearPickedSpots}>
                                                <Trash2 className="h-3 w-3" /> Clear spots</Button>
                                            <span className="text-muted-foreground ml-2">Turn to:</span>
                                            {[[0, 'Upright'], [90, 'Sideways'], [45, '45°'], [-45, '-45°']].map(([deg, label]) => (
                                                <Button key={deg} type="button" size="sm" className="h-7 text-xs" disabled={!rvSelected.size}
                                                    onClick={() => { const next = setRvSpotRotation(rvArea, [...rvSelected], deg); if (next) writeSpots(next); }}>{label}</Button>
                                            ))}
                                            <span className="text-muted-foreground ml-2">Add a spot:</span>
                                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={!rvSelected.size}
                                                title="A new spot under each picked spot" onClick={() => addStacked('below')}>Below</Button>
                                            <Button type="button" size="sm" variant="outline" className="h-7 text-xs" disabled={!rvSelected.size}
                                                title="A new spot to the right of each picked spot" onClick={() => addStacked('beside')}>Beside</Button>
                                        </div>
                                    )}
                                    {rvTool === 'power' && (
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-muted-foreground">Camping type:</span>
                                            {campingTypes.map((t, ti) => (
                                                <Button key={t.id} type="button" size="sm" className="h-7 text-xs gap-1.5"
                                                    variant={paintType?.id === t.id ? 'default' : 'outline'}
                                                    onClick={() => setPaintTypeId(t.id)}>
                                                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: CAMPING_TYPE_HEX[t.color] }} />
                                                    {t.label || `Type ${ti + 1}`} ({assignedByType[t.id] || 0}/{t.count || 0})
                                                </Button>
                                            ))}
                                            <span className="text-muted-foreground">Click spots to paint them with this type. Click again to clear.</span>
                                        </div>
                                    )}
                                    {rvTool === 'empty' && (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-muted-foreground mr-1">Colour:</span>
                                            <button type="button" title="No colour (plain empty spot)" onClick={() => setRvEmptyColor('none')}
                                                className={cn('h-6 w-6 rounded-sm border border-dashed border-muted-foreground/50 text-[9px] text-muted-foreground', rvEmptyColor === 'none' && 'ring-2 ring-primary ring-offset-1')}>none</button>
                                            {EMPTY_COLORS.map(c => (
                                                <button key={c.id} type="button" title={c.name} onClick={() => setRvEmptyColor(c.id)} style={{ background: c.hex }}
                                                    className={cn('h-6 w-6 rounded-sm border border-black/10', rvEmptyColor === c.id && 'ring-2 ring-primary ring-offset-1')} />
                                            ))}
                                            <span className="text-muted-foreground">Drag across spots to colour a whole area, then pick “Type a label” and write one word in the middle. Empty spots are never sold.</span>
                                        </div>
                                    )}
                                    {rvTool === 'label' && <p className="text-muted-foreground">Click a coloured empty spot, type a word (Arena, Restroom…) and press Enter. Only empty spots take a label.</p>}
                                    {/* Slider instead of Small / Normal / Large (Robert 11-09). Only changes how big the spots look here. */}
                                    <GridZoomBar zoom={rvZoom} setZoom={setRvZoom} onFit={fitRvWidth} />
                                    {/* No inner scroll box: the grid grows down the page so the whole chart is visible. */}
                                    <div ref={rvScrollRef} className="overflow-x-auto pb-1 w-full max-w-full min-w-0">
                                      <div style={rvZoom !== 100 ? { zoom: rvZoom / 100 } : undefined} className={cn('inline-block min-w-full', rvZoom < ZOOM_TINY && 'grid-tiny')}>
                                        {rvRows.map((row, ri) => (
                                            <React.Fragment key={ri}>
                                                <div className={cn('flex items-start', rvAreaTurned ? 'gap-0' : 'gap-1.5')}>
                                                    {row.map(cell => {
                                                      const renderOne = (spot) => {
                                                        const tilt = rvTiltStyle(spot);
                                                        const el = (() => {
                                                        const cellSize = rvCellSize(spot);
                                                        // A gap is what is left when spots are cleared out of a row: it takes room, shows nothing.
                                                        if (spot.gap) return <div key={spot.id} className={cn(cellSize, 'shrink-0')} aria-hidden="true" />;
                                                        const dup =rvDuplicates.has(String(spot.number).toLowerCase());
                                                        if (rvTool === 'select') {
                                                            const picked = rvSelected.has(spot.id);
                                                            return (
                                                                <button
                                                                    key={spot.id} type="button"
                                                                    title={picked ? 'Picked - click to unpick' : 'Click or drag to pick'}
                                                                    onPointerDown={(e) => { e.preventDefault(); rvSelModeRef.current = picked ? 'remove' : 'add'; toggleRvSelected(spot.id, rvSelModeRef.current); }}
                                                                    onPointerEnter={() => { if (rvSelModeRef.current) toggleRvSelected(spot.id, rvSelModeRef.current); }}
                                                                    className={cn(
                                                                        cellSize, 'shrink-0 rounded-sm border text-center text-[10px] font-mono font-semibold select-none touch-none',
                                                                        spot.bookingId ? 'bg-blue-600 text-white border-blue-700'
                                                                            : spot.type === 'roadway' ? 'bg-amber-200/70 border-amber-400/60 text-amber-800'
                                                                                : spot.type === 'blocked' ? 'bg-muted text-muted-foreground border-muted-foreground/40'
                                                                                    : spot.type === 'empty' ? 'bg-muted/30 border-dashed border-muted-foreground/30 text-muted-foreground/60'
                                                                                        : 'bg-background border-muted-foreground/40',
                                                                        picked && 'ring-2 ring-primary ring-offset-1',
                                                                        picked && !spot.bookingId && 'bg-primary/15',
                                                                    )}
                                                                >{spot.type === 'blocked' ? 'Blocked' : spot.type === 'roadway' ? 'Road' : spot.type === 'empty' ? 'Empty' : spot.number}</button>
                                                            );
                                                        }
                                                        if (rvTool === 'rotate') {
                                                            // Each click turns the spot one step: upright -> sideways -> 45° -> -45° -> upright.
                                                            const turned = !!spot.rotation;
                                                            return (
                                                                <button
                                                                    key={spot.id} type="button"
                                                                    title={`Click to turn: ${spot.rotation === 90 ? 'sideways → 45°' : spot.rotation === 45 ? '45° → -45°' : spot.rotation === -45 ? '-45° → upright' : 'upright → sideways'}`}
                                                                    onClick={() => { const next = setRvSpotRotation(rvArea, spot.id, nextRvRotation(spot.rotation)); if (next) writeSpots(next); }}
                                                                    className={cn(
                                                                        cellSize, 'shrink-0 rounded-sm border text-center text-[10px] font-mono font-semibold hover:ring-2 hover:ring-primary/40',
                                                                        spot.bookingId ? 'bg-blue-600 text-white border-blue-700'
                                                                            : spot.type === 'roadway' ? 'bg-amber-200/70 border-amber-400/60 text-amber-800'
                                                                                : spot.type === 'blocked' ? 'bg-muted text-muted-foreground border-muted-foreground/40'
                                                                                    : spot.type === 'empty' ? 'bg-muted/30 border-dashed border-muted-foreground/30 text-muted-foreground/60'
                                                                                        : 'bg-background border-muted-foreground/40',
                                                                        turned && 'ring-1 ring-primary/50',
                                                                    )}
                                                                >{spot.type === 'blocked' ? 'Blocked' : spot.type === 'roadway' ? 'Road' : spot.type === 'empty' ? 'Empty' : spot.number}</button>
                                                            );
                                                        }
                                                        if (rvTool === 'power') {
                                                            if (spot.type) return <div key={spot.id} className={cn(cellSize, 'shrink-0 rounded-sm border border-dashed bg-muted/30 opacity-50')} />;
                                                            const ct = typeById[spot.campingTypeId];
                                                            return (
                                                                <button
                                                                    key={spot.id} type="button"
                                                                    onClick={() => paintSpot(spot.id)}
                                                                    style={ct ? { background: CAMPING_TYPE_HEX[ct.color] + '33', borderColor: CAMPING_TYPE_HEX[ct.color] } : undefined}
                                                                    className={cn(
                                                                        cellSize, 'shrink-0 rounded-sm border text-center text-[10px] font-mono font-semibold flex flex-col items-center justify-center gap-1',
                                                                        !ct && 'bg-background border-muted-foreground/40 hover:border-primary',
                                                                    )}
                                                                ><span>{spot.number}</span>{spot.amps && <span>{spot.amps}A</span>}</button>
                                                            );
                                                        }
                                                        const look = cellAppearance(spot);
                                                        if (rvTool === 'empty') {
                                                            // Colour tool: click or drag to paint a spot as a coloured Empty one.
                                                            return (
                                                                <button
                                                                    key={spot.id} type="button"
                                                                    title={spot.bookingId ? 'Booked - move the exhibitor first' : 'Click or drag to colour'}
                                                                    onPointerDown={(e) => { e.preventDefault(); rvPaintingRef.current = true; paintEmptySpot(spot, true); }}
                                                                    onPointerEnter={() => { if (rvPaintingRef.current) paintEmptySpot(spot); }}
                                                                    style={look?.fill && !spot.bookingId ? { background: look.fill, borderColor: look.fill } : undefined}
                                                                    className={cn(
                                                                        'relative', cellSize, 'shrink-0 rounded-sm border text-center text-[10px] font-mono font-semibold select-none touch-none',
                                                                        spot.bookingId ? 'bg-blue-600 text-white border-blue-700'
                                                                            : spot.type === 'blocked' ? 'bg-muted text-muted-foreground border-muted-foreground/40'
                                                                                : spot.type === 'roadway' ? 'bg-amber-200/70 border-amber-400/60 text-amber-800'
                                                                                    : spot.type === 'empty' ? (look?.fill ? '' : 'bg-muted/30 border-dashed border-muted-foreground/30 text-muted-foreground/60')
                                                                                        : 'bg-background border-muted-foreground/40 hover:border-primary',
                                                                    )}
                                                                >{spot.type === 'blocked' ? 'Blocked' : spot.type === 'roadway' ? 'Road' : spot.type === 'empty' ? (look?.label ? <span className="pointer-events-none absolute inset-0 flex items-center justify-center whitespace-nowrap font-sans text-[11px] font-semibold" style={{ color: look.ink || undefined }}>{look.label}</span> : '') : spot.number}</button>
                                                            );
                                                        }
                                                        if (rvTool === 'label') {
                                                            if (spot.type === 'empty') {
                                                                return (
                                                                    <div key={spot.id} style={look?.fill ? { background: look.fill, borderColor: look.fill } : undefined}
                                                                        className={cn('relative', cellSize, 'shrink-0 rounded-sm border', !look?.fill && 'bg-muted/30 border-dashed border-muted-foreground/30')}>
                                                                        <GridLabelInput
                                                                            value={spot.label || ''}
                                                                            onCommit={(val) => labelSpot(spot.id, val)}
                                                                            title="Type a word for this area and press Enter"
                                                                            placeholder="label"
                                                                            className="h-full w-full min-w-0 bg-transparent text-center text-[10px] font-semibold outline-none cursor-text placeholder:text-muted-foreground/40 hover:bg-primary/10 focus:absolute focus:left-1/2 focus:top-1/2 focus:-translate-x-1/2 focus:-translate-y-1/2 focus:z-30 focus:h-8 focus:w-40 focus:bg-background focus:border focus:border-primary focus:rounded-sm"
                                                                        />
                                                                    </div>
                                                                );
                                                            }
                                                            return <div key={spot.id} className={cn(cellSize, 'shrink-0 rounded-sm border border-dashed bg-muted/30 opacity-50')} />;
                                                        }
                                                        if (rvTool === 'clear') {
                                                            return (
                                                                <button
                                                                    key={spot.id} type="button"
                                                                    title={spot.bookingId ? 'Booked - move the exhibitor first' : (spot.type ? 'Click to make it a normal spot' : 'Already a normal spot')}
                                                                    disabled={!spot.type}
                                                                    onClick={() => setSpotType(spot.id, null)}
                                                                    style={look?.fill ? { background: look.fill, borderColor: look.fill } : undefined}
                                                                    className={cn(cellSize, 'shrink-0 rounded-sm border text-center text-[10px] font-mono font-semibold', spot.type ? 'hover:ring-2 hover:ring-primary/40' : 'bg-background border-muted-foreground/40 opacity-60')}
                                                                >{spot.type ? (look?.label || (spot.type === 'blocked' ? 'Blocked' : spot.type === 'roadway' ? 'Road' : '')) : spot.number}</button>
                                                            );
                                                        }
                                                        if (rvTool !== 'number') {
                                                            // Blocked / Roadway tool: spots become buttons you click to flip.
                                                            const t = spot.type;
                                                            return (
                                                                <button
                                                                    key={spot.id} type="button"
                                                                    title={spot.bookingId ? 'Booked - move the exhibitor first' : (t === rvTool ? 'Click to make it a normal spot' : 'Click to mark ' + rvTool)}
                                                                    onClick={() => setSpotType(spot.id, t === rvTool ? null : rvTool)}
                                                                    className={cn(
                                                                        cellSize, 'shrink-0 rounded-sm border text-center text-[10px] font-mono font-semibold',
                                                                        spot.bookingId ? 'bg-blue-600 text-white border-blue-700'
                                                                            : t === 'blocked' ? 'bg-muted text-muted-foreground border-muted-foreground/40 [background-image:repeating-linear-gradient(45deg,transparent,transparent_5px,rgba(0,0,0,0.12)_5px,rgba(0,0,0,0.12)_6px)]'
                                                                                : t === 'roadway' ? 'bg-amber-200/70 border-amber-400/60 text-amber-800 [background-image:repeating-linear-gradient(0deg,transparent,transparent_8px,rgba(180,83,9,0.25)_8px,rgba(180,83,9,0.25)_10px)]'
                                                                            : t === 'empty' ? 'bg-muted/30 border-dashed border-muted-foreground/30 text-muted-foreground/60'
                                                                                    : 'bg-background border-muted-foreground/40 hover:border-primary',
                                                                    )}
                                                                >{t === 'blocked' ? 'Blocked' : t === 'roadway' ? 'Road' : t === 'empty' ? 'Empty' : spot.number}</button>
                                                            );
                                                        }
                                                        if (spot.type) {
                                                            return (
                                                                <div key={spot.id}
                                                                    style={look?.fill ? { background: look.fill, borderColor: look.fill } : undefined}
                                                                    className={cn(
                                                                    'relative', cellSize, 'shrink-0 rounded-sm border flex items-center justify-center text-[10px] font-mono text-muted-foreground/70',
                                                                    look?.fill && 'border-solid',
                                                                    spot.type === 'roadway' ? 'bg-amber-200/70 border-amber-400/60 text-amber-800 [background-image:repeating-linear-gradient(0deg,transparent,transparent_8px,rgba(180,83,9,0.25)_8px,rgba(180,83,9,0.25)_10px)]' : spot.type === 'blocked' ? 'bg-muted border-muted-foreground/40 [background-image:repeating-linear-gradient(45deg,transparent,transparent_5px,rgba(0,0,0,0.12)_5px,rgba(0,0,0,0.12)_6px)]' : (look?.fill ? '' : 'bg-muted/30 border-dashed border-muted-foreground/30'),
                                                                )}>{spot.type === 'blocked' ? 'Blocked' : spot.type === 'roadway' ? 'Road' : (look?.label ? <span className="pointer-events-none absolute inset-0 flex items-center justify-center whitespace-nowrap font-sans text-[11px] font-semibold" style={{ color: look.ink || undefined }}>{look.label}</span> : '')}</div>
                                                            );
                                                        }
                                                        return (
                                                            <GridLabelInput
                                                                key={spot.id}
                                                                value={spot.number}
                                                                title={spot.bookingId ? 'Spot number (booked)' : 'Spot number - click to type your own'}
                                                                onCommit={(val) => renameSpot(spot.id, val)}
                                                                className={cn(
                                                                    cellSize, 'shrink-0 rounded-sm border text-center text-[11px] font-mono font-semibold outline-none focus:border-primary focus:bg-primary/10',
                                                                    spot.bookingId ? 'bg-blue-600 text-white border-blue-700' : 'bg-background border-muted-foreground/40',
                                                                    dup && 'ring-2 ring-amber-500',
                                                                )}
                                                            />
                                                        );
                                                        })();
                                                        // A 45° / -45° spot is drawn tilted inside its own space.
                                                        // The number is drawn again, upright, on top (the spot's own text is hidden
                                                        // by .rv-tilt-in in index.css, and shown while typing into it).
                                                        if (!tilt) return el;
                                                        const tiltLabel = spot.type === 'blocked' ? 'Blocked' : spot.type === 'roadway' ? 'Road' : spot.type === 'empty' ? '' : spot.number;
                                                        return (
                                                            <div key={spot.id} className="rv-tilt relative shrink-0" style={{ margin: tilt.margin }}>
                                                                <div className="rv-tilt-in" style={{ transform: tilt.transform }}>{el}</div>
                                                                <span className="rv-tilt-num pointer-events-none absolute inset-0 flex items-center justify-center text-[10px] font-mono font-semibold"
                                                                    style={{ color: spot.bookingId ? '#fff' : '#0f172a' }}>{tiltLabel}</span>
                                                            </div>
                                                        );
                                                      };
                                                      // A cell with stacked spots: the spot and those "below" it in a column, those "beside" it to the right.
                                                      if (cell.length === 1) return renderOne(cell[0]);
                                                      const below = [cell[0], ...cell.slice(1).filter(x => x.stackDir !== 'beside')];
                                                      const beside = cell.slice(1).filter(x => x.stackDir === 'beside');
                                                      return (
                                                          <div key={cell[0].id} className="flex items-start shrink-0">
                                                              <div className="flex flex-col">{below.map(renderOne)}</div>
                                                              {beside.map(renderOne)}
                                                          </div>
                                                      );
                                                    })}
                                                </div>
                                                {/* Roadway between this row and the next - click the strip to remove it. */}
                                                {ri < rvRows.length - 1 && (rvRoads.includes(ri) ? (
                                                    <button
                                                        type="button" title="Click to remove this roadway"
                                                        onClick={() => toggleRoad(ri)}
                                                        className="my-1 h-5 w-full rounded-sm bg-amber-200/70 dark:bg-amber-500/20 border border-amber-400/60 text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300"
                                                    >Roadway (click to remove)</button>
                                                ) : (
                                                    <button
                                                        type="button" title="Add a roadway here"
                                                        onClick={() => toggleRoad(ri)}
                                                        className="my-0.5 h-3 w-full text-[9px] leading-none text-muted-foreground/50 hover:text-primary hover:bg-primary/5 rounded-sm"
                                                    >+ roadway</button>
                                                ))}
                                            </React.Fragment>
                                        ))}
                                      </div>
                                    </div>
                                    </fieldset>
                                    {rvDuplicates.size > 0 && (
                                        <p className="text-amber-600 dark:text-amber-400">
                                            Two or more spots share a number ({[...rvDuplicates].slice(0, 5).join(', ')}{rvDuplicates.size > 5 ? '…' : ''}). Give each spot its own number.
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                  </fieldset>
                  <SaveRvLayoutDialog open={saveRvOpen} onOpenChange={setSaveRvOpen} rvArea={rvArea} defaultFacility={venueName} defaultLabel={showName} />
                  <LoadRvLayoutDialog open={loadRvOpen} onOpenChange={setLoadRvOpen} onPick={pickSavedRv} />
                  <AlertDialog open={!!pendingRv} onOpenChange={(o) => { if (!o) setPendingRv(null); }}>
                      <AlertDialogContent>
                          <AlertDialogHeader>
                              <AlertDialogTitle>Replace this RV area's layout?</AlertDialogTitle>
                              <AlertDialogDescription>
                                  This area will take the grid and camping types of{' '}
                                  <span className="font-semibold text-foreground">{pendingRv ? `${pendingRv.facility_name} · ${pendingRv.area_name}` : ''}</span>
                                  {pendingRv ? ` (${pendingRv.spot_count} spots).` : '.'} Its name, dates and fees stay as they are.
                              </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction onClick={confirmLoadRv}>Replace layout</AlertDialogAction>
                          </AlertDialogFooter>
                      </AlertDialogContent>
                  </AlertDialog>
                </CardContent>
            )}
            {expanded && variant === 'fees' && (
                <CardContent className="pt-2">
                  <fieldset disabled={sectionLocked} className={cn('space-y-3 block', sectionLocked && READONLY_FIELDS)}>
                    <p className="text-xs text-muted-foreground">
                        Pricing for this area now lives in the RV Fees list below — add a fee and pick this area under "Applies to".
                    </p>
                    {getCampingTypes(rvArea).length > 1 && (
                        <div className="rounded-md border divide-y text-xs">
                            {rvPriceUnits([rvArea]).map(u => {
                                const fees = expandRvFeesForTypes([rvArea], extraRvFees);
                                const night = nightlyRateForRvArea(u.id, fees);
                                const flat = flatRateForRvArea(u.id, fees);
                                const t = getCampingTypes(rvArea).find(x => x.id === u.id);
                                return (
                                    <div key={u.id} className="flex flex-wrap items-center gap-2 px-3 py-2" style={{ borderLeft: `4px solid ${CAMPING_TYPE_HEX[t?.color] || CAMPING_TYPE_HEX.sky}` }}>
                                        <span className="font-medium">{u.typeLabel}</span>
                                        <span className="text-muted-foreground">{u.spotCount} spots · {RV_HOOKUP_TYPES.find(h => h.id === u.hookupType)?.name || u.hookupType} · {RV_POWER_TYPES.find(h => h.id === u.powerType)?.name || u.powerType}</span>
                                        <span className="ml-auto font-semibold">
                                            {night > 0 || flat > 0
                                                ? [night > 0 ? `$${night}/night` : null, flat > 0 ? `$${flat} flat` : null].filter(Boolean).join(' + ')
                                                : (onAddFee
                                                    ? <button type="button" className="text-amber-600 font-normal underline" onClick={() => onAddFee([u.id])}>No fee yet - Add fee</button>
                                                    : <span className="text-amber-600 font-normal">No fee yet</span>)}
                                        </span>
                                    </div>
                                );
                            })}
                            <p className="px-3 py-2 text-muted-foreground">Each camping type is priced by the fees that apply to it. Pick a camping type under "Applies to" to give it its own price.</p>
                        </div>
                    )}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="space-y-1">
                            <Label className="text-xs">Max RV Length (ft)</Label>
                            <Input
                                type="number"
                                min={0}
                                value={rvArea.maxLength || ''}
                                onChange={(e) => onUpdate('maxLength', parseInt(e.target.value) || 0)}
                                className="h-8 text-xs"
                                placeholder="0 = no limit"
                            />
                        </div>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                        <Checkbox
                            checked={rvArea.isOverflow || false}
                            onCheckedChange={(checked) => onUpdate('isOverflow', checked)}
                        />
                        <Label className="text-xs">
                            Overflow lot — only used when primary RV areas are full
                        </Label>
                    </div>
                  </fieldset>
                </CardContent>
            )}
        </Card>
    );
};

// ── Supply Item Card ──

// Two faces, like the RV card:
//   variant="inventory" → stock on hand, sold, remaining (the count)
//   variant="fees"       → price, unit, fee details, pre-bedding (the money)
const SupplyItemCard = ({ item, onUpdate, onRemove, variant = 'fees', sold = 0 }) => {
    // Stock (Inventory tab) and price (Fees tab) each carry their own lock.
    const lockField = variant === 'inventory' ? 'locked' : 'feeLocked';
    const locked = item[lockField] || false;

    if (variant === 'inventory') {
        const stock = item.stockQty || 0;
        const remaining = stock - sold;
        // Below Min Level (when set) or the old 10%-of-stock fallback — same rule
        // the Analytics view's Low Inventory table uses, so this badge and that
        // table never disagree about what counts as low.
        const isLow = item.minLevel != null ? remaining <= item.minLevel : remaining <= Math.max(1, Math.ceil(stock * 0.1));
        return (
            <div className={cn('p-3 border rounded-lg bg-background border-l-4 border-l-amber-500', locked && 'opacity-70')}>
                <div className="flex flex-wrap items-center gap-3">
                    <ShoppingCart className="h-4 w-4 text-amber-600 flex-shrink-0" />
                    <fieldset disabled={locked} className="contents">
                        <Input
                            value={item.name}
                            onChange={(e) => onUpdate('name', e.target.value)}
                            className="h-8 text-sm font-medium border-none shadow-none px-0 focus-visible:ring-0 flex-1 min-w-[8rem]"
                            placeholder="Supply name..."
                        />
                        {item.preBedding && (
                            <Badge className="bg-amber-600 text-white text-[10px] flex-shrink-0">Pre-Show</Badge>
                        )}
                        {item.deliveredAtShow && (
                            <Badge className="bg-cyan-600 text-white text-[10px] flex-shrink-0">At-Show</Badge>
                        )}
                        <div className="flex items-end gap-2 flex-shrink-0">
                            <div className="space-y-1">
                                <Label className="text-[10px] text-muted-foreground">Stock on hand</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    value={item.stockQty || ''}
                                    onChange={(e) => onUpdate('stockQty', parseInt(e.target.value) || 0)}
                                    className="h-8 text-xs w-24"
                                    placeholder="0"
                                />
                            </div>
                            <AddStockControl onAdd={(qty) => onUpdate('stockQty', (item.stockQty || 0) + qty)} disabled={locked} />
                            <div className="space-y-1">
                                <Label className="text-[10px] text-muted-foreground">Min level</Label>
                                <Input
                                    type="number"
                                    min={0}
                                    value={item.minLevel ?? ''}
                                    onChange={(e) => onUpdate('minLevel', e.target.value === '' ? null : parseInt(e.target.value) || 0)}
                                    className="h-8 text-xs w-20"
                                    placeholder="—"
                                    title="Low Inventory alert threshold (Analytics view) — leave blank for none."
                                />
                            </div>
                            <div className="space-y-1 text-center">
                                <Label className="text-[10px] text-muted-foreground block">Unit</Label>
                                <span className="text-xs text-muted-foreground inline-block h-8 leading-8">{item.unit || 'each'}</span>
                            </div>
                        </div>
                    </fieldset>
                    {/* Sold / Remaining are computed from live bookings — not editable. */}
                    <div className="flex items-center gap-2 flex-shrink-0">
                        <Badge variant="outline" className="text-xs">Sold {sold}</Badge>
                        <Badge
                            className={cn(
                                'text-xs',
                                stock === 0 ? 'bg-slate-200 text-slate-700'
                                    : remaining <= 0 ? 'bg-red-500 text-white'
                                    : isLow ? 'bg-amber-500 text-white'
                                    : 'bg-emerald-600 text-white'
                            )}
                        >
                            {stock === 0 ? 'No limit' : `${remaining} left`}
                        </Badge>
                    </div>
                    <SectionLockToggle locked={locked} onToggle={() => onUpdate(lockField, !locked)} />
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10 flex-shrink-0" disabled={locked} onClick={onRemove}>
                        <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className={cn('p-3 border rounded-lg bg-background border-l-4 border-l-amber-500 space-y-3', locked && 'opacity-70')}>
            <div className="flex items-center gap-3">
                <ShoppingCart className="h-4 w-4 text-amber-600 flex-shrink-0" />
                <fieldset disabled={locked} className="contents">
                    <Input
                        value={item.name}
                        onChange={(e) => onUpdate('name', e.target.value)}
                        className="h-8 text-sm font-medium border-none shadow-none px-0 focus-visible:ring-0 flex-1 min-w-0"
                        placeholder="Supply name..."
                    />
                    {item.preBedding && (
                        <Badge className="bg-amber-600 text-white text-[10px] flex-shrink-0">Pre-Bed</Badge>
                    )}
                    {item.deliveredAtShow && (
                        <Badge className="bg-cyan-600 text-white text-[10px] flex-shrink-0">At-Show</Badge>
                    )}
                    <div className="flex items-end gap-2 flex-shrink-0">
                        <div className="space-y-0.5">
                            <Label className="text-[10px] text-muted-foreground block">Price</Label>
                            <Input
                                type="number"
                                min={0}
                                value={item.price || ''}
                                onChange={(e) => onUpdate('price', parseFloat(e.target.value) || 0)}
                                className="h-8 text-xs w-20"
                                placeholder="$ Price"
                            />
                        </div>
                        <div className="space-y-0.5">
                            <Label className="text-[10px] text-muted-foreground block">Cost</Label>
                            <Input
                                type="number"
                                min={0}
                                value={item.cost || ''}
                                onChange={(e) => onUpdate('cost', parseFloat(e.target.value) || 0)}
                                className="h-8 text-xs w-20"
                                placeholder="$ Cost"
                                title="What this costs you per unit — used to show profit."
                            />
                        </div>
                        <div className="space-y-0.5">
                            <Label className="text-[10px] text-muted-foreground block">Unit</Label>
                            <Input
                                value={item.unit || ''}
                                onChange={(e) => onUpdate('unit', e.target.value)}
                                className="h-8 text-xs w-24"
                                placeholder="per unit"
                            />
                        </div>
                    </div>
                </fieldset>
                <SectionLockToggle locked={locked} onToggle={() => onUpdate(lockField, !locked)} />
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:bg-destructive/10 flex-shrink-0" disabled={locked} onClick={onRemove}>
                    <Trash2 className="h-3.5 w-3.5" />
                </Button>
            </div>

          <fieldset disabled={locked} className="space-y-3 block">
            {/* Fee details — same questions as the Fee Structure page */}
            <FeeDetailsFields item={item} onUpdate={onUpdate} unitDefault={supplyUnitType(item.unit) === 'per_stall' ? 'per_bag' : supplyUnitType(item.unit)} unitOptions={['flat', 'per_bale', 'per_bag', 'per_night', 'custom']} dueDateRequiresFlag="preBedding" />

            {/* Delivery options — independent checkboxes; can be pre-delivered, sold at the show, or both */}
            <div className="border-t pt-2 space-y-2">
                <div className="flex items-center gap-2">
                    <Checkbox
                        id={`prebed-${item.id}`}
                        checked={item.preBedding || false}
                        onCheckedChange={(checked) => {
                            onUpdate('preBedding', !!checked);
                            // Pre-bed is ordered ahead of the show — nudge the fee defaults to match.
                            if (checked) {
                                onUpdate('unitType', supplyUnitType(item.unit));
                                onUpdate('paymentTiming', 'pre_entry');
                            } else {
                                // Without pre-delivery there's nothing to be due by.
                                onUpdate('dueDate', '');
                            }
                        }}
                    />
                    <Label htmlFor={`prebed-${item.id}`} className="text-xs font-normal cursor-pointer">
                        Pre-Show Delivery — delivered to stalls before the show (paid in advance)
                    </Label>
                </div>
                <div className="flex items-center gap-2">
                    <Checkbox
                        id={`atshow-${item.id}`}
                        checked={item.deliveredAtShow || false}
                        onCheckedChange={(checked) => onUpdate('deliveredAtShow', !!checked)}
                    />
                    <Label htmlFor={`atshow-${item.id}`} className="text-xs font-normal cursor-pointer">
                        Delivered at Show — sold as a walk-up item during the show
                    </Label>
                </div>
            </div>
          </fieldset>
        </div>
    );
};

// ── Booking Row ──

const BookingRow = ({
    booking, barns, rvAreas = [], supplies = [], suppliesSold = {}, extraStallFees, extraRvFees = [],
    onUpdate, onRemove, onManageStalls, onStatusChange, onAssignStall, onSaveItems,
}) => {
    // Bookings stay LOCKED by default so a stray click can't change or delete
    // them. Editing is an explicit, two-step action: press Edit → change fields →
    // Save (or Cancel to discard). Deleting is also two-step: press ✕ → confirm.
    const [isEditing, setIsEditing] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    // Expand a row to reveal the full booking detail (contacts, horses, stalls).
    const [expanded, setExpanded] = useState(false);
    // While editing we buffer changes locally and only commit them on Save, so
    // nothing is adjusted until the admin confirms.
    const [draft, setDraft] = useState(null);
    // Full items dialog — same Flat Fee / Nightly Fee cards as Add Booking,
    // for changing which barn/RV area/supplies this booking has.
    const [editingItems, setEditingItems] = useState(false);

    const stallOptions = useMemo(() => {
        const options = [];
        for (const barn of barns) {
            for (const stall of (barn.stalls || [])) {
                if ((stall.type || 'stall') !== 'stall') continue; // skip office/feed/wash/etc.
                options.push({ id: stall.id, label: `${barn.name} - ${stall.number}`, barnId: barn.id });
            }
        }
        return options;
    }, [barns]);

    const requestedStalls = getRequestedStallCount(booking);
    const assignedStalls = useMemo(() => getAssignedStallsForBooking(booking, barns), [booking, barns]);
    const isMultiStall = (booking.items || []).some(it => it.type === 'stall' && (it.qty || 0) > 1) || requestedStalls > 1;

    const startEdit = () => {
        setDraft({
            exhibitorName: booking.exhibitorName || '',
            horseName: booking.horseName || '',
            trainerName: booking.trainerName || '',
            nights: booking.nights || 0,
            status: booking.status || 'pending',
            paymentStatus: booking.paymentStatus || 'unpaid',
            paidAmount,
        });
        setConfirmDelete(false);
        setIsEditing(true);
    };

    const cancelEdit = () => {
        setDraft(null);
        setIsEditing(false);
    };

    const saveEdit = () => {
        if (!draft) { setIsEditing(false); return; }
        // Commit only the fields that actually changed.
        if (draft.exhibitorName !== (booking.exhibitorName || '')) onUpdate('exhibitorName', draft.exhibitorName);
        if (draft.horseName !== (booking.horseName || '')) onUpdate('horseName', draft.horseName);
        if (draft.trainerName !== (booking.trainerName || '')) onUpdate('trainerName', draft.trainerName);
        if ((draft.nights || 0) !== (booking.nights || 0)) onUpdate('nights', draft.nights || 0);
        if (draft.status !== (booking.status || 'pending')) {
            onUpdate('status', draft.status);
            onStatusChange?.(booking.id, draft.status); // immediate save to DB
        }
        if (draft.paymentStatus !== (booking.paymentStatus || 'unpaid')) onUpdate('paymentStatus', draft.paymentStatus);
        if (Number(draft.paidAmount || 0) !== paidAmount) onUpdate('paidAmount', Number(draft.paidAmount || 0));
        setDraft(null);
        setIsEditing(false);
    };

    const setDraftField = (field, value) => setDraft(d => ({ ...d, [field]: value }));

    // Shared read-only cell for locked mode.
    const ReadCell = ({ children, muted }) => (
        <div className={cn('h-7 flex items-center text-xs truncate px-0.5', muted && 'text-muted-foreground italic')}>
            {children}
        </div>
    );

    // Detail values shown in the expandable panel.
    const horseNames = (booking.horseNames && booking.horseNames.length)
        ? booking.horseNames
        : (booking.horseName ? [booking.horseName] : []);
    const horseCount = booking.horseCount != null ? booking.horseCount : horseNames.length;
    // Extra stalls beyond the horse count — the number that later drives invoicing.
    const extraStalls = Math.max(assignedStalls.length - horseCount, 0);

    // Hay/shavings pre-ordered with this booking, if any, and where that
    // order sits in the same Ordered→Delivered pipeline as the Hay &
    // Shavings tab (they share booking.fulfillmentStatus).
    const supplyItems = useMemo(() => getSupplyLineItems(booking), [booking]);
    const supplyStage = SUPPLY_STAGES[stageIndexOf(booking)];

    // Payment: what the booking currently totals, what's been paid, what's still owed.
    // A booking flagged "paid" with no explicit amount is treated as paid in full;
    // if stalls are later added, the total rises and a balance appears automatically.
    // The total is recomputed live (stalls × nights × current price/night) — the
    // same logic the invoice uses — so it never shows the stale stored totalAmount,
    // which is $0 for bookings made before the stall fee was set.
    const pricedStalls = assignedStalls.map(s => ({
        ...s,
        pricePerNight: barns.find(b => b.id === s.barnId)?.pricePerNight || 0,
        barnName: barns.find(b => b.id === s.barnId)?.name,
    }));
    const bookingTotal = computeBookingTotal(booking, pricedStalls, extraStallFees);
    const paidAmount = booking.paidAmount != null
        ? Number(booking.paidAmount)
        : (booking.paymentStatus === 'paid' ? bookingTotal : 0);
    const balanceDue = Math.max(0, bookingTotal - paidAmount);

    return (
        <div className={cn(
            'rounded-lg border text-sm',
            isEditing ? 'bg-amber-50/60 dark:bg-amber-900/10 border-amber-300 dark:border-amber-700' : 'bg-background'
        )}>
          <div className="flex items-start gap-2 p-3">
            {/* Expand/collapse chevron — reveals full booking detail below. */}
            <Button
                variant="ghost" size="icon"
                className="h-7 w-6 shrink-0 text-muted-foreground hover:text-foreground"
                title={expanded ? 'Hide details' : 'Show details'}
                onClick={() => setExpanded(v => !v)}
            >
                {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </Button>
            <div className="flex-1 grid grid-cols-2 md:grid-cols-6 gap-2">
                {/* Exhibitor */}
                {isEditing ? (
                    <Input
                        value={draft.exhibitorName}
                        onChange={(e) => setDraftField('exhibitorName', e.target.value)}
                        className="h-7 text-xs"
                        placeholder="Exhibitor name"
                    />
                ) : (
                    <div className="h-7 flex items-center gap-1.5 px-0.5 text-xs min-w-0">
                        <span className={cn('truncate', !booking.exhibitorName && 'text-muted-foreground italic')}>
                            {booking.exhibitorName || 'No exhibitor'}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70" title="Booking reference">
                            #{getBookingRef(booking)}
                        </span>
                    </div>
                )}

                {/* Horse */}
                {isEditing ? (
                    <Input
                        value={draft.horseName}
                        onChange={(e) => setDraftField('horseName', e.target.value)}
                        className="h-7 text-xs"
                        placeholder="Horse name"
                    />
                ) : (
                    <ReadCell muted={!booking.horseName}>{booking.horseName || '—'}</ReadCell>
                )}

                {/* Trainer */}
                {isEditing ? (
                    <Input
                        value={draft.trainerName}
                        onChange={(e) => setDraftField('trainerName', e.target.value)}
                        className="h-7 text-xs"
                        placeholder="Trainer"
                    />
                ) : (
                    <ReadCell muted={!booking.trainerName}>{booking.trainerName || '—'}</ReadCell>
                )}

                {/* Stalls */}
                {isMultiStall || (booking.items || []).length > 0 ? (
                    <div className="flex items-center gap-1 flex-wrap min-h-[28px]">
                        {assignedStalls.length === 0 && requestedStalls > 0 && (
                            <Badge variant="outline" className="text-[10px] text-muted-foreground">unassigned</Badge>
                        )}
                        {assignedStalls.length > 0 && (
                            <AssignedChips
                                numbers={assignedStalls.map(s => s.number)}
                                places={assignedStalls.map(s => ({ place: s.barnName || '', number: s.number }))}
                                color="bg-emerald-600"
                                noun="Stalls"
                                owner={booking.exhibitorName || ''}
                            />
                        )}
                    </div>
                ) : isEditing ? (
                    <Select
                        value={booking.stallId || '__none__'}
                        onValueChange={(val) => {
                            const stallId = val === '__none__' ? '' : val;
                            // Pin via stall.bookingId (reflects in map/counts) when a handler
                            // is provided; fall back to the plain field otherwise.
                            if (onAssignStall) onAssignStall(stallId);
                            else onUpdate('stallId', stallId);
                        }}
                    >
                        <SelectTrigger className="h-7 text-xs">
                            <SelectValue placeholder="Assign stall..." />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="__none__" className="text-xs">Unassigned</SelectItem>
                            {stallOptions.map(s => (
                                <SelectItem key={s.id} value={s.id} className="text-xs">{s.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                ) : (
                    <ReadCell muted={!booking.stallId}>
                        {booking.stallId
                            ? (stallOptions.find(s => s.id === booking.stallId)?.label || 'Assigned')
                            : 'Unassigned'}
                    </ReadCell>
                )}

                {/* Nights */}
                {isEditing ? (
                    <Input
                        type="number"
                        value={draft.nights || ''}
                        onChange={(e) => setDraftField('nights', parseInt(e.target.value) || 0)}
                        className="h-7 text-xs"
                        placeholder="Nights"
                    />
                ) : (
                    <ReadCell muted={!booking.nights}>{booking.nights ? `${booking.nights} nights` : '—'}</ReadCell>
                )}

                {/* Status */}
                {isEditing ? (
                    <Select
                        value={draft.status}
                        onValueChange={(val) => setDraftField('status', val)}
                    >
                        <SelectTrigger className="h-7 text-xs">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {BOOKING_STATUSES.map(s => (
                                <SelectItem key={s} value={s} className="text-xs capitalize">{s.replace('_', ' ')}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                ) : (
                    <div className="h-7 flex items-center">
                        <Badge className={cn('text-[10px] capitalize', STATUS_COLORS[getBookingDisplayStatus(booking)])}>
                            {getBookingDisplayStatus(booking).replace('_', ' ')}
                        </Badge>
                    </div>
                )}
            </div>

            {/* Action buttons — Edit / Save+Cancel, and two-step delete */}
            <div className="flex items-center gap-1 mt-0.5">
                {isEditing ? (
                    <>
                        <Button
                            variant="ghost" size="icon"
                            className="h-6 w-6 text-emerald-600 hover:bg-emerald-500/10"
                            title="Save changes"
                            onClick={saveEdit}
                        >
                            <Check className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                            variant="ghost" size="icon"
                            className="h-6 w-6 text-muted-foreground hover:bg-muted"
                            title="Cancel — discard changes"
                            onClick={cancelEdit}
                        >
                            <X className="h-3.5 w-3.5" />
                        </Button>
                    </>
                ) : (
                    <>
                        <Button
                            variant="ghost" size="icon"
                            className="h-6 w-6 text-muted-foreground hover:text-foreground hover:bg-muted"
                            title="Edit this booking"
                            onClick={startEdit}
                        >
                            <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                            variant="ghost" size="icon"
                            className="h-6 w-6 text-destructive hover:bg-destructive/10"
                            title="Delete this booking"
                            onClick={() => setConfirmDelete(true)}
                        >
                            <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                    </>
                )}
            </div>
          </div>

          {/* Edit-mode sub-bar. Stalls / RV spots / supplies are changed through
              the same Flat Fee / Nightly Fee dialog as Add Booking — see
              "Edit Stalls / RV / Supplies" below — not edited inline here. */}
          {isEditing && (
            <div className="border-t px-3 py-2.5 bg-amber-50/60 dark:bg-amber-900/10 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => setEditingItems(true)}>
                        <ShoppingCart className="h-3.5 w-3.5 mr-1.5" /> Edit Stalls / RV / Supplies
                    </Button>
                    <span className="text-muted-foreground">
                        {requestedStalls} stall{requestedStalls !== 1 ? 's' : ''} booked · {assignedStalls.length} assigned
                    </span>
                </div>

                {/* Payment — mark how much has been paid; the balance is what to invoice. */}
                <div className="flex items-center gap-2 border-l pl-4">
                    <span className="font-medium">Payment</span>
                    <Select
                        value={draft.paymentStatus || 'unpaid'}
                        onValueChange={(val) => {
                            // Keep the paid amount in step with the qualitative status.
                            if (val === 'paid') setDraft(d => ({ ...d, paymentStatus: 'paid', paidAmount: bookingTotal }));
                            else if (val === 'unpaid') setDraft(d => ({ ...d, paymentStatus: 'unpaid', paidAmount: 0 }));
                            else setDraftField('paymentStatus', val);
                        }}
                    >
                        <SelectTrigger className="h-6 w-24 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="unpaid" className="text-xs">Unpaid</SelectItem>
                            <SelectItem value="partial" className="text-xs">Partial</SelectItem>
                            <SelectItem value="paid" className="text-xs">Paid</SelectItem>
                        </SelectContent>
                    </Select>
                    {draft.paymentStatus === 'partial' && (
                        <div className="flex items-center gap-1">
                            <span className="text-muted-foreground">Paid $</span>
                            <Input
                                type="number" min={0}
                                value={draft.paidAmount ?? 0}
                                onChange={(e) => setDraftField('paidAmount', Math.max(0, parseFloat(e.target.value) || 0))}
                                className="h-6 w-20 text-xs text-center"
                            />
                        </div>
                    )}
                    <span className="text-muted-foreground">
                        of {fmtMoney(bookingTotal)}
                        {Math.max(0, bookingTotal - Number(draft.paidAmount || 0)) > 0 && (
                            <span className="text-amber-600 font-medium"> · {fmtMoney(bookingTotal - Number(draft.paidAmount || 0))} owed</span>
                        )}
                    </span>
                </div>

                <span className="text-muted-foreground/70 italic">Press ✓ Save to apply</span>
            </div>
          )}

          {/* Expandable detail panel — full contact, horses and stalls. Read-only;
              editing is still done via the two-step Edit button above. */}
          {expanded && (
            <div className="border-t px-3 py-3 bg-muted/30 text-xs space-y-2.5">
                {/* Contacts */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {booking.email ? (
                        <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3 text-muted-foreground" /> {booking.email}</span>
                    ) : null}
                    {booking.phone ? (
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3 text-muted-foreground" /> {booking.phone}</span>
                    ) : null}
                    {!booking.email && !booking.phone && (
                        <span className="text-muted-foreground italic">No exhibitor contact on file</span>
                    )}
                </div>
                {(booking.trainerName || booking.trainerEmail || booking.trainerPhone) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
                        <span className="inline-flex items-center gap-1"><Users className="h-3 w-3" /> Trainer: {booking.trainerName || '—'}</span>
                        {booking.trainerEmail ? <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> {booking.trainerEmail}</span> : null}
                        {booking.trainerPhone ? <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {booking.trainerPhone}</span> : null}
                    </div>
                )}

                {/* Horses & stalls */}
                <div className="grid gap-2 sm:grid-cols-3">
                    <div>
                        <p className="font-medium text-muted-foreground mb-0.5">Horses ({horseCount})</p>
                        {horseNames.length > 6
                            ? <div className="flex flex-wrap items-center gap-1"><HorseChips names={horseNames} owner={booking.exhibitorName || ''} chipClassName="text-[10px]" /></div>
                            : <p>{horseNames.length ? horseNames.join(', ') : <span className="italic text-muted-foreground">None listed</span>}</p>}
                    </div>
                    <div>
                        <p className="font-medium text-muted-foreground mb-0.5">Stalls ({assignedStalls.length}{requestedStalls ? ` of ${requestedStalls}` : ''})</p>
                        <div className="flex flex-wrap gap-1">
                            {assignedStalls.length
                                ? <AssignedChips
                                    numbers={assignedStalls.map(s => s.number)}
                                    places={assignedStalls.map(s => ({ place: s.barnName || '', number: s.number }))}
                                    color="bg-emerald-600"
                                    noun="Stalls"
                                    owner={booking.exhibitorName || ''}
                                />
                                : <span className="italic text-muted-foreground">Unassigned</span>}
                        </div>
                    </div>
                    <div>
                        <p className="font-medium text-muted-foreground mb-0.5">Extra stalls beyond horses</p>
                        <p className={cn('font-semibold', extraStalls > 0 ? 'text-amber-600' : 'text-muted-foreground')}>
                            {extraStalls > 0 ? `+${extraStalls}` : '0'}
                        </p>
                    </div>
                </div>

                {/* Supplies / Pre-Orders — same status pipeline as the Hay & Shavings tab */}
                {supplyItems.length > 0 && (
                    <div>
                        <p className="font-medium text-muted-foreground mb-0.5">Supplies / Pre-Orders</p>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {supplyItems.map((s, i) => (
                                <Badge key={i} variant="outline" className="text-[10px] font-normal">
                                    {s.name} <span className="ml-1 font-semibold tabular-nums">×{s.qty}</span>
                                </Badge>
                            ))}
                            <Badge className={cn(supplyStage.color, 'text-white text-[10px]')}>{supplyStage.label}</Badge>
                        </div>
                    </div>
                )}

                {/* Meta */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground pt-1 border-t">
                    <span>Payment: <span className="capitalize font-medium text-foreground">{(booking.paymentStatus || 'unpaid').replace('_', ' ')}</span></span>
                    <span>Paid: <span className="font-medium text-foreground">{fmtMoney(paidAmount)}</span> of {fmtMoney(bookingTotal)}</span>
                    {booking.paidAt && (
                        <span>Paid on: <span className="font-medium text-foreground">{fmtOrderedAt(booking.paidAt)}</span></span>
                    )}
                    {balanceDue > 0 && (
                        <span className="font-semibold text-amber-600">Balance due: {fmtMoney(balanceDue)}</span>
                    )}
                    <span>Nights: <span className="font-medium text-foreground">{booking.nights || 0}</span></span>
                    {booking.source ? <span>Source: <span className="capitalize font-medium text-foreground">{booking.source}</span></span> : null}
                    {booking.createdAt ? <span>Booked: <span className="font-medium text-foreground">{fmtOrderedAt(booking.createdAt)}</span></span> : null}
                    <span>Ref: <span className="font-mono font-medium text-foreground">#{getBookingRef(booking)}</span></span>
                </div>
            </div>
          )}

            {/* Two-step delete — confirmation dialog naming exactly which booking. */}
            <ConfirmationDialog
                isOpen={confirmDelete}
                onClose={() => setConfirmDelete(false)}
                onConfirm={() => { setConfirmDelete(false); onRemove(); }}
                title="Delete this booking?"
                description={
                    `You're about to permanently delete the booking for `
                    + `"${booking.exhibitorName || 'this exhibitor'}"`
                    + (assignedStalls.length ? ` — ${assignedStalls.length} stall${assignedStalls.length === 1 ? '' : 's'} assigned` : '')
                    + (booking.status ? ` (${booking.status.replace('_', ' ')})` : '')
                    + `. This can't be undone.`
                }
                confirmText="Delete booking"
                cancelText="Keep booking"
            />

            {/* Same Flat Fee / Nightly Fee dialog as Add Booking, pre-filled from
                this booking — lets the admin change barn, RV area, or which
                pricing option a stall/spot was booked under. */}
            {editingItems && (
                <AddBookingDialog
                    inventory={{ barns, ...rvBookingFormInventory(rvAreas, extraRvFees), supplies, extraStallFees }}
                    suppliesSold={suppliesSold}
                    booking={booking}
                    open={editingItems}
                    onOpenChange={setEditingItems}
                    onSave={async (bookingId, patch) => { await onSaveItems?.(patch); }}
                />
            )}
        </div>
    );
};

// ── Hay & Shavings Orders (live at-show reorders) ──
// Fulfillment view for the facility/supply manager. Each order is a supplies-only
// booking placed from the public event page during the show. Newest first, with a
// timestamp, who ordered, who they stable with, and an Amazon-style delivery
// pipeline the manager advances one stage at a time.

const fmtMoney = (n) => `$${(Number(n) || 0).toFixed(2)}`;

const fmtOrderedAt = (iso) => {
    if (!iso) return 'Time unknown';
    try {
        return new Date(iso).toLocaleString(undefined, {
            month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        });
    } catch {
        return iso;
    }
};

// Timestamp under each stage the item has ever reached — Robert: "maybe you
// click Received, clicked Out for Delivery, clicked Delivered, and it just
// puts the timestamp in each location," visible as one line so the delivery
// timeline is obvious at a glance (and answers "when did this actually get
// delivered" without digging). The dot/line fill tracks the CURRENT stage,
// but the timestamp text is keyed off whether that stage was ever recorded —
// correcting the status backward (e.g. Delivered → Received) must not hide a
// timestamp that already happened, only change which stage is current.
const ItemStageProgressLine = ({ stageTimestamps, currentIndex }) => (
    <div className="flex items-start gap-1 shrink-0">
        {SUPPLY_STAGES.map((s, i) => {
            const reached = i <= currentIndex;
            const ts = stageTimestamps?.[s.key];
            return (
                <div key={s.key} className="flex items-center">
                    {i > 0 && <div className={cn('h-px w-3 sm:w-5', reached ? s.color : 'bg-muted')} />}
                    <div className="flex flex-col items-center gap-0.5 w-12 sm:w-16" title={s.label}>
                        <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', reached ? s.color : 'bg-muted-foreground/30')} />
                        <span className="text-[9px] leading-tight text-muted-foreground text-center truncate w-full">
                            {ts ? fmtOrderedAt(ts) : s.label}
                        </span>
                    </div>
                </div>
            );
        })}
    </div>
);

// Move ONE line item to a stage: stamps the time, saves, and — on reaching
// Delivered — emails the customer. Shared by the item's status dropdown and the
// map's Delivered button, so both do exactly the same thing.
const applyItemStage = async ({ order, item, targetKey, onFulfill, showName, toast, setBusy = () => {} }) => {
    const { status, stageTimestamps } = getItemStatus(order, item.refId);
    const currentIndex = SUPPLY_STAGES.findIndex(s => s.key === status);
    const targetIndex = SUPPLY_STAGES.findIndex(s => s.key === targetKey);
    if (targetIndex === currentIndex || targetIndex === -1) return;
    const target = SUPPLY_STAGES[targetIndex];
    const now = new Date().toISOString();
    // Robert: timestamp every stage so a customer question can be answered
    // with "ordered at X, received at Y, out for delivery at Z, delivered
    // at W." Moving a stage backward (a correction) only changes which
    // stage is current — it never erases a timestamp already recorded.
    const stamps = { ...stageTimestamps };
    if (targetIndex > currentIndex) stamps[target.key] = now;

    const reachedDelivered = target.key === 'delivered' && targetIndex > currentIndex;
    if (reachedDelivered) setBusy(true);

    await onFulfill(order.id, {
        itemStatuses: {
            ...(order.itemStatuses || {}),
            [item.refId]: { status: target.key, stageTimestamps: stamps },
        },
        _activityMessage: `${item.name} marked ${target.label}`,
    });

    if (!reachedDelivered) return;
    if (!order.email) {
        setBusy(false);
        toast({ title: 'Marked delivered', description: `No email on this order — no delivery notice sent for ${item.name}.` });
        return;
    }
    try {
        // invokeAsUser: the function checks the caller can manage this show. The
        // recipient and customer details come from the saved order, not from here.
        const { error } = await invokeAsUser('send-supply-order-email', {
            kind: 'delivered',
            bookingId: order.id,
            items: [{ name: item.name, amount: item.amount }],
            total: item.amount,
        });
        if (error) throw error;
        toast({ title: 'Delivered', description: `${item.name} delivery email sent to ${order.email}.` });
    } catch (err) {
        toast({
            title: 'Marked delivered, but email failed',
            description: err.message || 'The customer was not notified.',
            variant: 'destructive',
        });
    } finally {
        setBusy(false);
    }
};

// One line item's own status control — Robert: "we might go out and deliver
// the Shavings, but might not get to the Hay quite yet," so each item (not
// just the order as a whole) gets its own Ordered/Received/Out for
// Delivery/Delivered dropdown and sends its own delivery email.
const ItemStatusRow = ({ order, item, onFulfill, showName, unitOf, itemFilter = [] }) => {
    const { toast } = useToast();
    const [isNotifying, setIsNotifying] = useState(false);
    const { status, stageTimestamps } = getItemStatus(order, item.refId);
    const currentIndex = SUPPLY_STAGES.findIndex(s => s.key === status);
    const stage = SUPPLY_STAGES[currentIndex === -1 ? 0 : currentIndex];
    // At-show reorder items still carry their raw "Hay (Grass) × 1" name (built
    // in QuickSupplyOrderPage); pre-show items already had this stripped in
    // beddingItemsOf. Strip it here too so both read as a clean name plus one
    // qty/unit suffix, not a duplicated "× 1 ... 1 bale".
    const displayName = baseItemName(item.name);
    // Item filter on: the picked items read bold, the rest stay visible but dim.
    const filterOn = itemFilter.length > 0;
    const isPicked = filterOn && itemFilter.includes(displayName);
    const unit = unitOf?.get(item.refId) || unitOf?.get(displayName) || '';
    const qty = Number(item.qty) || 0;

    const setStage = (val) => applyItemStage({ order, item, targetKey: val, onFulfill, showName, toast, setBusy: setIsNotifying });

    return (
        <div className={cn('py-1.5 flex flex-wrap items-center gap-3 text-sm', filterOn && !isPicked && 'opacity-50')}>
            <div className="flex items-center gap-2 min-w-0 flex-1 basis-40">
                <span className={cn('h-2 w-2 rounded-full shrink-0', stage.color)} />
                <span className={cn('truncate', isPicked && 'font-bold')}>{displayName}</span>
                {qty > 0 && unit && (
                    <span className="text-xs text-muted-foreground shrink-0">{qty} {unit}{qty === 1 ? '' : 's'}</span>
                )}
            </div>
            <span className="tabular-nums text-muted-foreground shrink-0">{fmtMoney(item.amount)}</span>
            <Select value={stage.key} disabled={isNotifying} onValueChange={setStage}>
                <SelectTrigger className={cn('h-7 w-[9rem] text-xs text-white border-none focus:ring-0 shrink-0', stage.color)}>
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {SUPPLY_STAGES.map(s => (
                        <SelectItem key={s.key} value={s.key} className="text-xs">{s.label}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
            <ItemStageProgressLine stageTimestamps={stageTimestamps} currentIndex={currentIndex === -1 ? 0 : currentIndex} />
        </div>
    );
};

// Move every item on ONE order to the same stage at once — Robert: "if
// you're delivering all of them at once, you can mark as Received, Out
// for Delivery, or Delivered, and all three items would have been
// delivered, and I get an email." Sends one combined email, same as before.
// Shared by the per-card "All items" dropdown and the bulk Load Sheet
// "Mark as Out for Delivery" action so both behave identically.
// See computeItemStageUpdates (supplyStatus.js) for the allowBackward rule this
// shares with the bulk Load Sheet sweep below.
const applyAllItemsStage = async ({ order, targetKey, onFulfill, showName, toast, setBusy = () => {}, allowBackward = true, onlyItemNames = null }) => {
    const partial = !!onlyItemNames?.length;
    const items = (order.items || []).filter(it => !partial || onlyItemNames.includes(baseItemName(it.name)));
    const { nextItemStatuses, anyChanged, anyAdvancedToDelivered, skippedBackward, target } =
        computeItemStageUpdates(order, targetKey, { allowBackward, onlyItemNames });
    if (!anyChanged) return { skippedBackward };
    const now = new Date().toISOString();

    if (anyAdvancedToDelivered) setBusy(true);

    await onFulfill(order.id, partial
        // Only some items moved — leave the order-level status to its slowest item.
        ? {
            itemStatuses: nextItemStatuses,
            _activityMessage: `${items.map(it => baseItemName(it.name)).join(', ')} marked ${target.label}`,
        }
        : {
            itemStatuses: nextItemStatuses,
            // Kept in sync for anything still reading the old order-level fields.
            fulfillmentStatus: target.key,
            stageTimestamps: { ...(order.stageTimestamps || {}), [target.key]: now },
            fulfilledAt: target.key === 'delivered' ? now : null,
            _activityMessage: `All items marked ${target.label}`,
        });

    if (!anyAdvancedToDelivered) return { skippedBackward };
    if (!order.email) {
        setBusy(false);
        toast({ title: 'Marked delivered', description: 'No email on this order, so no delivery notice was sent.' });
        return { skippedBackward };
    }
    const total = order.totalAmount ?? order.amount ?? 0;
    try {
        const { error } = await invokeAsUser('send-supply-order-email', {
            kind: 'delivered',
            bookingId: order.id,
            items: items.map(it => ({ name: it.name, amount: it.amount })),
            total,
        });
        if (error) throw error;
        toast({ title: 'Delivered', description: `Delivery email sent to ${order.email}.` });
    } catch (err) {
        toast({
            title: 'Marked delivered, but email failed',
            description: err.message || 'The customer was not notified.',
            variant: 'destructive',
        });
    } finally {
        setBusy(false);
    }
    return { skippedBackward };
};

const SOURCE_BADGE = {
    preshow: { label: 'Pre-Show', className: 'bg-amber-600' },
    atshow: { label: 'At-Show', className: 'bg-cyan-600' },
};

const SupplyOrderCard = ({ order, onFulfill, showName, collapsed = false, onToggleCollapse, selected, onToggleSelect, unitOf, itemFilter }) => {
    const { toast } = useToast();
    const current = stageIndexOf(order);
    const delivered = isDelivered(order);
    const progress = getDeliveryProgress(order);
    const total = order.totalAmount ?? order.amount ?? 0;
    const items = order.items || [];
    const [isNotifying, setIsNotifying] = useState(false);

    const setAllStage = (targetKey) => applyAllItemsStage({ order, targetKey, onFulfill, showName, toast, setBusy: setIsNotifying });

    return (
        <Card className={cn('border', delivered && 'opacity-70 border-emerald-300 dark:border-emerald-800')}>
            <CardContent className="p-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0 flex items-start gap-1.5">
                        {onToggleSelect && (
                            <Checkbox
                                checked={!!selected}
                                onCheckedChange={() => onToggleSelect(order.id)}
                                className="mt-1.5 shrink-0"
                                aria-label="Select for load sheet"
                            />
                        )}
                        {onToggleCollapse && (
                            <Button
                                variant="ghost"
                                size="icon"
                                className="h-6 w-6 shrink-0 -ml-1.5"
                                onClick={onToggleCollapse}
                                title={collapsed ? 'Expand' : 'Collapse'}
                            >
                                {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </Button>
                        )}
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1 flex-wrap">
                                <Clock className="h-3.5 w-3.5" /> {fmtOrderedAt(order.createdAt)}
                                {progress.partial ? (
                                    <Badge className="bg-teal-600 text-white text-[10px]" title="Some items are delivered, some are not yet">
                                        Partial · {progress.delivered} of {progress.total} delivered
                                    </Badge>
                                ) : (
                                    <Badge className={cn(SUPPLY_STAGES[current].color, 'text-white text-[10px]')}>
                                        {SUPPLY_STAGES[current].label}
                                    </Badge>
                                )}
                                {SOURCE_BADGE[order.sourceType] && (
                                    <Badge className={cn(SOURCE_BADGE[order.sourceType].className, 'text-white text-[10px]')}>
                                        {SOURCE_BADGE[order.sourceType].label}
                                    </Badge>
                                )}
                                <span className="font-mono text-[10px] text-muted-foreground/70">#{getBookingRef(order)}</span>
                            </div>
                            <p className="font-semibold">{order.exhibitorName || 'Unknown'}</p>
                            {!collapsed && (
                                <>
                                    {(order.stableWith || order.trainerName) && (
                                        <p className="text-sm text-muted-foreground">
                                            Stable with/under: <span className="text-foreground">{order.stableWith || order.trainerName}</span>
                                        </p>
                                    )}
                                    {(order.phone || order.email) && (
                                        <p className="text-sm text-muted-foreground flex items-center flex-wrap gap-x-4 gap-y-0.5">
                                            {order.phone && (
                                                <span className="flex items-center gap-1">
                                                    <Phone className="h-3.5 w-3.5 shrink-0" /> {order.phone}
                                                </span>
                                            )}
                                            {order.email && (
                                                <span className="flex items-center gap-1 break-all">
                                                    <Mail className="h-3.5 w-3.5 shrink-0" /> {order.email}
                                                </span>
                                            )}
                                        </p>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                    {(order.barnName || order.stallNumber) && (
                        <div className="w-28 sm:w-32 shrink-0 text-sm">
                            {order.barnName && <p className="font-medium truncate">{order.barnName}</p>}
                            {order.stallNumber && <p className="text-muted-foreground text-xs">Stall: {order.stallNumber}</p>}
                        </div>
                    )}
                    <div className="text-right">
                        <p className="text-lg font-bold tabular-nums">{fmtMoney(total)}</p>
                        <div className="flex items-center justify-end gap-2 mt-2">
                            {onToggleSelect && (
                                <Button
                                    size="sm"
                                    variant={selected ? 'default' : 'outline'}
                                    onClick={() => onToggleSelect(order.id)}
                                    title="Add to the Load Sheet"
                                >
                                    <Truck className="h-3.5 w-3.5 mr-1" /> {selected ? 'Added' : 'Add to Load'}
                                </Button>
                            )}
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    {onToggleSelect ? (
                                        <Button size="icon" variant="outline" className="h-9 w-9" disabled={isNotifying} title="More actions">
                                            {isNotifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                                        </Button>
                                    ) : (
                                        <Button size="sm" variant="outline" disabled={isNotifying}>
                                            {isNotifying ? (
                                                <><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Notifying…</>
                                            ) : (
                                                <>All items <ChevronDown className="h-3.5 w-3.5 ml-1" /></>
                                            )}
                                        </Button>
                                    )}
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuLabel className="text-[10px] uppercase text-muted-foreground">Mark every item</DropdownMenuLabel>
                                    {SUPPLY_STAGES.map(s => (
                                        <DropdownMenuItem key={s.key} onClick={() => setAllStage(s.key)}>
                                            <s.icon className="h-3.5 w-3.5 mr-2" /> {s.label}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                    </div>
                </div>

                {collapsed ? (
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {items.map((it, i) => {
                            const stage = it.refId ? getItemStage(order, it.refId) : SUPPLY_STAGES[current];
                            return (
                                <span key={it.refId || i} className="flex items-center gap-1.5">
                                    <span className={cn('h-2 w-2 rounded-full', stage.color)} />
                                    <span className="text-foreground">{baseItemName(it.name)}</span>
                                    <span>{stage.label}</span>
                                </span>
                            );
                        })}
                        <button type="button" onClick={onToggleCollapse} className="underline hover:text-foreground">Expand</button>
                    </div>
                ) : (
                    <div className="mt-3 border-t pt-2">
                        {items.map((it, i) => (
                            <ItemStatusRow key={it.refId || i} order={order} item={it} onFulfill={onFulfill} showName={showName} unitOf={unitOf} itemFilter={itemFilter} />
                        ))}
                    </div>
                )}
            </CardContent>
        </Card>
    );
};

// An order matches a search term by exhibitor name, stable/trainer, or order
// reference — whichever the front desk is holding when they go looking for it.
// The ref is shown on screen with a leading "#" (e.g. "#549BD68E"), so strip
// one off the search term too — otherwise pasting it in exactly as displayed
// never matches, since the stored ref itself has no "#".
const orderMatchesSearch = (order, term) => {
    const t = term.trim().toLowerCase().replace(/^#/, '');
    if (!t) return true;
    return (order.exhibitorName || '').toLowerCase().includes(t)
        || (order.stableWith || order.trainerName || '').toLowerCase().includes(t)
        || getBookingRef(order).toLowerCase().includes(t);
};

const sortOrdersBy = (list, sortBy) => {
    const arr = [...list];
    if (sortBy === 'oldest') arr.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    else if (sortBy === 'status') arr.sort((a, b) => stageIndexOf(a) - stageIndexOf(b));
    else arr.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return arr;
};

// Search + status/barn/item filters + which cards are collapsed — one merged
// list (Pre-Show + At-Show together, tagged with a source badge) instead of
// two separate sections, matching Robert's mockup of a single Supply Orders
// table with "All Barns"/"All Items" filters and clickable status tabs.
// itemFilter is an array of picked supply names ([] = All Items). It lives in
// the parent so the Load Sheet can use the same picks.
const useUnifiedOrderListControls = (orders, itemFilter) => {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [barnFilter, setBarnFilter] = useState('all');
    const [sortBy, setSortBy] = useState('outstanding');
    const [collapsedIds, setCollapsedIds] = useState(() => new Set());

    // Barn and item dropdowns narrow each other: with Grass Hay picked, only
    // barns that have Grass Hay orders are listed, and with a barn picked, only
    // items ordered in that barn are listed.
    const barnOptions = useMemo(() => {
        const set = new Set();
        for (const o of orders) {
            if (itemFilter.length > 0 && !(o.items || []).some(it => itemFilter.includes(baseItemName(it?.name)))) continue;
            String(o.barnName || '').split(',').map(s => s.trim()).filter(Boolean).forEach(b => set.add(b));
        }
        return [...set].sort();
    }, [orders, itemFilter]);

    const itemOptions = useMemo(() => {
        const set = new Set(itemFilter);
        for (const o of orders) {
            if (barnFilter !== 'all' && !String(o.barnName || '').split(',').map(s => s.trim()).includes(barnFilter)) continue;
            for (const it of (o.items || [])) if (it?.name) set.add(baseItemName(it.name));
        }
        return [...set].sort();
    }, [orders, barnFilter, itemFilter]);

    // A picked barn that no longer has the picked item would leave an empty list.
    useEffect(() => {
        if (barnFilter !== 'all' && !barnOptions.includes(barnFilter)) setBarnFilter('all');
    }, [barnOptions, barnFilter]);

    const filtered = useMemo(() => {
        let list = orders.filter(o => orderMatchesSearch(o, search));
        if (statusFilter !== 'all') list = list.filter(o => orderHasItemAtStage(o, statusFilter, itemFilter));
        if (barnFilter !== 'all') list = list.filter(o => String(o.barnName || '').split(',').map(s => s.trim()).includes(barnFilter));
        if (itemFilter.length > 0) list = list.filter(o => (o.items || []).some(it => itemFilter.includes(baseItemName(it?.name))));
        if (sortBy === 'oldest' || sortBy === 'newest') return sortOrdersBy(list, sortBy);
        if (sortBy === 'barn') {
            return [...list].sort((a, b) => String(a.barnName || '~').localeCompare(String(b.barnName || '~'), undefined, { numeric: true })
                || String(a.stallNumber || '').localeCompare(String(b.stallNumber || ''), undefined, { numeric: true }));
        }
        if (sortBy === 'name') {
            return [...list].sort((a, b) => String(a.exhibitorName || '').localeCompare(String(b.exhibitorName || '')));
        }
        // Default: still-to-deliver orders first, oldest purchase first (most
        // overdue on top); finished orders drop to the bottom, newest first.
        const open = list.filter(o => orderHasOutstandingItem(o, itemFilter));
        const done = list.filter(o => !orderHasOutstandingItem(o, itemFilter));
        return [...sortOrdersBy(open, 'oldest'), ...sortOrdersBy(done, 'newest')];
    }, [orders, search, statusFilter, barnFilter, itemFilter, sortBy]);

    const toggleCollapse = (id) => setCollapsedIds(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    const collapseAll = () => setCollapsedIds(new Set(filtered.map(o => o.id)));
    const expandAll = () => setCollapsedIds(new Set());

    return { collapseAll, expandAll, search, setSearch, statusFilter, setStatusFilter, barnFilter, setBarnFilter, sortBy, setSortBy, barnOptions, itemOptions, filtered, collapsedIds, toggleCollapse };
};

const STATUS_TAB_LABELS = { new: 'Pending', received: 'Ready to Load', out_for_delivery: 'Out for Delivery', delivered: 'Delivered' };

// Clickable status pills — Robert's mockup: "All Orders (28) / Pending (5) /
// Ready to Load (5) / Out for Delivery (6) / Delivered (12)". Counts stay
// based on the FULL list, not the filtered view, so the numbers don't shift
// as you filter by them.
const StatusTabs = ({ orders, statusFilter, onStatusFilter, itemFilter = [], barnFilter = 'all' }) => {
    const inBarn = (o) => barnFilter === 'all' || String(o.barnName || '').split(',').map(s => s.trim()).includes(barnFilter);
    const hasPickedItem = (o) => itemFilter.length === 0 || (o.items || []).some(it => itemFilter.includes(baseItemName(it?.name)));
    const countAt = (key) => orders.filter(o => inBarn(o) && hasPickedItem(o) && (key === 'all' || orderHasItemAtStage(o, key, itemFilter))).length;
    const tabs = [{ key: 'all', label: 'All Orders' }, ...SUPPLY_STAGES.map(s => ({ key: s.key, label: STATUS_TAB_LABELS[s.key] }))];
    return (
        <div className="flex flex-wrap gap-1.5">
            {tabs.map(t => (
                <button
                    key={t.key}
                    type="button"
                    onClick={() => onStatusFilter(t.key)}
                    className={cn(
                        'text-xs font-medium px-3 py-1.5 rounded-full border transition-colors',
                        statusFilter === t.key
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-background text-muted-foreground border-input hover:bg-muted'
                    )}
                >
                    {t.label} ({countAt(t.key)})
                </button>
            ))}
        </div>
    );
};

const SORT_OPTIONS = [
    { value: 'outstanding', label: 'Needs delivery first' },
    { value: 'oldest', label: 'Oldest order first' },
    { value: 'newest', label: 'Newest order first' },
    { value: 'barn', label: 'Barn / stall' },
    { value: 'name', label: 'Customer name' },
];

const SupplyFilterBar = ({ search, onSearch, barnFilter, onBarnFilter, barnOptions, itemFilter, onItemFilter, itemOptions, sortBy, onSortBy }) => (
    <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder="Search by name, stall, order #..."
                className="pl-8 h-9 text-sm"
            />
        </div>
        <Select value={barnFilter} onValueChange={onBarnFilter}>
            <SelectTrigger className="h-9 w-[9.5rem] text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
                <SelectItem value="all">All Barns</SelectItem>
                {barnOptions.map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
            </SelectContent>
        </Select>
        {/* Multi-select: tick Alfalfa + Grass + Mixed, leave Shavings off. */}
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-9 w-[11rem] justify-between text-sm font-normal">
                    <span className="truncate">
                        {itemFilter.length === 0 ? 'All Items' : itemFilter.length === 1 ? itemFilter[0] : `${itemFilter.length} items`}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 ml-1 shrink-0" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[11rem]">
                <DropdownMenuItem onSelect={() => onItemFilter([])}>
                    <span className={cn(itemFilter.length === 0 && 'font-bold')}>All Items</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {itemOptions.map(i => (
                    <DropdownMenuCheckboxItem
                        key={i}
                        checked={itemFilter.includes(i)}
                        onSelect={(e) => e.preventDefault()}
                        onCheckedChange={(on) => onItemFilter(on ? [...itemFilter, i] : itemFilter.filter(x => x !== i))}
                    >
                        {i}
                    </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
        <Select value={sortBy} onValueChange={onSortBy}>
            <SelectTrigger className="h-9 w-[14rem] text-sm" title="Sort orders"><SelectValue /></SelectTrigger>
            <SelectContent>
                {SORT_OPTIONS.map(s => <SelectItem key={s.value} value={s.value}>Sort: {s.label}</SelectItem>)}
            </SelectContent>
        </Select>
    </div>
);

// One merged table-style list for Pre-Show + At-Show orders together — each
// row carries its own Pre-Show/At-Show badge (see SOURCE_BADGE) instead of
// living under two separate section headers.
const UnifiedSupplyOrdersPanel = ({ orders, onFulfill, onRefresh, isRefreshing, isLive, showName, selectedIds, onToggleSelect, onSelectMany, unitOf, itemFilter, setItemFilter }) => {
    const {
        search, setSearch, statusFilter, setStatusFilter, barnFilter, setBarnFilter, sortBy, setSortBy,
        barnOptions, itemOptions, filtered, collapsedIds, toggleCollapse, collapseAll, expandAll,
    } = useUnifiedOrderListControls(orders, itemFilter);

    if (orders.length === 0) {
        return (
            <Card>
                <CardContent className="py-12 text-center">
                    <ShoppingCart className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
                    <p className="text-muted-foreground">No hay &amp; shavings orders yet.</p>
                    <p className="text-xs text-muted-foreground mt-1">
                        Pre-show hay/shavings and at-show reorders both land here, newest first.
                    </p>
                </CardContent>
            </Card>
        );
    }

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
                <StatusTabs orders={orders} statusFilter={statusFilter} onStatusFilter={setStatusFilter} itemFilter={itemFilter} barnFilter={barnFilter} />
                <div className="flex items-center gap-2">
                    {isLive && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" /> Auto-updating
                        </span>
                    )}
                    <Button variant="outline" size="sm" onClick={onRefresh} disabled={isRefreshing}>
                        <RefreshCw className={cn('h-4 w-4 mr-1', isRefreshing && 'animate-spin')} /> Refresh
                    </Button>
                </div>
            </div>
            <SupplyFilterBar
                search={search} onSearch={setSearch}
                barnFilter={barnFilter} onBarnFilter={setBarnFilter} barnOptions={barnOptions}
                itemFilter={itemFilter} onItemFilter={setItemFilter} itemOptions={itemOptions}
                sortBy={sortBy} onSortBy={setSortBy}
            />
            <div className="flex items-center flex-wrap gap-1.5">
                {onSelectMany && (
                    <>
                        <Button variant="outline" size="sm" className="h-8 text-xs" disabled={filtered.length === 0}
                            onClick={() => onSelectMany(filtered.map(o => o.id), true)}>
                            Select all ({filtered.length})
                        </Button>
                        <Button variant="outline" size="sm" className="h-8 text-xs" disabled={filtered.length === 0}
                            onClick={() => onSelectMany(filtered.map(o => o.id), false)}>
                            Deselect all
                        </Button>
                    </>
                )}
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={expandAll}>Expand all</Button>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={collapseAll}>Collapse all</Button>
            </div>
            <div className="hidden md:flex items-center gap-3 px-4 text-[10px] font-semibold uppercase text-muted-foreground">
                <span className="flex-1">Order / Customer</span>
                <span className="w-24 shrink-0">Location</span>
                <span className="w-32 shrink-0">Items</span>
                <span className="w-28 shrink-0">Status</span>
                <span className="w-40 shrink-0">Progress</span>
                <span className="w-24 shrink-0 text-right">Actions</span>
            </div>
            {filtered.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No orders match your search or filter.</p>
            ) : (
                <div className="space-y-2">
                    {filtered.map(o => (
                        <SupplyOrderCard
                            key={o.id} order={o} onFulfill={onFulfill} showName={showName}
                            collapsed={collapsedIds.has(o.id)} onToggleCollapse={() => toggleCollapse(o.id)}
                            selected={selectedIds?.has(o.id)} onToggleSelect={onToggleSelect}
                            unitOf={unitOf} itemFilter={itemFilter}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};

const pluralize = (qty) => (qty === 1 ? '' : 's');

// Robert: "we click on these buttons and then generate load sheet... it's
// taking this amount of shavings to barn A and barn B and it tells us what
// we need to load." Shows the checked orders totaled up, by supply and by
// barn/stall, with a print button and a bulk "mark out for delivery."
// Permanent side panel (not a popup) — Robert's mockup keeps this visible at
// all times next to the order list, live-updating as orders are checked.
const LoadSheetPanel = ({ orders, supplies, sortBy, onSortBy, onMarkOutForDelivery, onPrint, onOpenMap, isBusy, itemFilter }) => {
    const { bySupply, byBarn, orderCount } = useMemo(() => buildLoadSheet(orders, supplies, itemFilter), [orders, supplies, itemFilter]);
    const bySupplyEntries = [...bySupply.entries()];
    const byBarnEntries = [...byBarn.entries()].sort((a, b) => a[0].localeCompare(b[0]));

    return (
        <Card className="lg:sticky lg:top-4 h-fit">
            <CardContent className="p-4 space-y-4">
                <div>
                    <p className="font-bold text-sm flex items-center gap-2"><Truck className="h-4 w-4" /> Load Sheet</p>
                    <p className="text-xs text-muted-foreground">
                        {itemFilter?.length ? `Only: ${itemFilter.join(', ')}` : "Today's Delivery Run"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                        {orders.length} order{pluralize(orders.length)} selected · {orderCount} still {orderCount === 1 ? 'has' : 'have'} supplies to load
                    </p>
                    {onOpenMap && (
                        <Button variant="outline" size="sm" className="mt-2 h-8 text-xs w-full" onClick={onOpenMap}>
                            <MapIcon className="h-3.5 w-3.5 mr-1.5" /> Deliver on Map
                        </Button>
                    )}
                </div>

                {orders.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4">
                        Check orders in the list (or use "Add to Load") to build a load sheet.
                    </p>
                ) : (
                    <div className="space-y-5">
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">Sort:</span>
                            <div className="inline-flex rounded-md border p-0.5 bg-muted/40">
                                <Button size="sm" variant={sortBy === 'barn' ? 'default' : 'ghost'} className="h-7 text-xs" onClick={() => onSortBy('barn')}>By Barn</Button>
                                <Button size="sm" variant={sortBy === 'supply' ? 'default' : 'ghost'} className="h-7 text-xs" onClick={() => onSortBy('supply')}>By Supply</Button>
                            </div>
                        </div>

                        <div>
                            <h4 className="text-sm font-semibold mb-2">Load Totals</h4>
                            <div className="rounded-lg border divide-y">
                                {bySupplyEntries.length === 0 ? (
                                    <p className="text-sm text-muted-foreground p-3">Nothing left to load on the selected orders.</p>
                                ) : bySupplyEntries.map(([name, { qty, unit }]) => (
                                    <div key={name} className="flex items-center justify-between px-3 py-2 text-sm">
                                        <span>{name}</span>
                                        <span className="font-semibold tabular-nums">{qty} {unit}{pluralize(qty)}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {sortBy === 'barn' ? (
                            <div>
                                <h4 className="text-sm font-semibold mb-2">By Barn / Location</h4>
                                <div className="space-y-3">
                                    {byBarnEntries.map(([barnLabel, entry]) => (
                                        <div key={barnLabel} className="rounded-lg border p-3">
                                            <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                                                <p className="font-medium text-sm">{barnLabel}</p>
                                                <p className="text-xs text-muted-foreground">
                                                    {[...entry.totals.entries()].map(([n, { qty, unit }]) => `${qty} ${unit}${pluralize(qty)} ${n}`).join(' · ')}
                                                </p>
                                            </div>
                                            <div className="space-y-1">
                                                {[...entry.stalls.entries()].map(([stallLabel, itemsMap]) => (
                                                    <div key={stallLabel} className="text-xs text-muted-foreground space-y-0.5 py-1 border-t first:border-t-0">
                                                        <p className="break-words">{stallLabel}</p>
                                                        <p className="font-medium text-foreground break-words">{[...itemsMap.entries()].map(([n, { qty, unit }]) => `${qty} ${unit}${pluralize(qty)} ${n}`).join(', ')}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div>
                                <h4 className="text-sm font-semibold mb-2">By Supply</h4>
                                <div className="space-y-3">
                                    {bySupplyEntries.map(([name]) => {
                                        const rows = byBarnEntries
                                            .map(([barnLabel, entry]) => [barnLabel, entry.totals.get(name)])
                                            .filter(([, t]) => t && t.qty > 0);
                                        return (
                                            <div key={name} className="rounded-lg border p-3">
                                                <p className="font-medium text-sm mb-1.5">{name}</p>
                                                <div className="space-y-1">
                                                    {rows.map(([barnLabel, t]) => (
                                                        <div key={barnLabel} className="flex items-center justify-between text-xs text-muted-foreground">
                                                            <span>{barnLabel}</span>
                                                            <span>{t.qty} {t.unit}{pluralize(t.qty)}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <div className="flex flex-col gap-2 pt-2 border-t">
                    <Button
                        variant="outline"
                        disabled={orders.length === 0}
                        onClick={onPrint}
                    >
                        <Printer className="h-4 w-4 mr-1.5" /> Preview / Print
                    </Button>
                    <Button
                        disabled={orders.length === 0 || isBusy}
                        onClick={onMarkOutForDelivery}
                    >
                        {isBusy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Truck className="h-4 w-4 mr-1.5" />}
                        Mark as Out for Delivery
                    </Button>
                </div>
            </CardContent>
        </Card>
    );
};

const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');

// A supply's Low Inventory threshold is Item's own minLevel when the organizer
// set one (Inventory tab); otherwise fall back to 20% of stock so a show that
// never configures it still gets a sensible flag instead of none at all.
const lowInventoryThreshold = (c) => (c.minLevel != null ? c.minLevel : Math.ceil(c.total * 0.2));

// Small colored icon-badge tile — mirrors Robert's mockup's rounded
// Pending/Delivered order-count chips inside each supply card.
const OrderCountChip = ({ icon: Icon, label, value, tone }) => (
    <div className={cn('flex items-center gap-2 rounded-lg px-2.5 py-1.5 flex-1',
        tone === 'amber' ? 'bg-amber-50 dark:bg-amber-950/30' : 'bg-emerald-50 dark:bg-emerald-950/30')}>
        <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-white shrink-0',
            tone === 'amber' ? 'bg-amber-500' : 'bg-emerald-600')}>
            <Icon className="h-3.5 w-3.5" />
        </span>
        <div className="leading-tight">
            <p className="text-[10px] uppercase text-muted-foreground">{label}</p>
            <p className={cn('text-sm font-bold', tone === 'amber' ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400')}>{value}</p>
        </div>
    </div>
);

// One card per supply's stock (+ an All Supplies rollup) — Robert's mockup
// shows this row on the main Supply Orders page itself, not tucked away in a
// separate tab, so it's a standalone hook + grid the List/Map/Analytics
// views all render above their own content.
const useSupplyStockCards = (supplies, allOrders, soldForSupply, deliveredForSupply) => {
    const cards = useMemo(() => supplies.map((s, i) => {
        const total = s.stockQty || 0;
        const delivered = deliveredForSupply(s);
        const sold = soldForSupply(s);
        // Robert's mockup: Total Inventory / Delivered / Committed / Available —
        // Committed is stock already sold but not yet delivered (in progress);
        // Available is what's left to sell (Total minus everything sold).
        const committed = Math.max(0, sold - delivered);
        const remaining = Math.max(0, total - delivered);
        const available = Math.max(0, total - sold);
        const pct = total > 0 ? Math.round((delivered / total) * 100) : 0;
        let pendingOrders = 0, deliveredOrders = 0;
        for (const o of allOrders) {
            const item = (o.items || []).find(it => it?.type === 'supply' && (it.refId === s.id || it.refId === s.name));
            if (!item) continue;
            const { status } = getItemStatus(o, item.refId);
            if (status === 'delivered') deliveredOrders += 1; else pendingOrders += 1;
        }
        return {
            id: s.id || s.name, name: s.name || 'Supply', unit: s.unit || 'unit', minLevel: s.minLevel,
            total, delivered, committed, remaining, available, pct, pendingOrders, deliveredOrders,
            palette: STAT_COLOR_PALETTE[i % STAT_COLOR_PALETTE.length],
        };
    }), [supplies, allOrders, soldForSupply, deliveredForSupply]);

    const allSuppliesCard = useMemo(() => ({
        id: '__all__', name: 'All Supplies', unit: 'unit', minLevel: null,
        total: cards.reduce((sum, c) => sum + c.total, 0),
        delivered: cards.reduce((sum, c) => sum + c.delivered, 0),
        committed: cards.reduce((sum, c) => sum + c.committed, 0),
        remaining: cards.reduce((sum, c) => sum + c.remaining, 0),
        available: cards.reduce((sum, c) => sum + c.available, 0),
        pendingOrders: cards.reduce((sum, c) => sum + c.pendingOrders, 0),
        deliveredOrders: cards.reduce((sum, c) => sum + c.deliveredOrders, 0),
        pct: 0,
        palette: STAT_COLOR_PALETTE[4],
    }), [cards]);
    allSuppliesCard.pct = allSuppliesCard.total > 0 ? Math.round((allSuppliesCard.delivered / allSuppliesCard.total) * 100) : 0;

    return { cards, allSuppliesCard };
};

const SupplyStockCardsGrid = ({ cards, allSuppliesCard }) => (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[...cards, allSuppliesCard].map(c => {
            const threshold = lowInventoryThreshold(c);
            const isLow = c.id !== '__all__' && c.total > 0 && c.available <= threshold;
            return (
                <Card key={c.id} className={cn(c.palette.bg, c.palette.border)}>
                    <CardContent className="p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <p className={cn('font-bold text-sm', c.palette.text)}>{c.name}</p>
                                <p className="text-[10px] text-muted-foreground uppercase">{c.unit}s</p>
                            </div>
                            {c.id !== '__all__' && (
                                <Badge className={cn('text-[10px]', isLow ? 'bg-red-600' : 'bg-emerald-600', 'text-white')}>
                                    {isLow ? 'Low Stock' : 'In Stock'}
                                </Badge>
                            )}
                        </div>
                        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                            <div><p className="text-muted-foreground text-[10px] uppercase">Total Inventory</p><p className="font-semibold">{c.total}</p></div>
                            <div><p className="text-muted-foreground text-[10px] uppercase">Sold</p><p className="font-semibold">{c.delivered + c.committed}</p></div>
                            <div><p className="text-muted-foreground text-[10px] uppercase">Delivered</p><p className="font-semibold text-emerald-600">{c.delivered}</p></div>
                            <div><p className="text-muted-foreground text-[10px] uppercase">To deliver</p><p className={cn('font-semibold', c.committed > 0 && 'text-amber-600')}>{c.committed}</p></div>
                            <div><p className="text-muted-foreground text-[10px] uppercase">Remaining</p><p className="font-semibold">{c.remaining}</p></div>
                            <div><p className="text-muted-foreground text-[10px] uppercase">Available to sell</p><p className={cn('font-semibold', isLow && 'text-red-600')}>{c.available}</p></div>
                        </div>
                        <div>
                            <div className="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${Math.min(c.pct, 100)}%` }} />
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-1">{c.pct}% delivered</p>
                        </div>
                        <div className="flex gap-2">
                            <OrderCountChip icon={Clock} label="Pending" value={c.pendingOrders} tone="amber" />
                            <OrderCountChip icon={Truck} label="Delivered" value={c.deliveredOrders} tone="emerald" />
                        </div>
                    </CardContent>
                </Card>
            );
        })}
    </div>
);

// Icon-badge stat tiles for the Hay & Shavings tab's own Total/Delivered/Out
// for Delivery/Ready to Load/Pending row — Robert's mockup gives these a
// colored icon circle + a % of total, distinct from the plain text-only KPI
// tiles every other section uses.
const SUPPLY_TILE_META = [
    { key: 'total', label: 'Total Orders', icon: ClipboardList, tone: 'blue' },
    { key: 'delivered', label: 'Delivered', icon: CheckCircle2, tone: 'emerald' },
    { key: 'outForDelivery', label: 'Out for Delivery', icon: Truck, tone: 'amber' },
    { key: 'readyToLoad', label: 'Ready to Load', icon: Package, tone: 'blue' },
    { key: 'pending', label: 'Pending', icon: Clock, tone: 'slate' },
];
const SUPPLY_TILE_TONES = {
    blue: { bg: 'bg-blue-50 dark:bg-blue-950/20', border: 'border-blue-200 dark:border-blue-800', icon: 'bg-blue-500', text: 'text-blue-700 dark:text-blue-300' },
    emerald: { bg: 'bg-emerald-50 dark:bg-emerald-950/20', border: 'border-emerald-200 dark:border-emerald-800', icon: 'bg-emerald-600', text: 'text-emerald-700 dark:text-emerald-300' },
    amber: { bg: 'bg-amber-50 dark:bg-amber-950/20', border: 'border-amber-200 dark:border-amber-800', icon: 'bg-amber-500', text: 'text-amber-700 dark:text-amber-300' },
    slate: { bg: 'bg-slate-50 dark:bg-slate-900/40', border: 'border-slate-200 dark:border-slate-700', icon: 'bg-slate-400', text: 'text-slate-700 dark:text-slate-300' },
};

const SupplyOrderStatTiles = ({ total, delivered, outForDelivery, readyToLoad, pending }) => {
    const values = { total, delivered, outForDelivery, readyToLoad, pending };
    return (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {SUPPLY_TILE_META.map(t => {
                const tone = SUPPLY_TILE_TONES[t.tone];
                const value = values[t.key];
                const pct = t.key !== 'total' && total > 0 ? Math.round((value / total) * 100) : null;
                return (
                    <div key={t.key} className={cn('rounded-xl border p-4 flex items-center gap-3', tone.bg, tone.border)}>
                        <span className={cn('flex h-9 w-9 items-center justify-center rounded-full text-white shrink-0', tone.icon)}>
                            <t.icon className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                            <p className="text-xs font-medium text-muted-foreground uppercase truncate">{t.label}</p>
                            <p className="flex items-baseline gap-1.5">
                                <span className={cn('text-2xl font-bold', tone.text)}>{value}</span>
                                {pct != null && <span className="text-xs text-muted-foreground">{pct}%</span>}
                            </p>
                        </div>
                    </div>
                );
            })}
        </div>
    );
};

// Robert 11-01: which barn uses how much of each supply, and what is still to
// deliver — with Barn / Item filters. Shared by the main Analytics tab and the
// Hay & Shavings Analytics view so both always agree.
const SupplyByBarnReport = ({ rows, showName }) => {
    const [barnPick, setBarnPick] = useState('all');
    const [itemPick, setItemPick] = useState('all');
    const barnOptions = useMemo(() => [...new Set(rows.map(r => r.barn))], [rows]);
    const itemOptions = useMemo(() => [...new Set(rows.map(r => r.name))], [rows]);
    const shown = rows.filter(r => (barnPick === 'all' || r.barn === barnPick) && (itemPick === 'all' || r.name === itemPick));
    const totals = shown.reduce((t, r) => ({
        sold: t.sold + r.sold, delivered: t.delivered + r.delivered,
        toDeliver: t.toDeliver + r.toDeliver, revenue: t.revenue + r.revenue,
    }), { sold: 0, delivered: 0, toDeliver: 0, revenue: 0 });
    // A single item selected means one unit, so a total is meaningful; mixed units are not summed as a number of "things".
    const oneUnit = new Set(shown.map(r => r.unit)).size <= 1;

    if (rows.length === 0) return null;
    return (
        <div>
            <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
                <h4 className="text-sm font-semibold flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-amber-600" /> Supplies by Barn
                </h4>
                <div className="flex items-center gap-2">
                    <Button
                        size="sm" variant="outline" className="h-8 text-xs"
                        onClick={() => printSupplyBarnReport({
                            showName, rows: shown,
                            barnLabel: barnPick === 'all' ? 'All Barns' : barnPick,
                            itemLabel: itemPick === 'all' ? 'All Items' : itemPick,
                        })}
                    >
                        <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Report
                    </Button>
                    <Select value={barnPick} onValueChange={setBarnPick}>
                        <SelectTrigger className="h-8 w-[10rem] text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all" className="text-xs">All Barns</SelectItem>
                            {barnOptions.map(b => <SelectItem key={b} value={b} className="text-xs">{b}</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select value={itemPick} onValueChange={setItemPick}>
                        <SelectTrigger className="h-8 w-[10rem] text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all" className="text-xs">All Items</SelectItem>
                            {itemOptions.map(i => <SelectItem key={i} value={i} className="text-xs">{i}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
            </div>
            <p className="text-xs text-muted-foreground mb-2">
                Every supply order that is not cancelled, the same orders you see on the Hay &amp; Shavings tab.
            </p>
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead>
                        <tr className="border-b bg-muted/30 text-xs uppercase text-muted-foreground">
                            <th className="text-left px-3 py-2 font-medium">Barn</th>
                            <th className="text-left px-3 py-2 font-medium">Item</th>
                            <th className="text-center px-3 py-2 font-medium">Sold</th>
                            <th className="text-center px-3 py-2 font-medium">Delivered</th>
                            <th className="text-center px-3 py-2 font-medium">To Deliver</th>
                            <th className="text-center px-3 py-2 font-medium">Unit</th>
                            <th className="text-right px-3 py-2 font-medium">Revenue</th>
                        </tr>
                    </thead>
                    <tbody>
                        {shown.length === 0 ? (
                            <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">No supply orders match this filter.</td></tr>
                        ) : shown.map(r => (
                            <tr key={`${r.barn}-${r.name}`} className="border-b">
                                <td className="px-3 py-2 font-medium">{r.barn}</td>
                                <td className="px-3 py-2">{r.name}</td>
                                <td className="px-3 py-2 text-center">{r.sold}</td>
                                <td className="px-3 py-2 text-center text-emerald-700 dark:text-emerald-300">{r.delivered}</td>
                                <td className={cn('px-3 py-2 text-center', r.toDeliver > 0 && 'text-amber-700 dark:text-amber-300 font-semibold')}>{r.toDeliver}</td>
                                <td className="px-3 py-2 text-center text-muted-foreground">{r.unit}</td>
                                <td className="px-3 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">${r.revenue.toLocaleString()}</td>
                            </tr>
                        ))}
                    </tbody>
                    {shown.length > 1 && (
                        <tfoot>
                            <tr className="bg-muted/30 font-semibold">
                                <td className="px-3 py-2" colSpan={2}>Total</td>
                                <td className="px-3 py-2 text-center">{oneUnit ? totals.sold : '—'}</td>
                                <td className="px-3 py-2 text-center">{oneUnit ? totals.delivered : '—'}</td>
                                <td className="px-3 py-2 text-center">{oneUnit ? totals.toDeliver : '—'}</td>
                                <td className="px-3 py-2 text-center text-muted-foreground">{oneUnit ? shown[0].unit : ''}</td>
                                <td className="px-3 py-2 text-right">${totals.revenue.toLocaleString()}</td>
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>
        </div>
    );
};

// Robert: "I also think we should have some analytics specific to hay
// shavings and barn services" — Low Inventory table + Recent Deliveries feed.
// The per-supply stock cards themselves now live above the List/Map/Analytics
// toggle (see SupplyStockCardsGrid), so they aren't repeated here.
// Skips his mockup's date-scheduled "Today's/Upcoming Orders" — this data
// model has no per-order delivery date to group by.
const SupplyAnalyticsPanel = ({ supplies, allOrders, cards, allSuppliesCard, supplyByBarn, showName }) => {
    const recentDeliveries = useMemo(() => {
        const rows = [];
        for (const o of allOrders) {
            for (const it of (o.items || [])) {
                if (it?.type !== 'supply') continue;
                const { status, stageTimestamps } = getItemStatus(o, it.refId);
                if (status !== 'delivered') continue;
                rows.push({
                    key: `${o.id}-${it.refId}`,
                    orderRef: getBookingRef(o),
                    name: it.name,
                    qty: it.qty,
                    location: o.barnName || (o.stallNumber ? `Stall ${o.stallNumber}` : (o.exhibitorName || 'Unknown')),
                    deliveredAt: stageTimestamps?.delivered || o.createdAt,
                });
            }
        }
        return rows.sort((a, b) => new Date(b.deliveredAt) - new Date(a.deliveredAt)).slice(0, 5);
    }, [allOrders]);

    if (supplies.length === 0) {
        return <p className="text-sm text-muted-foreground text-center py-8">Add supplies under Inventory to see delivery analytics.</p>;
    }

    return (
        <div className="space-y-5">
            <SupplyStockCardsGrid cards={cards} allSuppliesCard={allSuppliesCard} />

            <Card>
                <CardContent className="p-4">
                    <SupplyByBarnReport rows={supplyByBarn} showName={showName} />
                </CardContent>
            </Card>

            <div className="grid md:grid-cols-2 gap-4">
                <Card>
                    <CardContent className="p-4">
                        <p className="font-semibold text-sm flex items-center gap-1.5 mb-3">
                            <AlertCircle className="h-4 w-4 text-red-600" /> Low Inventory
                        </p>
                        <table className="w-full text-sm">
                            <thead>
                                <tr className="text-[10px] uppercase text-muted-foreground text-left">
                                    <th className="font-medium pb-1.5">Supply</th>
                                    <th className="font-medium pb-1.5 text-right">Available</th>
                                    <th className="font-medium pb-1.5 text-right">Min Level</th>
                                </tr>
                            </thead>
                            <tbody>
                                {cards.map(c => {
                                    const threshold = lowInventoryThreshold(c);
                                    const isLow = c.total > 0 && c.available <= threshold;
                                    return (
                                        <tr key={c.id} className={cn('border-t', isLow && 'bg-red-50 dark:bg-red-950/20')}>
                                            <td className={cn('py-1.5', isLow && 'text-red-700 dark:text-red-400 font-medium')}>{c.name}</td>
                                            <td className={cn('py-1.5 text-right tabular-nums', isLow && 'text-red-700 dark:text-red-400 font-semibold')}>{c.available}</td>
                                            <td className="py-1.5 text-right text-muted-foreground tabular-nums">{c.minLevel ?? '—'}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        <p className="text-[11px] text-muted-foreground mt-2">
                            Set a Min Level per supply under Inventory — without one, 20% of stock is used instead.
                        </p>
                    </CardContent>
                </Card>
                <Card>
                    <CardContent className="p-4">
                        <p className="font-semibold text-sm flex items-center gap-1.5 mb-3">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Recent Deliveries
                        </p>
                        {recentDeliveries.length === 0 ? (
                            <p className="text-sm text-muted-foreground">Nothing delivered yet.</p>
                        ) : (
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="text-[10px] uppercase text-muted-foreground text-left">
                                        <th className="font-medium pb-1.5">Order #</th>
                                        <th className="font-medium pb-1.5">Location</th>
                                        <th className="font-medium pb-1.5">Item</th>
                                        <th className="font-medium pb-1.5 text-right">When</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {recentDeliveries.map(r => (
                                        <tr key={r.key} className="border-t">
                                            <td className="py-1.5 font-mono text-[11px] text-muted-foreground">#{r.orderRef}</td>
                                            <td className="py-1.5 truncate max-w-[8rem]">{r.location}</td>
                                            <td className="py-1.5">{r.qty} × {r.name}</td>
                                            <td className="py-1.5 text-right text-xs text-muted-foreground whitespace-nowrap">{fmtDateTime(r.deliveredAt)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
};

// Old shows priced each barn directly (barn.pricePerNight, typed on a Stall Fees
// row that WAS the barn) — sometimes WITH an all-barns Per-Night "extra" fee
// already stacked on top of it (that stacking is the whole point of the new
// model; it isn't new here). That row is gone — a barn's rate is now derived
// by adding up every Per-Night fee scoped to it. Run once, at load: for each
// barn, TOP UP the difference between its old price and whatever the existing
// fees already derive for it, scoped to just that barn, so the total a stall
// there charges doesn't change. Checking merely "is some per-night fee scoped
// to this barn" (rather than whether the amounts add up) undercounts whenever
// an all-barns fee already applies — it would look "covered" even when its
// amount is less than the barn's own price, and the gap would be lost.
export const migrateBarnPricesToFees = (barnList, feeList) => {
    const migrated = [...feeList];
    for (const barn of barnList) {
        const oldPrice = Number(barn.pricePerNight) || 0;
        if (oldPrice <= 0) continue;
        const derivedSoFar = nightlyRateForBarn(barn.id, feeList);
        if (derivedSoFar >= oldPrice) continue; // an All-Barns default fee already reaches (or exceeds) the old price
        // A barn that gets its own named fee stops inheriting the All-Barns
        // default entirely (see barnHasOwnFee in extraStallFees.js) — so the
        // new fee must cover the barn's FULL old price, not just the shortfall
        // against the default it's about to lose.
        migrated.push({
            id: uuidv4(),
            name: barn.feeLabel || barn.name,
            appliesTo: [barn.id],
            amount: oldPrice,
            unitType: 'per_night',
            paymentTiming: barn.paymentTiming || 'pre_entry',
            dueDate: barn.dueDate || '',
            lateFee: barn.lateFee || 0,
            feeLocked: !!barn.feeLocked,
        });
    }
    return migrated;
};

// Same migration as migrateBarnPricesToFees, for RV areas moving from a price
// typed directly on the area (old pricingModel/pricePerNight/flatRate fields)
// to the new RV Fees list. An area priced Flat migrates its flatRate; Per
// Night migrates its pricePerNight — whichever pricingModel it was on.
export const migrateRvPricesToFees = (rvList, feeList) => {
    const migrated = [...feeList];
    for (const rv of rvList) {
        const isFlat = (rv.pricingModel || 'nightly') === 'flat';
        const oldPrice = Number(isFlat ? rv.flatRate : rv.pricePerNight) || 0;
        if (oldPrice <= 0) continue;
        const derivedSoFar = isFlat ? flatRateForRvArea(rv.id, feeList) : nightlyRateForRvArea(rv.id, feeList);
        if (derivedSoFar >= oldPrice) continue; // an All-RV-Areas default fee already reaches (or exceeds) the old price
        migrated.push({
            id: uuidv4(),
            name: rv.feeLabel || rv.name,
            appliesTo: [rv.id],
            amount: oldPrice,
            cost: Number(isFlat ? rv.costFlat : rv.costPerNight) || 0,
            unitType: isFlat ? 'flat' : 'per_night',
            paymentTiming: rv.paymentTiming || 'pre_entry',
            dueDate: rv.dueDate || '',
            lateFee: rv.lateFee || 0,
            feeLocked: !!rv.feeLocked,
        });
    }
    return migrated;
};

// A single Stall Fee row — collapsible like an RvAreaCard fee row, so a long
// list of fees (circuit fee, per-barn rates, late fees...) can be tidied away.
const ExtraStallFeeRow = ({ fee, barns, onUpdateField, onRemove }) => {
    const [expanded, setExpanded] = useState(true);
    return (
        <div className={cn('rounded-lg border border-l-4 border-l-blue-500 bg-muted/20 p-3 space-y-2', fee.feeLocked && 'opacity-70')}>
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        title={expanded ? 'Minimize fee' : 'Open fee'}
                        onClick={() => setExpanded(!expanded)}
                    >
                        {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </Button>
                    <Input
                        value={fee.name || ''}
                        onChange={(e) => onUpdateField('name', e.target.value)}
                        disabled={fee.feeLocked}
                        placeholder="Fee name (e.g. Circuit Fee)"
                        className="h-7 text-sm font-medium border-none shadow-none px-0 focus-visible:ring-0 max-w-[16rem] bg-transparent"
                    />
                    <Badge variant="outline" className="text-[10px] font-normal shrink-0">{scopeLabelForFee(fee, barns)}</Badge>
                    {fee.feeLocked && <Lock className="h-3 w-3 text-amber-600 shrink-0" />}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <SectionLockToggle
                        locked={!!fee.feeLocked}
                        onToggle={() => onUpdateField('feeLocked', !fee.feeLocked)}
                    />
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-destructive hover:bg-destructive/10"
                        disabled={fee.feeLocked}
                        title="Delete this fee"
                        onClick={onRemove}
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
            {expanded && (
                <fieldset disabled={fee.feeLocked} className="block">
                    <FeeDetailsFields
                        item={fee}
                        onUpdate={onUpdateField}
                        unitDefault="per_night"
                        showHeader={false}
                        unitOptions={['flat', 'per_night', 'per_stall', 'per_horse', 'per_booking', 'custom']}
                        leadingCols={3}
                        leading={(
                            <>
                                <div className="space-y-1">
                                    <Label className="text-xs">Applies to</Label>
                                    <BarnScopePicker
                                        value={fee.appliesTo}
                                        barns={barns}
                                        disabled={fee.feeLocked}
                                        onChange={(val) => onUpdateField('appliesTo', val)}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Amount ($)</Label>
                                    <Input
                                        type="number"
                                        min={0}
                                        value={fee.amount || ''}
                                        onChange={(e) => onUpdateField('amount', parseFloat(e.target.value) || 0)}
                                        className="h-8 text-xs"
                                        placeholder="$0"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Cost / Expense ($)</Label>
                                    <Input
                                        type="number"
                                        min={0}
                                        value={fee.cost || ''}
                                        onChange={(e) => onUpdateField('cost', parseFloat(e.target.value) || 0)}
                                        className="h-8 text-xs"
                                        placeholder="$0"
                                        title="What this costs you, same unit as Amount — used to show profit."
                                    />
                                </div>
                            </>
                        )}
                    />
                </fieldset>
            )}
        </div>
    );
};

// RV fee row — mirrors ExtraStallFeeRow, but only Flat / Per Night unit types
// (Robert: "per night or flat fee, entire stay, those would be the two options").
const ExtraRvFeeRow = ({ fee, rvAreas, onUpdateField, onRemove }) => {
    const [expanded, setExpanded] = useState(true);
    return (
        <div className={cn('rounded-lg border border-l-4 border-l-cyan-500 bg-muted/20 p-3 space-y-2', fee.feeLocked && 'opacity-70')}>
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 shrink-0"
                        title={expanded ? 'Minimize fee' : 'Open fee'}
                        onClick={() => setExpanded(!expanded)}
                    >
                        {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </Button>
                    <Input
                        value={fee.name || ''}
                        onChange={(e) => onUpdateField('name', e.target.value)}
                        disabled={fee.feeLocked}
                        placeholder="Fee name (e.g. RV Circuit Fee)"
                        className="h-7 text-sm font-medium border-none shadow-none px-0 focus-visible:ring-0 max-w-[16rem] bg-transparent"
                    />
                    <Badge variant="outline" className="text-[10px] font-normal shrink-0">{scopeLabelForRvFee(fee, rvAreas)}</Badge>
                    {fee.feeLocked && <Lock className="h-3 w-3 text-amber-600 shrink-0" />}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <SectionLockToggle
                        locked={!!fee.feeLocked}
                        onToggle={() => onUpdateField('feeLocked', !fee.feeLocked)}
                    />
                    <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-destructive hover:bg-destructive/10"
                        disabled={fee.feeLocked}
                        title="Delete this fee"
                        onClick={onRemove}
                    >
                        <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
            {expanded && (
                <fieldset disabled={fee.feeLocked} className="block">
                    <FeeDetailsFields
                        item={fee}
                        onUpdate={onUpdateField}
                        unitDefault="per_night"
                        showHeader={false}
                        unitOptions={['flat', 'per_night']}
                        leadingCols={3}
                        leading={(
                            <>
                                <div className="space-y-1">
                                    <Label className="text-xs">Applies to</Label>
                                    <RvScopePicker
                                        value={fee.appliesTo}
                                        rvAreas={rvAreas}
                                        disabled={fee.feeLocked}
                                        onChange={(val) => onUpdateField('appliesTo', val)}
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Amount ($)</Label>
                                    <Input
                                        type="number"
                                        min={0}
                                        value={fee.amount || ''}
                                        onChange={(e) => onUpdateField('amount', parseFloat(e.target.value) || 0)}
                                        className="h-8 text-xs"
                                        placeholder="$0"
                                    />
                                </div>
                                <div className="space-y-1">
                                    <Label className="text-xs">Cost / Expense ($)</Label>
                                    <Input
                                        type="number"
                                        min={0}
                                        value={fee.cost || ''}
                                        onChange={(e) => onUpdateField('cost', parseFloat(e.target.value) || 0)}
                                        className="h-8 text-xs"
                                        placeholder="$0"
                                        title="What this costs you, same unit as Amount — used to show profit."
                                    />
                                </div>
                            </>
                        )}
                    />
                </fieldset>
            )}
        </div>
    );
};

// ── Main Dashboard ──

// Every tab value the section menu can open (used to accept ?section= from the address).
const HOUSING_SECTION_VALUES = [
    'inventory', 'fees', 'pricing', 'branding', 'notifications',
    'masterlist', 'assign', 'charts', 'supplyorders', 'calendar', 'maintenance', 'analytics',
];

const StallingDashboard = ({ show, onSave, isSaving, onUpdateBookingStatus, onUpdateBookingFields, onSaveDeliverySecrets, onSaveHorseDocSecrets, onSaveNotificationContacts, onSaveShowTimeZone, projectId, onUpdateBarns, onUpdateRvAreas, onUpdateCover, onAddBookingImmediate, onRemoveBookingImmediate, onUpdateDayNote, sectionSelectContainer, brandingContent }) => {
    const pd = show.project_data || {};
    const { toast } = useToast();
    const { profile, refreshProfile } = useAuth();
    // The open tab is kept in the address (?section=notifications), so a reload — or a
    // link — opens the same tab instead of jumping back to Inventory.
    const [activeSection, setActiveSectionState] = useState(() => {
        try {
            const want = new URLSearchParams(window.location.search).get('section');
            return want && HOUSING_SECTION_VALUES.includes(want) ? want : 'inventory';
        } catch { return 'inventory'; }
    });
    const setActiveSection = useCallback((value) => {
        setActiveSectionState(value);
        try {
            const url = new URL(window.location.href);
            url.searchParams.set('section', value);
            window.history.replaceState(window.history.state, '', url);
        } catch { /* address bar not available — the tab still switches */ }
    }, []);
    const [supplyView, setSupplyView] = useState('list'); // Hay & Shavings tab: 'list' | 'map'

    // Load Sheet — Robert: "check boxes ... and it makes a load sheet." Which
    // orders are checked (shown in a permanent side panel, not a popup), and
    // how its breakdown is sorted (by barn/location or by supply type).
    const [loadSheetIds, setLoadSheetIds] = useState(() => new Set());
    // Supplies picked in the Hay & Shavings item dropdown ([] = all) — drives the
    // list highlight, the Load Sheet panel, the printed sheet and "Mark out".
    const [supplyItemFilter, setSupplyItemFilter] = useState([]);
    const [loadSheetSort, setLoadSheetSort] = useState('barn');
    const [isMarkingOutForDelivery, setIsMarkingOutForDelivery] = useState(false);
    const toggleLoadSheetId = (id) => setLoadSheetIds(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    // Select all / Deselect all — only touches the orders passed in (the ones
    // currently visible), so orders hidden by a filter keep their checkmark.
    const setLoadSheetIdsMany = (ids, on) => setLoadSheetIds(prev => {
        const next = new Set(prev);
        ids.forEach(id => (on ? next.add(id) : next.delete(id)));
        return next;
    });

    // Stall Fee Calculator "What-If" mode — a scratch estimator, never saved. Lets
    // the organizer type a hypothetical number sold per barn/RV area (e.g. "if I
    // sell 200 stalls") to see estimated revenue/profit, separate from the Pricing
    // & Revenue Summary below it, which always reflects real booking data.
    const [whatIfMode, setWhatIfMode] = useState(false);
    const [whatIfCounts, setWhatIfCounts] = useState({}); // { [barnOrRvId]: estimatedQty }
    const whatIfQtyFor = (id, actual) => {
        const v = whatIfCounts[id];
        return v === undefined || v === '' ? actual : (Number(v) || 0);
    };
    const setWhatIfQty = (id, value) => setWhatIfCounts(prev => ({ ...prev, [id]: value }));
    // Gross -> what the show keeps, as a flat estimate (5% customer pays, ~8% show
    // absorbs). Used by Capacity, What-If and the Pricing Summary so they all agree.
    // Fees only apply once payouts are connected (before that, every payment stays
    // on the platform account).
    const estimateFees = (gross) => {
        if (!payoutsEnabled || gross <= 0) return { gross, totalFees: 0, net: gross };
        return estimateNetAfterFees(gross, processingFeeMode);
    };

    // Stall fees: a circuit fee across the whole facility, a fee on one or several
    // barns, or a barn's own per-night rate. appliesTo is 'all' (every barn) or an
    // array of barn ids — a fee can now cover any combination, not just one or all.
    // A barn's nightly rate is DERIVED from these (see the sync effect below); it is
    // never typed on the barn itself. Computed once, up front, alongside `barns` (both
    // initializers run the same migration) so the very first render already has
    // barns' prices matching the fees — the floating auto-save below only treats a
    // LATER barns/fees change as a real edit, and a mismatch here would otherwise
    // read as one, silently saving the migration before anyone touched anything.
    const [extraStallFees, setExtraStallFees] = useState(() => migrateBarnPricesToFees(
        pd.stallingService?.barns || [],
        pd.stallingService?.extraStallFees || []
    ));
    const [barns, setBarns] = useState(() => {
        const initialBarns = pd.stallingService?.barns || [];
        const fees = migrateBarnPricesToFees(initialBarns, pd.stallingService?.extraStallFees || []);
        return initialBarns.map(b => ({ ...b, pricePerNight: nightlyRateForBarn(b.id, fees) }));
    });

    // Keep each barn's pricePerNight equal to the sum of its Per-Night stall fees
    // as fees are edited, so every reader of `barns` (invoices, occupancy, analytics,
    // live booking pricing) sees the current rate without having to know fees exist.
    // Skips its first run — barns already starts correctly derived (above) — so
    // merely loading the page never looks like an edit to the auto-save effect.
    const priceSyncFirstRun = useRef(true);
    useEffect(() => {
        if (priceSyncFirstRun.current) { priceSyncFirstRun.current = false; return; }
        setBarns(prev => {
            let changed = false;
            const next = prev.map(b => {
                const rate = nightlyRateForBarn(b.id, extraStallFees);
                if (rate === (b.pricePerNight || 0)) return b;
                changed = true;
                return { ...b, pricePerNight: rate };
            });
            return changed ? next : prev;
        });
    }, [extraStallFees]);
    // RV fees: same model as stall fees — an RV area's own rate is DERIVED from
    // whichever RV fees (Flat and/or Per-Night) are scoped to it (see the sync
    // effect below), never typed on the area itself. Computed once, up front,
    // alongside `rvAreas` for the same reason as extraStallFees/barns above.
    const [extraRvFees, setExtraRvFees] = useState(() => migrateRvPricesToFees(
        pd.stallingService?.rvAreas || [],
        pd.stallingService?.extraRvFees || []
    ));
    const [rvAreas, setRvAreas] = useState(() => {
        const initialRvAreas = pd.stallingService?.rvAreas || [];
        const fees = migrateRvPricesToFees(initialRvAreas, pd.stallingService?.extraRvFees || []);
        return initialRvAreas.map(r => ({ ...r, pricePerNight: nightlyRateForRvArea(r.id, fees) }));
    });

    // Keep each RV area's pricePerNight equal to the sum of its Per-Night RV
    // fees as fees are edited — mirrors the barn sync effect above.
    const rvPriceSyncFirstRun = useRef(true);
    useEffect(() => {
        if (rvPriceSyncFirstRun.current) { rvPriceSyncFirstRun.current = false; return; }
        setRvAreas(prev => {
            let changed = false;
            const next = prev.map(r => {
                const rate = nightlyRateForRvArea(r.id, extraRvFees);
                if (rate === (r.pricePerNight || 0)) return r;
                changed = true;
                return { ...r, pricePerNight: rate };
            });
            return changed ? next : prev;
        });
    }, [extraRvFees]);
    // Each camping type's price is saved on the type too (the server prices a public
    // booking from saved numbers). Follows the fees and any type edits.
    useEffect(() => {
        setRvAreas(prev => syncCampingTypePrices(prev, extraRvFees));
    }, [extraRvFees, rvAreas]);
    // Support Spaces are no longer offered (removed from UI). We still carry any
    // previously-saved data through so it isn't lost, but it's never edited here.
    const supportSpaces = pd.stallingService?.supportSpaces || [];
    const [supplies, setSupplies] = useState(() => pd.stallingService?.supplies || []);
    const [bookings, setBookings] = useState(() => pd.stallingService?.bookings || []);

    // What this tab last knew barns/fees/RV areas/supplies to be — captured once at
    // mount. Auto-save used to write this tab's local copy of these fields on EVERY
    // save, even when this tab never touched them. A tab left open from earlier,
    // never used to edit Fees, would then overwrite a fee just added in another tab
    // with the stale copy it loaded on mount, the moment anything else about the
    // show changed (even just assigning a stall triggers this same auto-save).
    // fieldOrUnset (below) compares against this baseline so only a field THIS tab
    // actually edited is ever sent — everything else falls back to whatever the
    // database currently holds (handleSave's `?? latestSvc.field`).
    const baselineRef = useRef({ barns, extraStallFees, extraRvFees, rvAreas, supplies, supportSpaces });
    // Everything that still holds space. Passed to the barn map so a box pinned to a
    // cancelled booking is not drawn as sold.
    const liveBookingIds = useMemo(() => getLiveBookingIds(bookings), [bookings]);
    const [searchTerm, setSearchTerm] = useState('');

    // Move-in / Move-out window for the whole show. Exhibitors can only book an
    // arrival/departure inside this window. `datesLocked` holds it still so the
    // window isn't bumped by accident once it's set.
    const [moveInDate, setMoveInDate] = useState(() => pd.stallingService?.moveInDate || '');
    const [moveOutDate, setMoveOutDate] = useState(() => pd.stallingService?.moveOutDate || '');
    const [datesLocked, setDatesLocked] = useState(() => pd.stallingService?.datesLocked || false);

    // Nights for pricing (Stall Fee Calculator, Pricing & Revenue Summary): use the
    // Move-In/Move-Out window once it's set. Falls back to the show's date span only
    // before an organizer has entered Move-In/Move-Out.
    const showNights = useMemo(() => {
        const fromMoveDates = nightsInRange(moveInDate, moveOutDate).length;
        return fromMoveDates > 0 ? fromMoveDates : getShowNights(pd);
    }, [moveInDate, moveOutDate, pd]);

    // Billing mode for the whole show — how stalls are sold online:
    //   'invoice_after' — admin confirms, then an invoice is generated for payment (default)
    //   'at_booking'    — exhibitor pre-pays online at the moment they book
    // Read by the public booking flow (pay now vs request) and by invoicing.
    const [billingMode, setBillingMode] = useState(() => pd.stallingService?.billingMode || 'invoice_after');
    // Which papers each horse must have (Robert 2026-11-19). Saved with the show; read by the
    // exhibitor upload page and the Master List's Health Documents column.
    const [requiredDocs, setRequiredDocs] = useState(() => normalizeRequiredDocs(pd.stallingService?.requiredDocs));
    const [invoicingId, setInvoicingId] = useState(null); // booking currently being emailed a Stripe invoice

    // Who covers Stripe's card-processing fee on an online payment, once
    // payouts are connected — 'show' (default, matches every show's behavior
    // before this setting existed) or 'customer' (charged extra at checkout).
    // Read by stalls-create-checkout / stalls-create-invoice.
    const [processingFeeMode, setProcessingFeeMode] = useState(() => pd.stallingService?.processingFeeMode || 'show');

    // What the public Event page shows of the stalling chart — a separate, deliberately
    // narrower choice than the internal layers above (see stallLayers.PUBLIC_LAYER_IDS).
    const [chartPublish, setChartPublish] = useState(() => pd.stallingService?.chartPublish || {
        enabled: false, layers: ['number', 'name', 'trainer'], perBarnPages: true,
    });

    // Two-way sync: fees typed on the Fee Structure page (source !== 'housing') are
    // carried here so they show + can be edited from Housing too. Non-housing-category
    // fees (entry, office, admin…) pass through untouched; only stall/RV/supply-type
    // ones are surfaced in the Fees tab. Stored snake_case (the Fee Structure shape).
    const [manualFees, setManualFees] = useState(() => (pd.fees || []).filter(f => f.source !== 'housing'));
    const updateManualFee = (id, field, value) => setManualFees(prev => prev.map(f => f.id === id ? { ...f, [field]: value } : f));
    const removeManualFee = (id) => setManualFees(prev => prev.filter(f => f.id !== id));
    // Bridge a snake_case fee to the camelCase shape FeeDetailsFields expects, and
    // map edits back to snake_case so the Fee Structure page reads them correctly.
    const FEE_FIELD_MAP = { unitType: 'unit_type', paymentTiming: 'payment_timing', dueDate: 'due_date', lateFee: 'late_fee_amount', customUnitLabel: 'custom_unit_label' };
    const asInventoryShape = (f) => ({ ...f, unitType: f.unit_type, paymentTiming: f.payment_timing, dueDate: f.due_date, lateFee: f.late_fee_amount, customUnitLabel: f.custom_unit_label });
    const onUpdateManualFee = (id) => (field, value) => updateManualFee(id, FEE_FIELD_MAP[field] || field, value);
    const manualFeesByCategory = (cat) => manualFees.filter(f => feeCategory(f) === cat);
    // Bump every manual (Fee Structure-sourced) fee in one category by delta, skipping locked ones.
    const bulkAdjustManualFees = (cat, delta) => setManualFees(prev => prev.map(f =>
        (feeCategory(f) === cat && !f.fee_locked) ? { ...f, amount: Math.max(0, (Number(f.amount) || 0) + delta) } : f
    ));
    const bulkAdjustStallFees = (delta) => {
        setExtraStallFees(prev => prev.map(f => f.feeLocked ? f : { ...f, amount: Math.max(0, (Number(f.amount) || 0) + delta) }));
        bulkAdjustManualFees('stall', delta);
    };
    const bulkAdjustRvFees = (delta) => {
        setExtraRvFees(prev => prev.map(f => f.feeLocked ? f : { ...f, amount: Math.max(0, (Number(f.amount) || 0) + delta) }));
        bulkAdjustManualFees('rv', delta);
    };
    const bulkAdjustSupplyFees = (delta) => {
        setSupplies(prev => prev.map(s => s.feeLocked ? s : { ...s, price: Math.max(0, (Number(s.price) || 0) + delta) }));
        bulkAdjustManualFees('supply', delta);
    };
    // A fee that came from the Fee Structure page (no inventory item behind it).
    const renderManualFee = (f, unitOptions) => {
        const feeLocked = !!f.fee_locked;
        return (
        <div key={f.id} className={cn('rounded-lg border border-dashed bg-muted/10 p-3 space-y-2', feeLocked && 'opacity-70')}>
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">{f.name}</span>
                    <Badge variant="outline" className="text-[10px]">from Fee Structure</Badge>
                    {feeLocked && <Lock className="h-3 w-3 text-amber-600" />}
                </div>
                <div className="flex items-center gap-2">
                    <SectionLockToggle locked={feeLocked} onToggle={() => updateManualFee(f.id, 'fee_locked', !feeLocked)} />
                    <Button variant="ghost" size="icon" className="h-6 w-6 text-destructive hover:bg-destructive/10" disabled={feeLocked} onClick={() => removeManualFee(f.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                </div>
            </div>
            <fieldset disabled={feeLocked} className="block">
            <FeeDetailsFields
                item={asInventoryShape(f)}
                onUpdate={onUpdateManualFee(f.id)}
                unitDefault="per_night"
                showHeader={false}
                unitOptions={unitOptions}
                leading={(
                    <div className="space-y-1">
                        <Label className="text-xs">Amount ($)</Label>
                        <Input
                            type="number"
                            min={0}
                            value={f.amount || ''}
                            onChange={(e) => updateManualFee(f.id, 'amount', parseFloat(e.target.value) || 0)}
                            className="h-8 text-xs"
                            placeholder="$0"
                        />
                    </div>
                )}
            />
            </fieldset>
        </div>
        );
    };

    // Draft → Locked → Published lifecycle + floating auto-save state.
    // Backed by the shared module-status system (moduleStatuses.housing) so the
    // Show overview reflects it; falls back to the legacy field for older data.
    const [publishStatus, setPublishStatus] = useState(() => {
        const raw = pd.moduleStatuses?.housing || pd.stallingService?.publishStatus || 'draft';
        const m = migrateLegacyStatus(raw);
        return (m === 'locked' || m === 'published') ? m : 'draft';
    });
    const [lastSavedAt, setLastSavedAt] = useState(null);
    const [isDirty, setIsDirty] = useState(false);
    // Publishing pushes the show live on the public Events page, so it needs a
    // deliberate second step. Holds true while the "Are you sure?" dialog is open.
    const [confirmPublish, setConfirmPublish] = useState(false);
    // Locked and Published are both read-only (matches the app's isModuleEditable).
    const isLocked = publishStatus === 'locked' || publishStatus === 'published';

    // Stripe Connect payout gate (meeting 2026-09-07): a show can't go live for
    // the FIRST time until its manager has payouts enabled, so the platform's
    // commission is guaranteed from the first booking. Shows already published
    // before this existed are untouched — this only blocks the transition INTO
    // Published, never Published itself.
    const payoutsEnabled = profile?.stripe_connect_payouts_enabled === true;
    const [payoutSetupOpen, setPayoutSetupOpen] = useState(false);
    const [payoutSetupLoading, setPayoutSetupLoading] = useState(false);
    const [payoutDashboardLoading, setPayoutDashboardLoading] = useState(false);

    // Onboarding was likely started on an earlier visit and finished on Stripe's
    // site — account.updated usually syncs this within seconds, but catch up
    // immediately in case that webhook hasn't landed yet.
    useEffect(() => {
        if (profile?.stripe_connect_account_id && !payoutsEnabled) {
            invokeAsUser('stripe-connect-status', {}).then(({ data }) => {
                if (data?.payoutsEnabled) refreshProfile();
            });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const startPayoutOnboarding = async () => {
        setPayoutSetupLoading(true);
        const { data, error } = await invokeAsUser('stripe-connect-onboarding', {
            returnUrl: window.location.href,
        });
        if (error || !data?.url) {
            setPayoutSetupLoading(false);
            toast({
                variant: 'destructive',
                title: 'Could not start payout setup',
                description: error?.message || 'Please try again.',
            });
            return;
        }
        window.location.href = data.url;
    };

    // Robert's "people could go in and change their bank accounts" ask (2026-09-20):
    // once payouts are already connected, this opens Stripe's own Express Dashboard
    // in a new tab — the page Stripe provides for viewing payouts and updating bank
    // details — instead of re-running first-time onboarding.
    const openPayoutDashboard = async () => {
        setPayoutDashboardLoading(true);
        const { data, error } = await invokeAsUser('stripe-connect-onboarding', { mode: 'dashboard' });
        setPayoutDashboardLoading(false);
        if (error || !data?.url) {
            toast({
                variant: 'destructive',
                title: 'Could not open Stripe dashboard',
                description: error?.message || 'Please try again.',
            });
            return;
        }
        window.open(data.url, '_blank', 'noopener,noreferrer');
    };

    // Robert's "published before check stall and all other setting is added" catch
    // (2026-09-20): a show could hit Published with zero stall fees set up — nothing
    // stopped it, so exhibitors would see a $0 or broken price on the public booking
    // page. Same count the "Stall Fees" badge in the Fees tab shows.
    // Only fees that actually carry a price count — a fee left at $0, or one scoped
    // to a barn that has since been deleted, gives exhibitors nothing to pay.
    const stallFeeCount = extraStallFees.filter(f => Number(f.amount) > 0 && barns.some(b => feeAppliesToBarn(f, b.id))).length
        + manualFeesByCategory('stall').filter(f => Number(f.amount) > 0).length;
    const BILLING_MODE_LABELS = { invoice_after: 'Invoice after confirmation', at_booking: 'Bill at booking' };

    // Guard the lifecycle toggle: going *to* Published asks first; everything else applies now.
    const requestStatusChange = (nextStatus) => {
        if (nextStatus === publishStatus) return;
        if (nextStatus === 'published') {
            // Hard block — no bypass, matches the payout gate below. A show with no
            // stall fees has no price for exhibitors to book at, so it isn't ready.
            if (stallFeeCount === 0) {
                toast({
                    variant: 'destructive',
                    title: 'Add a stall fee before publishing',
                    description: 'This show has no stall fee with a price above $0 (for an existing barn) — add one (a barn’s nightly rate, a flat fee, etc.) in the Fees tab first, so exhibitors have a price to book at.',
                });
                return;
            }
            if (!payoutsEnabled) { setPayoutSetupOpen(true); return; }
            setConfirmPublish(true);
            return;
        }
        setPublishStatus(nextStatus);
    };

    // Sync from parent when DB changes externally (kiosk update, tab-focus refetch, immediate-save).
    // Merge to preserve any in-flight local edits to non-status fields.
    const remoteBookingsRef = pd?.stallingService?.bookings;
    useEffect(() => {
        const remote = remoteBookingsRef || [];
        setBookings(local => {
            const localById = new Map((local || []).map(b => [b.id, b]));
            return remote.map(r => {
                const lm = localById.get(r.id);
                if (!lm) return r;
                // Trust remote for anything saved immediately (status, check-in, and the
                // hay & shavings delivery pipeline); keep local for other in-progress edits.
                return {
                    ...lm,
                    status: r.status,
                    checkedInAt: r.checkedInAt,
                    checkedOutAt: r.checkedOutAt,
                    fulfillmentStatus: r.fulfillmentStatus,
                    stageTimestamps: r.stageTimestamps,
                    fulfilledAt: r.fulfilledAt,
                    // Payments are saved at once (check entry) or by Stripe on the
                    // server (card) — never held as a local-only edit — so the
                    // saved copy wins. Without this a card payment made while the
                    // page was open stayed "Unpaid" here until a full reload.
                    paymentStatus: r.paymentStatus,
                    paidAmount: r.paidAmount,
                    paidAt: r.paidAt,
                    checkNumber: r.checkNumber,
                    checkAmount: r.checkAmount,
                    checkRecordedAt: r.checkRecordedAt,
                };
            });
        });
    }, [remoteBookingsRef]);

    // Robert (2026-08-27 video): new bookings should stay unassigned until he
    // places them himself — no silent auto-assign the moment this page loads.
    // src/lib/stallAssignment.js still exports planAutoAssign/applyPlanToBarns
    // for a future explicit organizer action; nothing calls them on load here.

    // ── Barn CRUD ──
    const addBarn = () => {
        const letter = String.fromCharCode(65 + barns.length);
        const defaultType = STALL_TYPES[0];
        const id = uuidv4();
        setBarns(prev => [...prev, {
            id,
            name: `Barn ${letter}`,
            stallType: defaultType.id,
            stallCount: 10,
            // A barn's rate is derived from Per-Night stall fees, never typed here — a
            // brand new barn starts at whatever an existing "All barns" fee already
            // gives it (0 if there isn't one yet).
            pricePerNight: nightlyRateForBarn(id, extraStallFees),
            stallSize: defaultType.defaultSize,
            stalls: Array.from({ length: 10 }, (_, i) => ({
                id: uuidv4(),
                number: `${letter}${i + 1}`,
                bookingId: null,
            })),
            hasElectricity: false,
            hasWater: false,
            hasFans: false,
            notes: '',
        }]);
    };

    const updateBarn = (barnId, field, value) => {
        setBarns(prev => prev.map(b => b.id === barnId ? { ...b, [field]: value } : b));
    };

    // Apply several barn fields at once. Grid reshapes must land atomically — stalls[],
    // layoutRows, layoutCols and the aisle lines have to agree at every render.
    const updateBarnFields = (barnId, patch) => {
        setBarns(prev => prev.map(b => b.id === barnId ? { ...b, ...patch } : b));
    };

    const removeBarn = (barnId) => {
        setBarns(prev => prev.filter(b => b.id !== barnId));
    };

    // Deleting a barn also deletes its stalls and any assignments on them, so it
    // asks first (same two-step idea as removing a stall from a booking).
    const [barnToRemove, setBarnToRemove] = useState(null);
    const barnToRemoveAssigned = barnToRemove
        ? (barnToRemove.stalls || []).filter(s => s.bookingId).length
        : 0;

    // ── Stall fees (a circuit fee across the facility, or a fee on one or more
    // barns — a barn's own per-night rate is one of these, unitType 'per_night') ──
    const addExtraStallFee = () => setExtraStallFees(prev => [...prev, {
        id: uuidv4(),
        name: '',
        appliesTo: ALL_BARNS,
        amount: 0,
        cost: 0,
        unitType: 'per_night',
        paymentTiming: 'pre_entry',
        dueDate: '',
        lateFee: 0,
        feeLocked: false,
    }]);
    const updateExtraStallFee = (id, field, value) =>
        setExtraStallFees(prev => prev.map(f => f.id === id ? { ...f, [field]: value } : f));
    const removeExtraStallFee = (id) =>
        setExtraStallFees(prev => prev.filter(f => f.id !== id));

    // ── RV fees (same model as stall fees, just Flat / Per Night only) ──
    // `scope` is an array of area / camping-type ids when called from a type's "Add fee" button;
    // the plain Add Fee button passes a click event, so anything else means every RV area.
    const addExtraRvFee = (scope) => setExtraRvFees(prev => [...prev, {
        id: uuidv4(),
        name: '',
        appliesTo: Array.isArray(scope) ? scope : ALL_RV_AREAS,
        amount: 0,
        cost: 0,
        unitType: 'per_night',
        paymentTiming: 'pre_entry',
        dueDate: '',
        lateFee: 0,
        feeLocked: false,
    }]);
    const updateExtraRvFee = (id, field, value) =>
        setExtraRvFees(prev => prev.flatMap(f => {
            if (f.id !== id) return [f];
            // Ticking 2+ camping types / areas gives each its own fee line (own price).
            if (field === 'appliesTo') return splitRvFeeByScope(f, value, uuidv4);
            return [{ ...f, [field]: value }];
        }));
    const removeExtraRvFee = (id) =>
        setExtraRvFees(prev => prev.filter(f => f.id !== id));

    // Duplicate a barn (layout, box types, image, fee details) right below it,
    // with fresh ids and bookings cleared — quick way to make West Barn → Barn B.
    const duplicateBarn = (barnId) => {
        setBarns(prev => {
            const idx = prev.findIndex(b => b.id === barnId);
            if (idx === -1) return prev;
            const src = prev[idx];
            const newId = uuidv4();
            const copy = {
                ...src,
                id: newId,
                name: `${src.name} (copy)`,
                // Not src.pricePerNight — the source barn's rate may come from a fee
                // scoped to its own id specifically, which the copy isn't covered by.
                // Starts at whatever an "All barns" fee already gives it, same as a
                // brand new barn; tick the copy into the same fee's scope to match.
                pricePerNight: nightlyRateForBarn(newId, extraStallFees),
                stalls: (src.stalls || []).map(s => ({ ...s, id: uuidv4(), bookingId: null })),
            };
            const next = [...prev];
            next.splice(idx + 1, 0, copy);
            return next;
        });
    };

    const autoGenerateBarns = () => {
        if (barns.length > 0 || rvAreas.length > 0 || supportSpaces.length > 0 || supplies.length > 0) {
            toast({ title: 'Already configured', description: 'Clear existing items first or add individually.' });
            return;
        }
        const defaultBarns = [
            { id: uuidv4(), name: 'Barn A', type: 'standard', count: 20, price: 75 },
            { id: uuidv4(), name: 'Barn B', type: 'standard', count: 20, price: 75 },
            { id: uuidv4(), name: 'Tack Stalls', type: 'tack', count: 10, price: 60 },
        ];
        const generated = defaultBarns.map(b => {
            const typeInfo = STALL_TYPES.find(t => t.id === b.type) || STALL_TYPES[0];
            return {
                id: b.id,
                name: b.name,
                stallType: b.type,
                stallCount: b.count,
                pricePerNight: b.price,
                stallSize: typeInfo.defaultSize,
                stalls: Array.from({ length: b.count }, (_, i) => ({
                    id: uuidv4(),
                    number: `${b.name.charAt(0)}${i + 1}`,
                    bookingId: null,
                })),
                hasElectricity: false,
                hasWater: false,
                hasFans: false,
                notes: '',
            };
        });
        setBarns(generated);
        // A barn's rate must come from a fee, not just the pricePerNight set above —
        // otherwise it would silently drop to $0 the moment any other fee is edited
        // (see nightlyRateForBarn). One Per-Night fee per barn, matching its starting price.
        setExtraStallFees(defaultBarns.map(b => ({
            id: uuidv4(),
            name: `${b.name} Rate`,
            appliesTo: [b.id],
            amount: b.price,
            unitType: 'per_night',
            paymentTiming: 'pre_entry',
            dueDate: '',
            lateFee: 0,
            feeLocked: false,
        })));
        // Auto-generate an RV area. Its rate must be a real Per-Night RV fee, same as
        // the barns above — a bare pricePerNight showed $0 in Housing (and dropped to
        // $0 on the first fee edit) while the public booking page still charged it.
        const rvAreaId = uuidv4();
        setExtraRvFees([{
            id: uuidv4(),
            name: 'RV Parking Rate',
            appliesTo: [rvAreaId],
            amount: 45,
            cost: 0,
            unitType: 'per_night',
            paymentTiming: 'pre_entry',
            dueDate: '',
            lateFee: 0,
            feeLocked: false,
        }]);
        setRvAreas([{
            id: rvAreaId,
            name: 'RV Parking',
            spotCount: 15,
            pricePerNight: 45,
            hookupType: 'full',
            powerType: '50amp',
            hasWater: true,
            hasSewer: false,
            hasWifi: false,
            notes: '',
        }]);
        // Auto-generate common supplies
        setSupplies(SUPPLY_PRESETS.map(p => ({
            id: uuidv4(),
            name: p.name,
            price: p.defaultPrice,
            unit: p.unit,
            stockQty: 0,
            preBedding: p.preBedding || false,
            unitType: supplyUnitType(p.unit),
            ...(p.preBedding ? { paymentTiming: 'pre_entry' } : {}),
        })));
        toast({ title: 'Auto-Generated', description: '3 barns, 1 RV area, and 5 supply items created.' });
    };

    // ── RV Area CRUD ──
    const addRvArea = () => {
        const idx = rvAreas.length + 1;
        const id = uuidv4();
        setRvAreas(prev => [...prev, {
            id,
            name: `RV Area ${idx}`,
            spotCount: 10,
            // A rate comes only from a Per-Night RV fee (0 until one applies), never a
            // hidden default — otherwise Housing showed $0 while the public page charged it.
            pricePerNight: nightlyRateForRvArea(id, extraRvFees),
            hookupType: 'full',
            powerType: '50amp',
            hasWater: true,
            hasSewer: false,
            hasWifi: false,
            notes: '',
        }]);
    };

    const updateRvArea = (rvId, field, value) => {
        setRvAreas(prev => prev.map(r => r.id === rvId ? { ...r, [field]: value } : r));
    };

    const removeRvArea = (rvId) => {
        setRvAreas(prev => prev.filter(r => r.id !== rvId));
    };

    // ── Supply CRUD ──
    const addSupply = (preset = null) => {
        setSupplies(prev => [...prev, {
            id: uuidv4(),
            name: preset?.name || 'New Supply',
            price: preset?.defaultPrice || 0,
            unit: preset?.unit || 'each',
            stockQty: 0,
            preBedding: preset?.preBedding || false,
            // Pre-bedding is sold ahead of the show, so the fee defaults accordingly.
            ...(preset ? { unitType: supplyUnitType(preset.unit) } : {}),
            ...(preset?.preBedding ? { paymentTiming: 'pre_entry' } : {}),
        }]);
    };

    const updateSupply = (supplyId, field, value) => {
        setSupplies(prev => prev.map(s => s.id === supplyId ? { ...s, [field]: value } : s));
    };

    const removeSupply = (supplyId) => {
        setSupplies(prev => prev.filter(s => s.id !== supplyId));
    };

    // ── Booking CRUD ──
    // Add a fully-built manual booking (from AddBookingDialog). It already carries
    // items[] + totalAmount, so it behaves exactly like an online booking. Update
    // local state for instant display, then persist immediately so it isn't lost.
    const addBooking = async (booking) => {
        const withLog = { ...booking, activityLog: [{ at: booking.createdAt || new Date().toISOString(), message: 'Booking created' }] };
        setBookings(prev => [...prev, withLog]);
        if (onAddBookingImmediate) await onAddBookingImmediate(withLog);
    };

    // Assign a single stall to a booking from the inline dropdown (legacy manual
    // rows with no items). Pins the stall via stall.bookingId so it shows in the
    // barn map / Booked count / occupancy, and keeps booking.stallId for the
    // legacy revenue path. Clears any stall previously pinned to this booking.
    const assignSingleStall = async (booking, stallId) => {
        let next = unassignBookingStalls(barns, booking.id);
        if (stallId) next = assignStallToBooking(next, stallId, booking.id);
        const prevBarns = barns;
        setBarns(next);
        updateBooking(booking.id, 'stallId', stallId || '');
        try {
            const shown = onUpdateBarns ? await onUpdateBarns(next, prevBarns) : next;
            if (shown && shown !== next) setBarns(shown);
            logStallAssignmentChanges(prevBarns, next);
        } catch (err) {
            setBarns(err?.latest ? overlayAssignments(prevBarns, err.latest, 'stalls') : prevBarns);
            updateBooking(booking.id, 'stallId', booking.stallId || '');
        }
    };

    // Diff two barns arrays' stall.bookingId pins and log what changed for each
    // affected booking — the Assign Stalls board writes straight to barns/stalls,
    // not to the booking, so this is the one place that can see "who moved."
    const logStallAssignmentChanges = (prevBarns, nextBarns) => {
        const prevByStall = new Map();
        for (const barn of prevBarns || []) {
            for (const s of barn.stalls || []) prevByStall.set(s.id, { bookingId: s.bookingId || null, label: `${barn.name} ${s.number}` });
        }
        for (const barn of nextBarns || []) {
            for (const s of barn.stalls || []) {
                const prev = prevByStall.get(s.id);
                const prevBookingId = prev?.bookingId || null;
                const nextBookingId = s.bookingId || null;
                if (prevBookingId === nextBookingId) continue;
                const label = `${barn.name} ${s.number}`;
                if (nextBookingId) logActivity(nextBookingId, `Stall ${label} assigned`);
                if (prevBookingId) logActivity(prevBookingId, `Stall ${label} unassigned`);
            }
        }
    };

    // Same idea for RV spots (materialized R1, R2, … — see rvAssignment.js).
    const logRvAssignmentChanges = (prevAreas, nextAreas) => {
        const prevBySpot = new Map();
        for (const area of prevAreas || []) {
            for (const s of area.spots || []) prevBySpot.set(s.id, s.bookingId || null);
        }
        for (const area of nextAreas || []) {
            for (const s of area.spots || []) {
                const prevBookingId = prevBySpot.get(s.id) || null;
                const nextBookingId = s.bookingId || null;
                if (prevBookingId === nextBookingId) continue;
                if (nextBookingId) logActivity(nextBookingId, `RV spot ${s.number} assigned`);
                if (prevBookingId) logActivity(prevBookingId, `RV spot ${s.number} unassigned`);
            }
        }
    };

    // Saved straight to the database, not just to this screen: on a Locked or
    // Published show there is no Save All button and auto-save doesn't watch
    // bookings, so a local-only edit was lost on reload while the toast said saved.
    // Status has its own save path (changeBookingStatus), so it is skipped here.
    const updateBooking = async (bookingId, field, value) => {
        setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, [field]: value } : b));
        if (field !== 'status' && onUpdateBookingFields) await onUpdateBookingFields(bookingId, { [field]: value });
    };

    // Email exhibitors their private link to upload horse health papers. The links are
    // created first (saved to the show), then the edge function sends the emails from the
    // SAVED bookings. Each booking that was emailed is stamped with the date so the office
    // sees "Last requested". Returns { sent, skipped } for the caller to report.
    const requestHorseDocs = async (bookingIds, kind = 'health') => {
        const ids = [...new Set((bookingIds || []).filter(Boolean))];
        if (ids.length === 0) return { sent: [], skipped: [] };
        await onSaveHorseDocSecrets(ids);
        const { data, error } = await invokeAsUser('send-horse-doc-request', {
            projectId, bookingIds: ids, origin: window.location.origin, kind,
        });
        if (error || !data?.success) throw new Error(data?.error || error?.message || 'Could not send the emails.');
        const stamp = new Date().toISOString();
        // The request time and its Activity Log line are saved together, right away
        // (Robert 2026-12-17: every request goes into the log).
        for (const s of data.sent || []) {
            const current = bookings.find(b => b.id === s.bookingId);
            // What the email really asked for (an older deployed function does not say: then it was health papers).
            const asked = s.asked || { health: kind !== 'trailer', trailer: kind !== 'health' };
            const what = asked.health && asked.trailer ? 'Health documents and trailer information' : asked.trailer ? 'Trailer information' : 'Health documents';
            const patch = {
                ...(asked.health ? { horseDocsRequestedAt: stamp } : {}),
                ...(asked.trailer ? { trailerInfoRequestedAt: stamp } : {}),
                activityLog: [...(current?.activityLog || []), { at: stamp, message: `${what} requested by email` }],
            };
            setBookings(prev => prev.map(b => b.id === s.bookingId ? { ...b, ...patch } : b));
            if (onUpdateBookingFields) await onUpdateBookingFields(s.bookingId, patch);
        }
        return { sent: data.sent || [], skipped: data.skipped || [] };
    };

    // Append one line to a booking's Activity Log (Master List's expanded row).
    // It rides along on whatever save path the triggering action already uses —
    // same as a plain field edit, it's swept up by the next full persist — so it
    // adds no new persistence path of its own. Always applied AFTER any
    // server-returned overwrite (see changeBookingStatus) so it isn't lost.
    const logActivity = (bookingId, message) => {
        setBookings(prev => prev.map(b => b.id === bookingId
            ? { ...b, activityLog: [...(b.activityLog || []), { at: new Date().toISOString(), message }] }
            : b));
    };

    // Patch fields on a booking and show the change instantly — used by the Hay &
    // Shavings status dropdowns. This dashboard keeps its own copy of bookings (see
    // changeBookingStatus below), so calling onUpdateBookingFields directly would
    // save the new status but leave it invisible here until the page reloaded.
    // A caller can piggyback a human-readable `_activityMessage` on the patch —
    // it's logged and stripped before the patch is applied/persisted.
    const updateBookingFieldsLocal = async (bookingId, patch) => {
        const { _activityMessage, ...fields } = patch;
        setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, ...fields } : b));
        if (_activityMessage) logActivity(bookingId, _activityMessage);
        if (onUpdateBookingFields) await onUpdateBookingFields(bookingId, fields);
    };

    // Record a payment (paid-by-check, or reset to unpaid) and save it right away.
    // Money must not wait for Save All, so the activity line rides in the same
    // patch that goes to the database instead of being a local-only log entry.
    const recordPayment = async (bookingId, patch, message) => {
        const current = bookings.find(b => b.id === bookingId);
        const fullPatch = {
            ...patch,
            activityLog: [...(current?.activityLog || []), { at: new Date().toISOString(), message }],
        };
        setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, ...fullPatch } : b));
        if (onUpdateBookingFields) await onUpdateBookingFields(bookingId, fullPatch);
    };

    // Commit a whole patch from the Edit Booking dialog (contact fields, nights,
    // and a freshly-rebuilt items[]/amount/totalAmount — see AddBookingDialog's
    // edit mode). Status gets the same explicit DB save + stall-release side
    // effect a plain status change does (see changeBookingStatus below).
    const saveBookingEdit = async (bookingId, patch) => {
        const current = bookings.find(b => b.id === bookingId);
        setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, ...patch } : b));
        logActivity(bookingId, 'Booking details updated (stalls/RV/supplies or pricing)');
        // Save the edit itself right away (see updateBooking). Status is left out —
        // a status change goes through changeBookingStatus below, which also
        // releases stalls on cancel and sends the confirmation email.
        const { status: _status, ...editFields } = patch;
        if (onUpdateBookingFields) await onUpdateBookingFields(bookingId, editFields);
        if (patch.status && current && patch.status !== (current.status || 'pending')) {
            await changeBookingStatus(bookingId, patch.status);
        }
    };

    // Status changes are saved by the page above, which also releases the stalls of a
    // cancelled booking. This dashboard keeps its own copy of barns and bookings (it
    // only remounts when a different show is picked), so both are refreshed from what
    // was actually written — otherwise the barn map would keep showing the released
    // stalls as booked until the page was reloaded.
    const changeBookingStatus = async (bookingId, newStatus, activityMessage) => {
        const previousStatus = bookings.find(b => b.id === bookingId)?.status;
        const wasAlreadyConfirmed = previousStatus === 'confirmed';
        setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, status: newStatus } : b));
        const result = onUpdateBookingStatus ? await onUpdateBookingStatus(bookingId, newStatus) : null;
        // The save failed (it already showed its own error). Put the booking back to
        // what is really saved — otherwise a failed Cancel keeps showing "Cancelled"
        // with its stalls released while the database still holds them.
        if (onUpdateBookingStatus && !result) {
            setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, status: previousStatus } : b));
            return;
        }
        // Cancelling releases stalls AND RV spots server-side (see
        // updateBookingStatusImmediate) — mirror both into local state, same as barns
        // already did, so the Assign boards show them free right away instead of only
        // after a reload. baselineRef also advances so the next auto-save doesn't
        // treat this server-driven change as "no local edit" and defer to a stale copy.
        if (result?.barns) { setBarns(result.barns); baselineRef.current.barns = result.barns; }
        if (result?.rvAreas) { setRvAreas(result.rvAreas); baselineRef.current.rvAreas = result.rvAreas; }
        // The server copy has no client-only activity log, so keep whichever log is
        // longer — otherwise the "stall assigned" lines logged a moment ago (right
        // before an auto-confirm) vanish.
        if (result?.bookings) {
            setBookings(prev => result.bookings.map(rb => {
                const local = prev.find(b => b.id === rb.id);
                return local?.activityLog?.length > (rb.activityLog?.length || 0)
                    ? { ...rb, activityLog: local.activityLog }
                    : rb;
            }));
        }
        // Logged AFTER the possible result.bookings overwrite above, so a status
        // change always shows in the log even though the server response doesn't
        // know about this client-only field.
        logActivity(bookingId, activityMessage || `Status changed to ${newStatus.replace('_', ' ')}`);

        // Tell the exhibitor once, right when the organizer actually confirms —
        // not on every later edit, so re-saving a confirmed booking doesn't resend it.
        if (newStatus === 'confirmed' && !wasAlreadyConfirmed && show?.id) {
            const { error: emailError } = await invokeAsUser('send-booking-confirmed-email', {
                showId: show.id,
                bookingId,
            });
            if (emailError) {
                toast({
                    title: 'Booking confirmed, but the email failed to send',
                    description: emailError.message,
                    variant: 'destructive',
                });
            }
        }
    };

    // Robert (2026-09-23 video): "when we assign both, it can naturally change
    // to confirmed, from pending to confirmed." Watches the SAVED barns / RV /
    // bookings (not the in-progress local copy) so the status write never races
    // the assignment auto-save and can't put stale barns back.
    // Only a booking that BECOMES fully assigned since the last look is
    // confirmed — the first pass just records who is already assigned, so
    // opening a show never mass-confirms (and mass-emails) old pending bookings.
    // Only Pending moves; Cancelled / Checked In / Checked Out are never touched.
    //
    // Runs in every lifecycle state, including Locked and Published — real
    // customers only book once a show is Published, and Assign Stalls stays
    // editable in Locked/Published (only Inventory/Fees/Pricing freeze), so
    // that is exactly when this needs to fire. It used to skip while
    // Locked/Published, which meant the one case Robert asked for — assigning
    // a live customer's stalls after publish — never auto-confirmed at all.
    const fullyAssignedRef = useRef(null);
    useEffect(() => {
        const svc = pd?.stallingService || {};
        const savedBarns = svc.barns || [];
        const savedRv = ensureAllRvSpots(svc.rvAreas || []);
        const savedBookings = svc.bookings || [];
        const now = new Map();
        for (const b of savedBookings) {
            if (!b || b.orderType === 'live-supply') continue;
            const needStalls = getRequestedStallCount(b);
            const needRv = getRequestedRvCount(b);
            if (needStalls + needRv === 0) continue;
            now.set(b.id, getAssignedStallsForBooking(b, savedBarns).length >= needStalls
                && getAssignedRvSpotsForBooking(b, savedRv).length >= needRv);
        }
        const before = fullyAssignedRef.current;
        fullyAssignedRef.current = now;
        if (!before) return;
        for (const b of savedBookings) {
            if (before.get(b.id) === false && now.get(b.id) === true && (b.status || 'pending') === 'pending') {
                changeBookingStatus(b.id, 'confirmed', 'Auto-confirmed — all stalls and RV spots assigned');
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pd?.stallingService?.barns, pd?.stallingService?.rvAreas, pd?.stallingService?.bookings]);

    const removeBooking = async (bookingId) => {
        const removedIndex = bookings.findIndex(b => b.id === bookingId);
        const removedBooking = removedIndex >= 0 ? bookings[removedIndex] : null;
        setBookings(prev => prev.filter(b => b.id !== bookingId));
        const result = onRemoveBookingImmediate ? await onRemoveBookingImmediate(bookingId) : null;
        // The delete did not save (it already showed its own error): bring the booking
        // back in its old place instead of leaving it looking deleted until a reload.
        if (onRemoveBookingImmediate && !result && removedBooking) {
            setBookings(prev => {
                if (prev.some(b => b.id === bookingId)) return prev;
                const next = [...prev];
                next.splice(Math.min(removedIndex, next.length), 0, removedBooking);
                return next;
            });
            return;
        }
        // Deleting releases the booking's stalls and RV spots in the database — mirror
        // both into local state (same as changeBookingStatus does for cancel) so the
        // Assign boards show them free immediately, not only after a reload.
        if (result?.barns) { setBarns(result.barns); baselineRef.current.barns = result.barns; }
        if (result?.rvAreas) { setRvAreas(result.rvAreas); baselineRef.current.rvAreas = result.rvAreas; }
    };

    // Shared by the Bookings tab and the Master List's Actions column so both
    // download the exact same PDF instead of two copies of this logic drifting apart.
    const downloadBookingInvoice = async (booking) => {
        const assignedStalls = getAssignedStallsForBooking(booking, barns)
            .map(s => {
                const barn = barns.find(b => b.id === s.barnId);
                return { barnId: s.barnId, barnName: barn?.name, number: s.number, pricePerNight: barn?.pricePerNight || 0 };
            });
        const pricedStalls = assignedStalls;
        const total = computeBookingTotal(booking, pricedStalls, extraStallFees);
        const paid = Number(booking.paidAmount ?? (booking.paymentStatus === 'paid' ? total : 0));
        await downloadInvoicePdf({
            booking,
            show: {
                id: show.id,
                name: show.project_name,
                startDate: pd?.showDetails?.general?.startDate || pd?.startDate,
                endDate: pd?.showDetails?.general?.endDate || pd?.endDate,
                venueFacility: pd?.showDetails?.venue?.facilityName,
            },
            assignedStalls,
            extraStallFees,
            // So this downloadable PDF shows the same total Stripe will actually
            // charge when "Customer pays the fee" is on — it used to always leave
            // the fee off, understating it versus the public page and the real
            // emailed Stripe invoice (both already included it).
            processingFeeMode,
            options: {
                organizerContact: pd?.showDetails?.general?.managerContactEmail,
                // Without this the PDF always printed "Total" and never showed
                // what had already been paid — so an exhibitor who had paid in
                // full received an invoice for the whole amount again.
                amountPaid: paid,
            },
        });
    };

    const emailBookingInvoice = async (booking) => {
        setInvoicingId(booking.id);
        try {
            const res = await sendStallInvoice({ showId: show.id, bookingId: booking.id });
            // The exhibitor is emailed the payable invoice by Stripe — the admin
            // only triggers it, they don't pay. We copy the pay link to the
            // clipboard as a backup the admin can forward manually, but we never
            // open the payment page here (that looked like the admin was being
            // asked to pay).
            let copied = false;
            if (res.hostedInvoiceUrl) {
                try { await navigator.clipboard.writeText(res.hostedInvoiceUrl); copied = true; } catch { /* ignore */ }
            }
            toast({
                title: 'Invoice emailed to exhibitor',
                description: `${fmtMoney(res.amount)} invoice sent to ${res.email}. They can pay online from the email.${copied ? ' Pay link also copied to your clipboard.' : ''}`,
            });
            logActivity(booking.id, `Invoice for ${fmtMoney(res.amount)} emailed to ${res.email}`);
        } catch (e) {
            toast({ title: 'Could not send invoice', description: e.message, variant: 'destructive' });
        } finally {
            setInvoicingId(null);
        }
    };

    // Live at-show hay/shavings reorders are supplies-only (no stalls/dates) — keep
    // them out of the stall-focused Bookings tab and give them their own tab.
    const isLiveSupply = (b) => b.orderType === 'live-supply';
    const stallBookings = useMemo(() => bookings.filter(b => !isLiveSupply(b)), [bookings]);
    const liveSupplyOrders = useMemo(
        () => bookings
            // A cancelled at-show order is no longer a delivery to make — leave it out
            // of the tiles, stock counts and Load Sheet (it stays in the Master List).
            .filter(b => isLiveSupply(b) && b.status !== 'cancelled')
            // Newest first — facility works the freshest orders at the top.
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
            .map(b => ({ ...b, sourceType: 'atshow' })),
        [bookings]
    );

    // Hay/shavings bought ahead of the show (as part of the original stall
    // booking — pre-bedding or not) — a separate delivery checklist from the
    // at-show reorders above. Reuses the same card + email pipeline
    // (fulfillmentStatus / stageTimestamps / send-supply-order-email), just fed
    // from the stall booking's own items instead of a live-supply order.
    const preShowDeliveryOrders = useMemo(() => {
        return stallBookings
            .filter(b => b && b.status !== 'cancelled')
            .map(b => {
                const items = beddingItemsOf(b, supplies);
                if (!items.length) return null;
                const assignedStalls = getAssignedStallsForBooking(b, barns);
                const stallNumber = assignedStalls.map(s => s.number).filter(Boolean).join(', ');
                const barnName = [...new Set(assignedStalls.map(s => s.barnName).filter(Boolean))].join(', ');
                return {
                    id: b.id,
                    sourceType: 'preshow',
                    exhibitorName: b.exhibitorName,
                    email: b.email,
                    phone: b.phone,
                    trainerName: b.trainerName,
                    stallNumber,
                    barnName,
                    createdAt: b.createdAt,
                    fulfillmentStatus: b.fulfillmentStatus || 'new',
                    stageTimestamps: b.stageTimestamps || {},
                    itemStatuses: b.itemStatuses || {},
                    items,
                    totalAmount: items.reduce((sum, it) => sum + (Number(it.amount) || 0), 0),
                };
            })
            .filter(Boolean)
            .sort((a, b) => (a.exhibitorName || '').localeCompare(b.exhibitorName || ''));
    }, [stallBookings, barns, supplies]);

    // Every supply order regardless of pre-show vs at-show — used by the top
    // stat tiles, the unified order list, and the Load Sheet.
    const allSupplyOrders = useMemo(
        () => [...preShowDeliveryOrders, ...liveSupplyOrders],
        [preShowDeliveryOrders, liveSupplyOrders]
    );
    const supplyUnitOf = useMemo(() => unitLookup(supplies), [supplies]);
    const supplyByBarn = useMemo(() => buildSupplyByBarn(allSupplyOrders, supplies), [allSupplyOrders, supplies]);

    // Feeds the icon-badge stat tiles at the top of the Hay & Shavings tab —
    // Robert's mockup gives these their own icon + % styling, distinct from
    // the generic KPI row every other section uses.
    const supplyOrderCounts = useMemo(() => {
        const countAtStage = (key) => allSupplyOrders.filter(o => SUPPLY_STAGES[stageIndexOf(o)].key === key).length;
        return {
            total: allSupplyOrders.length,
            delivered: countAtStage('delivered'),
            outForDelivery: countAtStage('out_for_delivery'),
            readyToLoad: countAtStage('received'),
            pending: countAtStage('new'),
        };
    }, [allSupplyOrders]);

    const loadSheetOrders = useMemo(
        () => allSupplyOrders.filter(o => loadSheetIds.has(o.id)),
        [allSupplyOrders, loadSheetIds]
    );

    // Print the Load Sheet with a QR on every order line. Each order needs a
    // delivery secret first (created once, saved on the booking) — the QR link
    // can't work without it. The print window is opened FIRST, inside the click,
    // so the browser's pop-up blocker allows it while the secrets save.
    const printLoadSheetWithQr = async () => {
        const win = window.open('', '_blank');
        if (!win) {
            toast({ title: 'Pop-up blocked', description: 'Allow pop-ups for this site to print the Load Sheet.', variant: 'destructive' });
            return;
        }
        win.document.write('<p style="font-family:sans-serif;padding:24px">Preparing Load Sheet…</p>');
        try {
            const first = buildLoadSheet(loadSheetOrders, supplies, supplyItemFilter);
            let secrets = pd.deliverySecrets || {};
            let showSecret = pd.deliveryShowSecret || '';
            // The top QR lists every supply order in the show, so each one needs a secret
            // (not only the orders ticked for this load).
            const needIds = [...new Set([...first.lines.map(l => l.id), ...allSupplyOrders.map(o => o.id)])];
            const missing = needIds.filter(id => id && !secrets[id]);
            if (missing.length > 0 || !showSecret) {
                const fresh = Object.fromEntries(missing.map(id => [id, newDeliverySecret()]));
                // Saved to the show (merged with the newest copy), never onto the booking.
                ({ secrets, showSecret } = await onSaveDeliverySecrets(fresh, newDeliverySecret()));
            }
            const orders = loadSheetOrders.map(o => ({ ...o, deliverySecret: secrets[o.id] || '' }));
            await printLoadSheet({
                showName: show.project_name,
                showId: show.id,
                showSecret,
                ...buildLoadSheet(orders, supplies, supplyItemFilter),
                itemFilter: supplyItemFilter,
            }, win);
        } catch (err) {
            win.close();
            toast({ title: 'Could not print the Load Sheet', description: err.message, variant: 'destructive' });
        }
    };

    const markLoadSheetOutForDelivery = async () => {
        setIsMarkingOutForDelivery(true);
        try {
            // allowBackward: false — this sweeps many orders at once with nobody looking
            // at each item, so an item already Delivered must never be knocked back to
            // "Out for delivery" just because a sibling item on the same order is still
            // behind (the order itself still counts as "undelivered" by its slowest item).
            let skippedBackward = 0;
            for (const order of loadSheetOrders) {
                const outcome = await applyAllItemsStage({
                    order, targetKey: 'out_for_delivery',
                    onFulfill: updateBookingFieldsLocal, showName: show.project_name, toast,
                    allowBackward: false,
                    onlyItemNames: supplyItemFilter,
                });
                skippedBackward += outcome?.skippedBackward || 0;
            }
            toast({
                title: 'Out for delivery',
                description: `${loadSheetOrders.length} order${loadSheetOrders.length === 1 ? '' : 's'} marked out for delivery.`
                    + (skippedBackward > 0 ? ` ${skippedBackward} already-delivered item${skippedBackward === 1 ? '' : 's'} left untouched.` : ''),
            });
            setLoadSheetIds(new Set());
        } finally {
            setIsMarkingOutForDelivery(false);
        }
    };

    // Load Sheet quick presets (Robert's mockup): pick which orders land on the
    // sheet without checking them one by one.
    const applyLoadSheetPreset = (key) => {
        const notDelivered = allSupplyOrders.filter(o => !isDelivered(o));
        if (key === 'today') {
            const todayStr = new Date().toDateString();
            const ids = notDelivered.filter(o => o.createdAt && new Date(o.createdAt).toDateString() === todayStr).map(o => o.id);
            setLoadSheetIds(new Set(ids));
        } else if (key === 'byBarn') {
            setLoadSheetIds(new Set(notDelivered.map(o => o.id)));
            setLoadSheetSort('barn');
        } else if (key === 'allUndelivered') {
            setLoadSheetIds(new Set(notDelivered.map(o => o.id)));
        }
        // 'selected' keeps whatever is already checked — nothing to do.
    };

    const filteredBookings = useMemo(() => {
        if (!searchTerm.trim()) return stallBookings;
        const q = searchTerm.toLowerCase();
        return stallBookings.filter(b =>
            (b.exhibitorName || '').toLowerCase().includes(q) ||
            (b.horseName || '').toLowerCase().includes(q) ||
            (b.trainerName || '').toLowerCase().includes(q) ||
            getBookingRef(b).toLowerCase().includes(q)
        );
    }, [stallBookings, searchTerm]);

    // ── Live-order polling ──
    // At-show hay/shavings orders can arrive any minute. Poll the DB and merge in
    // NEW orders so the facility sees them without a manual reload. We only APPEND
    // (match by id) so in-progress edits on other bookings are never overwritten.
    const [isRefreshingOrders, setIsRefreshingOrders] = useState(false);
    const bookingsRef = useRef(bookings);
    useEffect(() => { bookingsRef.current = bookings; }, [bookings]);

    const refreshLiveOrders = useCallback(async ({ silent = false } = {}) => {
        if (!show?.id) return;
        if (!silent) setIsRefreshingOrders(true);
        try {
            const { data, error } = await supabase
                .from('projects')
                .select('project_data')
                .eq('id', show.id)
                .single();
            if (error) throw error;
            const remote = data?.project_data?.stallingService?.bookings || [];
            const known = new Set(bookingsRef.current.map(b => b.id));
            const fresh = remote.filter(b => b.orderType === 'live-supply' && !known.has(b.id));
            if (fresh.length) {
                setBookings(prev => {
                    const ids = new Set(prev.map(b => b.id));
                    const add = fresh.filter(b => !ids.has(b.id));
                    return add.length ? [...prev, ...add] : prev;
                });
                toast({
                    title: `🔔 ${fresh.length} new order${fresh.length > 1 ? 's' : ''}`,
                    description: 'New hay & shavings order came in — see the Hay & Shavings tab.',
                });
            } else if (!silent) {
                toast({ title: 'Up to date', description: 'No new orders.' });
            }
        } catch (err) {
            if (!silent) toast({ title: 'Refresh failed', description: err.message, variant: 'destructive' });
        } finally {
            if (!silent) setIsRefreshingOrders(false);
        }
    }, [show?.id, toast]);

    // Auto-poll every 30s, but only while the show is Published (live to riders).
    useEffect(() => {
        if (publishStatus !== 'published') return;
        const t = setInterval(() => refreshLiveOrders({ silent: true }), 30000);
        return () => clearInterval(t);
    }, [publishStatus, refreshLiveOrders]);

    // ── Stats ──
    const totalStalls = barns.reduce((sum, b) => sum + (b.stallCount || 0), 0);
    const totalRvSpots = rvAreas.reduce((sum, r) => sum + (r.spotCount || 0), 0);
    const confirmedOnly = bookings.filter(b => b.status === 'confirmed').length;
    const checkedInOnly = bookings.filter(b => b.status === 'checked_in').length;
    // "Confirmed" stat shows confirmed-status only.
    const confirmedBookings = confirmedOnly + checkedInOnly;
    const totalUnits = totalStalls + totalRvSpots;
    // OCCUPANCY = occupied spaces ÷ total spaces, both counted in the SAME unit
    // (physical stalls + RV spots) — not bookings ÷ units. Counts anyone actively
    // holding space (confirmed OR checked_in): assigned stalls + booked RV spots.
    const activeBookingIds = useMemo(() => new Set(
        bookings.filter(b => b.status === 'confirmed' || b.status === 'checked_in').map(b => b.id)
    ), [bookings]);
    const occupiedStalls = barns.reduce(
        (sum, barn) => sum + (barn.stalls || []).filter(s => s.bookingId && activeBookingIds.has(s.bookingId)).length,
        0
    );
    const occupiedRvSpots = bookings.reduce((sum, b) => {
        if (!activeBookingIds.has(b.id)) return sum;
        return sum + (b.items || []).filter(i => i.type === 'rv').reduce((s, it) => s + (it.qty || 0), 0);
    }, 0);
    const occupiedUnits = occupiedStalls + occupiedRvSpots;
    const occupancyRate = totalUnits > 0 ? Math.round((occupiedUnits / totalUnits) * 100) : 0;

    // Projected Revenue = everything booked (stalls + RV + supplies), not just
    // assigned stalls — so it matches the booking totals and the Stall Fee
    // Calculator's Max Revenue (which also counts RV). One amount per booking.
    const projectedRevenue = useMemo(() => {
        let total = 0;
        for (const b of bookings) {
            if (b.status === 'cancelled') continue;

            // Recomputed live (stalls × nights × current price, plus RV, supplies and
            // support) — the same figure the invoice, the balance due and Stripe all
            // use. This used to prefer the stored totalAmount, which freezes at
            // booking time: a booking made before the stall fee was set stored $0 and
            // counted as nothing here, and after any price change this figure
            // disagreed with every invoice being sent out.
            const pricedStalls = getAssignedStallsForBooking(b, barns).map(s => ({
                ...s,
                pricePerNight: barns.find(x => x.id === s.barnId)?.pricePerNight || 0,
                barnName: barns.find(x => x.id === s.barnId)?.name,
            }));
            const live = computeBookingTotal(b, pricedStalls, extraStallFees);
            if (live > 0) { total += live; continue; }

            // Legacy fallback: an old single-stall booking with no line items and no
            // stored amount — price it from the barn it sits in.
            if (b.stallId) {
                for (const barn of barns) {
                    const stall = (barn.stalls || []).find(s => s.id === b.stallId);
                    if (stall) { total += (barn.pricePerNight || 0) * (b.nights || 0); break; }
                }
            }
        }
        return total;
    }, [bookings, barns, extraStallFees]);

    // How many of each supply have been sold across live bookings — drives the
    // supply inventory (Stock on-hand → Sold → Remaining). Booking supply line
    // items carry { type:'supply', refId, qty } where refId is the supply id or name.
    const suppliesSold = useMemo(() => {
        const sold = {};
        for (const b of bookings) {
            if (b.status === 'cancelled') continue;
            for (const it of (b.items || [])) {
                if (it.type !== 'supply') continue;
                const key = it.refId;
                if (key == null) continue;
                sold[key] = (sold[key] || 0) + (it.qty || 0);
            }
        }
        return sold;
    }, [bookings]);

    // Sold count for one supply — match by id first, fall back to name (older bookings).
    const soldForSupply = (s) => (suppliesSold[s.id] || 0) + (s.id !== s.name ? (suppliesSold[s.name] || 0) : 0);

    // How much of each supply has actually gone out the door (item-level
    // status is 'delivered') — feeds the Analytics view's per-supply cards.
    const suppliesDelivered = useMemo(() => {
        const delivered = {};
        for (const b of bookings) {
            if (b.status === 'cancelled') continue;
            for (const it of (b.items || [])) {
                if (it.type !== 'supply') continue;
                const key = it.refId;
                if (key == null) continue;
                const { status } = getItemStatus(b, key);
                if (status !== 'delivered') continue;
                delivered[key] = (delivered[key] || 0) + (it.qty || 0);
            }
        }
        return delivered;
    }, [bookings]);
    const deliveredForSupply = (s) => (suppliesDelivered[s.id] || 0) + (s.id !== s.name ? (suppliesDelivered[s.name] || 0) : 0);

    const supplyStockCards = useSupplyStockCards(supplies, allSupplyOrders, soldForSupply, deliveredForSupply);

    // RV areas work the same way as barns now — the price isn't typed directly
    // on the area, it's whichever RV fees (Flat and/or Per-Night) are scoped to
    // it in the RV Fees list, added together.
    // Areas with 2+ camping types are priced type by type (rvUnits / rvPriceFees);
    // single-type areas come through unchanged.
    const rvUnits = rvPriceUnits(rvAreas);
    const rvPriceFees = expandRvFeesForTypes(rvAreas, extraRvFees);
    const rvFlatTotal = (r) => flatRateForRvArea(r.id, rvPriceFees);
    const rvNightlyRate = (r) => nightlyRateForRvArea(r.id, rvPriceFees);
    const rvIsFlat = (r) => rvFlatTotal(r) > 0;
    const rvPerSpotTotal = (r, nights) => rvNightlyRate(r) * Math.max(1, Number(nights) || 1) + rvFlatTotal(r);
    const rvCostPerSpotTotal = (r, nights) => nightlyCostForRvArea(r.id, rvPriceFees) * Math.max(1, Number(nights) || 1) + flatCostForRvArea(r.id, rvPriceFees);

    // Barns work the same way, but the price isn't typed directly on the barn —
    // it's whichever stall fees (Flat and/or Per-Night) are scoped to it in the
    // Fees tab, added together. A barn can carry a per-night base rate AND a
    // flat add-on (an install fee scoped to "all barns", say) at the same time.
    const barnFlatTotal = (barn) => flatRateForBarn(barn.id, extraStallFees);
    const barnHasNightly = (barn) => (barn.pricePerNight || 0) > 0;
    const barnIsFlat = (barn) => barnFlatTotal(barn) > 0;
    const barnPerStallTotal = (barn, nights) => computeBarnPerStallTotal(barn.id, extraStallFees, nights);
    const barnCostPerStallTotal = (barn, nights) => computeBarnPerStallCost(barn.id, extraStallFees, nights);
    // A Flat fee fully reflected in a barn's row shouldn't also appear in the
    // separate "Extra Stall Fees" list below — that would double-count it.
    // Only fold it out of that list once it actually lands on a real barn (an
    // orphaned scope — e.g. a deleted barn — stays listed so it isn't lost).
    const flatFeeMergedIntoBarnRow = (fee) => {
        if ((fee.unitType || 'per_stall') !== 'flat') return false;
        const scope = feeScope(fee);
        return scope === ALL_BARNS ? barns.length > 0 : scope.some(id => barns.some(b => b.id === id));
    };
    const isExtraFee = (f) => (f.unitType || 'per_stall') !== 'per_night' && !flatFeeMergedIntoBarnRow(f);

    // Stall Fee Calculator rows — Robert: Flat Fee and Nightly Fee are two
    // separate purchases, never one combined price ("people either buy the
    // flat fee for all nights, or they're buying a night or two — those are
    // separate"). So a barn/RV area that carries both gets TWO rows here, one
    // per fee type, each with its own price/cost/total — not one row that
    // adds them together.
    const pricingRows = (() => {
        const rows = [];
        for (const barn of barns) {
            const capacity = barn.stallCount || 0;
            const nightly = barnHasNightly(barn);
            const flat = barnIsFlat(barn);
            if (nightly) {
                const perUnit = nightlyRateForBarn(barn.id, extraStallFees) * showNights;
                const costPerUnit = nightlyCostForBarn(barn.id, extraStallFees) * showNights;
                rows.push({
                    key: `${barn.id}::night`, name: barn.name, tag: null,
                    priceLabel: `$${moneyNum((barn.pricePerNight || 0))}/night`,
                    costLabel: `$${moneyNum(nightlyCostForBarn(barn.id, extraStallFees))}/night`,
                    nightsLabel: showNights, perUnit, costPerUnit, capacity,
                });
            }
            if (flat) {
                const perUnit = barnFlatTotal(barn);
                const costPerUnit = flatCostForBarn(barn.id, extraStallFees);
                rows.push({
                    key: `${barn.id}::flat`, name: barn.name, tag: null,
                    priceLabel: `$${moneyNum(perUnit)} flat`,
                    costLabel: `$${moneyNum(costPerUnit)} flat`,
                    nightsLabel: '—', perUnit, costPerUnit, capacity,
                });
            }
            if (!nightly && !flat) {
                rows.push({
                    key: `${barn.id}::none`, name: barn.name, tag: null,
                    priceLabel: '$0', costLabel: '$0', nightsLabel: '—',
                    perUnit: 0, costPerUnit: 0, capacity,
                });
            }
        }
        for (const rv of rvUnits) {
            const capacity = rv.spotCount || 0;
            const nightly = nightlyRateForRvArea(rv.id, rvPriceFees) > 0;
            const flat = rvIsFlat(rv);
            if (nightly) {
                const perUnit = nightlyRateForRvArea(rv.id, rvPriceFees) * showNights;
                const costPerUnit = nightlyCostForRvArea(rv.id, rvPriceFees) * showNights;
                rows.push({
                    key: `${rv.id}::night`, name: rv.name, tag: '(RV)',
                    priceLabel: `$${moneyNum(nightlyRateForRvArea(rv.id, rvPriceFees))}/night`,
                    costLabel: `$${moneyNum(nightlyCostForRvArea(rv.id, rvPriceFees))}/night`,
                    nightsLabel: showNights, perUnit, costPerUnit, capacity,
                });
            }
            if (flat) {
                const perUnit = rvFlatTotal(rv);
                const costPerUnit = flatCostForRvArea(rv.id, rvPriceFees);
                rows.push({
                    key: `${rv.id}::flat`, name: rv.name, tag: '(RV)',
                    priceLabel: `$${moneyNum(perUnit)} flat`,
                    costLabel: `$${moneyNum(costPerUnit)} flat`,
                    nightsLabel: '—', perUnit, costPerUnit, capacity,
                });
            }
            if (!nightly && !flat) {
                rows.push({
                    key: `${rv.id}::none`, name: rv.name, tag: '(RV)',
                    priceLabel: '$0', costLabel: '$0', nightsLabel: '—',
                    perUnit: 0, costPerUnit: 0, capacity,
                });
            }
        }
        return rows;
    })();

    // Stall Fee Calculator numbers. Both modes take the estimated fees off, so
    // revenue is what the show actually keeps and profit is that minus cost.
    // Supplies join the same table. Unlimited stock (0) has no capacity to sell,
    // so it starts at 0 until a What-If number is typed. Supplies are bought with
    // the stalls, so they don't add their own $0.30 card charge.
    const supplyCalcRows = supplies.map(s => ({
        key: `supply::${s.id}`, name: s.name, tag: '(Supply)', isSupply: true,
        priceLabel: `$${(s.price || 0).toFixed(2)}/${s.unit || 'unit'}`,
        costLabel: `$${(s.cost || 0).toFixed(2)}/${s.unit || 'unit'}`,
        nightsLabel: '—', perUnit: s.price || 0, costPerUnit: s.cost || 0, capacity: s.stockQty || 0,
    }));
    const calcRows = [...pricingRows, ...supplyCalcRows].map(row => {
        const qty = whatIfMode ? whatIfQtyFor(row.key, row.capacity) : row.capacity;
        const gross = row.perUnit * qty;
        const f = estimateFees(gross);
        return { ...row, qty, fees: f.totalFees, revenue: f.net, profit: f.net - row.costPerUnit * qty };
    });
    const calcTotals = calcRows.reduce((t, r) => ({
        qty: t.qty + r.qty, fees: t.fees + r.fees, revenue: t.revenue + r.revenue, profit: t.profit + r.profit,
    }), { qty: 0, fees: 0, revenue: 0, profit: 0 });
    // CSV of the per-booking money table, for the show's accountant.
    const downloadBookingMoneyCsv = () => {
        const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const num = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
        const rows = analytics.bookingRows;
        const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
        const lines = [
            ['Exhibitor', 'Status', 'Payment', 'Booking total', 'Platform fee', 'Card fee', 'Show keeps', 'Cost', 'Profit'].map(q).join(','),
            ...rows.map(r => [q(r.name), q(r.status), q(r.payment), num(r.gross), num(r.platformFee), num(r.cardFee), num(r.net), num(r.cost), num(r.profit)].join(',')),
            [q('TOTAL'), '""', '""', num(sum('gross')), num(sum('platformFee')), num(sum('cardFee')), num(sum('net')), num(sum('cost')), num(sum('profit'))].join(','),
        ];
        const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${String(show.project_name || 'show').replace(/[^\w-]+/g, '_')}_booking_money.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };
    // Pricing & Revenue Summary totals: max you could sell, after the estimated fees.
    const summaryGrossRevenue = barns.reduce((sum, b) => sum + ((b.stallCount || 0) * barnPerStallTotal(b, showNights || 3)), 0)
        + rvUnits.reduce((sum, r) => sum + ((r.spotCount || 0) * rvPerSpotTotal(r, showNights || 3)), 0);
    const summaryTotalCost = barns.reduce((sum, b) => sum + ((b.stallCount || 0) * barnCostPerStallTotal(b, showNights || 3)), 0)
        + rvUnits.reduce((sum, r) => sum + ((r.spotCount || 0) * rvCostPerSpotTotal(r, showNights || 3)), 0);
    const summaryMaxRevenue = estimateFees(summaryGrossRevenue).net;
    const summaryMaxProfit = summaryMaxRevenue - summaryTotalCost;
    // Whole dollars stay clean ($228); cents always show two digits ($26.60); negatives read −$12.
    const fmt$ = (n) => {
        const v = Math.round(n * 100) / 100;
        const body = Math.abs(v).toLocaleString(undefined, Number.isInteger(v) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `${v < 0 ? '−' : ''}$${body}`;
    };

    // "Booked" counts for the Pricing Summary — reservations that aren't cancelled,
    // measured in physical spaces. Stalls use the modern stall→booking pin
    // (stall.bookingId), RV uses the booked quantity from the booking's line items.
    const reservedBookingIds = useMemo(
        () => new Set(bookings.filter(b => b.status !== 'cancelled').map(b => b.id)),
        [bookings]
    );
    const bookedStallsForBarn = (barn) =>
        (barn.stalls || []).filter(s => (s.type || 'stall') === 'stall' && s.bookingId && reservedBookingIds.has(s.bookingId)).length;
    const bookedSpotsForRvArea = (rv) =>
        bookings.reduce((sum, b) => (b.status === 'cancelled' ? sum
            : sum + (b.items || []).filter(i => i.type === 'rv' && i.refId === rv.id).reduce((s, it) => s + (it.qty || 0), 0)), 0);

    // ───── Analytics ─────
    // Computed from existing data; no DB calls. Drives the Analytics tab.
    const analytics = useMemo(() => {
        const ACTIVE_STATUSES = new Set(['confirmed', 'checked_in', 'checked_out']);
        // A 30/50 site can supply up to 50 amps, so it counts as 50 here.
        const POWER_AMPS = { '50amp': 50, '30amp': 30, '30_50amp': 50, '35amp': 35, '25amp': 25, 'none': 0 };

        // Same stall-focused set as the Bookings tab and the top stat bar — live
        // at-show hay/shavings reorders aren't stall/RV bookings and shouldn't
        // count toward booking totals, no-show rate, or revenue here.
        const relevantBookings = bookings.filter(b => !isLiveSupply(b));

        let realizedRevenue = 0;
        let stallRevenue = 0;
        let rvRevenue = 0;
        let supplyRevenue = 0;
        let supportRevenue = 0;
        let facilityFeeRevenue = 0; // extra stall fees that apply to every barn
        let cancelledCount = 0;
        let totalBookingsCount = relevantBookings.length;

        // Realized cost / profit — priced live off the current Cost fields, the
        // same way revenue is priced live off current Amount fields (see below).
        // Support spaces carry no cost basis, so they contribute revenue only.
        let realizedCost = 0;
        // Card + platform fees on what's been collected — worked out booking by
        // booking, because Stripe's $0.30 is charged once per payment. Only once
        // payouts are connected (before that every payment stays on the platform).
        let realizedFees = 0;
        const bookingRows = []; // one exact money row per confirmed booking

        // Per-area breakdowns — Robert reads occupancy and revenue barn by barn and
        // by RV hookup type, not as one show-wide number.
        const barnStats = new Map(barns.map(b => [b.id, {
            id: b.id,
            name: b.name,
            total: (b.stalls || []).filter(s => (s.type || 'stall') === 'stall').length || (b.stallCount || 0),
            occupied: (b.stalls || []).filter(s => s.bookingId && activeBookingIds.has(s.bookingId)).length,
            revenue: 0,
            bookings: 0,
        }]));
        // RV rows are grouped by hookup type ("Full Hookup", "30 Amp"…) so several
        // areas of the same kind read as one line.
        const rvTypeStats = new Map(); // key → { key, label, total, occupied, revenue }
        const rvTypeKey = (area) => `${area.hookupType || 'full'}|${area.powerType || 'none'}`;
        const rvTypeLabel = (area) => {
            const hookup = RV_HOOKUP_TYPES.find(t => t.id === (area.hookupType || 'full'))?.name || 'RV';
            const power = RV_POWER_TYPES.find(t => t.id === (area.powerType || 'none'))?.name;
            return power && power !== 'No Power' ? `${hookup} · ${power}` : hookup;
        };
        for (const area of rvUnits) {
            const key = rvTypeKey(area);
            if (!rvTypeStats.has(key)) {
                rvTypeStats.set(key, { key, label: rvTypeLabel(area), total: 0, occupied: 0, revenue: 0 });
            }
            rvTypeStats.get(key).total += area.spotCount || 0;
        }
        // Hay, shavings, mats — quantity sold and money taken, per item.
        const supplyStats = new Map(supplies.map(s => [s.id, {
            id: s.id, name: s.name, unit: s.unit || 'each', qty: 0, revenue: 0,
        }]));

        // Track demand: how many bookings request each barn/RV area
        const demandByRefId = new Map(); // refId → { name, type, count }
        const recordDemand = (refId, name, type) => {
            if (!refId) return;
            if (!demandByRefId.has(refId)) {
                demandByRefId.set(refId, { refId, name, type, count: 0 });
            }
            demandByRefId.get(refId).count += 1;
        };

        for (const b of relevantBookings) {
            if (b.status === 'cancelled') { cancelledCount += 1; continue; }
            const isActive = ACTIVE_STATUSES.has(b.status);
            const revenueBeforeBooking = realizedRevenue;
            const costBeforeBooking = realizedCost;

            // Stall money is priced live — assigned stalls (or the booked quantity, if
            // none are assigned yet) × nights × the barn's CURRENT price. The stored
            // item amount freezes at booking time, so a booking taken before the stall
            // fee was set counted as $0 here while its invoice charged the full amount.
            // Realized Revenue is built up from these parts, so the "Revenue by Source"
            // slices still add up to it exactly.
            const nights = Number(b.nights) || 1;
            const assignedForBooking = getAssignedStallsForBooking(b, barns);

            // One booking can carry two line items for the same barn (a Flat Fee item
            // plus a Nightly Fee item — see buildBarnStallOptionItems). pairStallUnits
            // (same pairing the invoice uses) hands each assigned stall to exactly ONE
            // of those items, so a barn bought as 1 Flat + 1 Nightly, both placed, is
            // never counted as 2 stalls on EACH item (2 items × the barn's whole
            // assigned count used to double stall revenue and cost).
            const stallItemsForBooking = (b.items || []).filter(x => x.type === 'stall');
            const stallCountByItem = new Map();
            for (const unit of pairStallUnits(stallItemsForBooking, assignedForBooking, nights)) {
                if (unit.stall) stallCountByItem.set(unit.item, (stallCountByItem.get(unit.item) || 0) + 1);
            }

            // One booking can carry two line items for the same barn/RV area (a
            // Flat Fee item plus a Nightly Fee item — see buildBarnStallOptionItems).
            // Demand should still count once per booking per zone, so "Peak Demand"
            // reads as booking counts and can never exceed the No-Show/Cancel total.
            const demandedInThisBooking = new Set();

            // Per-item breakdown. Revenue sums count only realized (active) bookings
            // so the "Revenue by Source" slices always add up to Realized Revenue.
            // Demand is recorded for every non-cancelled booking — a request is a
            // request whether or not it's confirmed yet.
            for (const it of b.items || []) {
                const itAmt = Number(it.amount || 0);
                if (it.type === 'stall') {
                    const barn = barns.find(x => x.id === it.refId);
                    const count = stallCountByItem.get(it) || (assignedForBooking.some(s => s.barnId === it.refId) ? 0 : Number(it.qty) || 0);
                    const nightlyRate = barn ? Number(barn.pricePerNight) || 0 : Number(it.unitPrice) || 0;
                    const flatRate = barn ? flatRateForBarn(barn.id, extraStallFees) : 0;
                    const liveStallAmt = count * stallUnitPrice(it.feeType, nightlyRate, flatRate, nights);
                    if (isActive) {
                        stallRevenue += liveStallAmt;
                        realizedRevenue += liveStallAmt;
                        if (barn) {
                            const nightlyCost = nightlyCostForBarn(barn.id, extraStallFees);
                            const flatCost = flatCostForBarn(barn.id, extraStallFees);
                            realizedCost += count * stallUnitPrice(it.feeType, nightlyCost, flatCost, nights);
                        }
                        const bs = barnStats.get(it.refId);
                        if (bs) { bs.revenue += liveStallAmt; bs.bookings += 1; }
                    }
                    if (barn && !demandedInThisBooking.has(barn.id)) {
                        demandedInThisBooking.add(barn.id);
                        recordDemand(barn.id, barn.name, 'stall');
                    }
                } else if (it.type === 'stall_fee') {
                    // Circuit / flat fees stamped onto the booking. Counted as stall
                    // money, and against a barn when the fee was scoped to exactly one
                    // barn (it.barnId). A fee spanning several barns or the whole
                    // facility belongs to no single barn, so it is tracked separately
                    // and shown as its own line under the barn table — otherwise the
                    // barn rows would not add up to Stalls revenue.
                    if (isActive) {
                        stallRevenue += itAmt;
                        realizedRevenue += itAmt;
                        const fee = extraStallFees.find(f => f.id === it.refId);
                        if (fee) realizedCost += (Number(it.qty) || 0) * (Number(fee.cost) || 0);
                        const bs = it.barnId ? barnStats.get(it.barnId) : null;
                        if (bs) bs.revenue += itAmt;
                        else facilityFeeRevenue += itAmt;
                    }
                } else if (it.type === 'rv' || it.type === 'rv_fee') {
                    if (isActive) { rvRevenue += itAmt; realizedRevenue += itAmt; }
                    if (it.type === 'rv') {
                        const area = rvUnits.find(x => x.id === it.refId);
                        if (area) {
                            if (!demandedInThisBooking.has(area.id)) {
                                demandedInThisBooking.add(area.id);
                                recordDemand(area.id, area.name, 'rv');
                            }
                            const rs = rvTypeStats.get(rvTypeKey(area));
                            if (rs && isActive) { rs.occupied += Number(it.qty) || 0; rs.revenue += itAmt; }
                            if (isActive) {
                                // RV spots can be split-purchased the same way stalls are (a
                                // Flat item + a Nightly item for the same area — see
                                // buildRvAreaOptionItems). rvCostPerSpotTotal always combined
                                // both parts, so a Flat-only item wrongly picked up the
                                // area's nightly cost too, and a split booking's cost was
                                // inflated on both items. Price each item at only the part it
                                // was actually bought under, same rule as stalls.
                                const nightlyCost = nightlyCostForRvArea(area.id, rvPriceFees);
                                const flatCost = flatCostForRvArea(area.id, rvPriceFees);
                                realizedCost += (Number(it.qty) || 0) * stallUnitPrice(it.feeType, nightlyCost, flatCost, nights);
                            }
                        }
                    }
                } else if (it.type === 'support') {
                    if (isActive) { supportRevenue += itAmt; realizedRevenue += itAmt; }
                } else if (it.type === 'supply') {
                    if (isActive) {
                        supplyRevenue += itAmt;
                        realizedRevenue += itAmt;
                        const ss = supplyStats.get(it.refId);
                        if (ss) { ss.qty += Number(it.qty) || 0; ss.revenue += itAmt; }
                        const supply = supplies.find(s => s.id === it.refId);
                        if (supply) realizedCost += (Number(it.qty) || 0) * (Number(supply.cost) || 0);
                    }
                } else if (isActive) {
                    // Anything else still belongs in the total, even if it has no slice.
                    realizedRevenue += itAmt;
                }
            }

            // Legacy booking with no line items: fall back to whatever was stored.
            if ((!b.items || b.items.length === 0) && isActive) {
                realizedRevenue += Number(b.totalAmount ?? b.amount ?? 0);
            }
            // Legacy single-stall bookings have no items[]
            if ((!b.items || b.items.length === 0) && b.stallId) {
                const barn = barns.find(x => (x.stalls || []).some(s => s.id === b.stallId));
                if (barn) recordDemand(barn.id, barn.name, 'stall');
            }

            if (isActive) {
                const gross = realizedRevenue - revenueBeforeBooking;
                const cost = realizedCost - costBeforeBooking;
                // A check never goes through Stripe, so no card fee on it — the show
                // still owes EquiPatterns the 5%.
                const isCheck = b.paymentStatus === 'check';
                const f = payoutsEnabled
                    ? netAfterFees(gross, 1, isCheck ? 'customer' : processingFeeMode)
                    : { platformFee: 0, stripeFee: 0, totalFees: 0, net: gross };
                realizedFees += f.totalFees;
                bookingRows.push({
                    id: b.id,
                    name: b.exhibitorName || '—',
                    status: b.status,
                    payment: b.paymentStatus || 'unpaid',
                    gross,
                    platformFee: f.platformFee,
                    cardFee: f.stripeFee,
                    net: f.net,
                    cost,
                    profit: f.net - cost,
                });
            }
        }

        // Peak demand zone (most-requested area)
        const demandList = [...demandByRefId.values()].sort((a, b) => b.count - a.count);
        const peakDemand = demandList[0] || null;

        // RV power load
        let ampsUsed = 0;
        let ampsCapacity = 0;
        for (const area of rvUnits) {
            const ampPer = POWER_AMPS[area.powerType] || 0;
            ampsCapacity += ampPer * (area.spotCount || 0);
        }
        for (const b of relevantBookings) {
            if (!ACTIVE_STATUSES.has(b.status)) continue;
            for (const it of b.items || []) {
                if (it.type !== 'rv') continue;
                const area = rvUnits.find(x => x.id === it.refId);
                if (!area) continue;
                ampsUsed += (POWER_AMPS[area.powerType] || 0) * (it.qty || 0);
            }
        }
        const powerLoadPct = ampsCapacity > 0 ? Math.round((ampsUsed / ampsCapacity) * 100) : 0;

        const noShowRate = totalBookingsCount > 0
            ? Math.round((cancelledCount / totalBookingsCount) * 100)
            : 0;

        return {
            occupancy: { rate: occupancyRate, occupied: occupiedUnits, total: totalUnits },
            revenue: {
                total: realizedRevenue,
                byStalls: stallRevenue,
                byRv: rvRevenue,
                bySupplies: supplyRevenue,
                bySupport: supportRevenue,
            },
            // Realized cost / profit — same live-pricing approach as revenue above,
            // using each item's current Cost field (barn/RV/supply/fee). Support
            // spaces have no cost basis and are revenue-only.
            cost: { total: realizedCost },
            // fees = card/platform fees on collected money; net = what the show keeps;
            // profit is AFTER fees (net − cost).
            fees: { total: realizedFees },
            net: { total: realizedRevenue - realizedFees },
            profit: { total: realizedRevenue - realizedFees - realizedCost },
            noShow: { count: cancelledCount, total: totalBookingsCount, rate: noShowRate },
            peakDemand,
            demandList: demandList.slice(0, 5),
            powerLoad: { ampsUsed, ampsCapacity, pct: powerLoadPct },
            // Per-area rows. rate is computed here so the UI just prints it.
            byBarn: [...barnStats.values()].map(b => ({
                ...b, rate: b.total > 0 ? Math.round((b.occupied / b.total) * 100) : 0,
            })),
            byRvType: [...rvTypeStats.values()].map(r => ({
                ...r, rate: r.total > 0 ? Math.round((r.occupied / r.total) * 100) : 0,
            })),
            bySupplyItem: [...supplyStats.values()],
            facilityFeeRevenue,
            bookingRows,
        };
    }, [bookings, barns, extraStallFees, rvAreas, extraRvFees, supplies, activeBookingIds, occupancyRate, occupiedUnits, confirmedBookings, totalUnits, payoutsEnabled, processingFeeMode]);

    const persist = useCallback(async (opts = {}) => {
        // The debounced auto-save below can fire up to 1.5s after the edit that
        // scheduled it, holding that moment's `bookings`. Anything saved in between
        // (e.g. auto-confirm on the last stall assignment) would be overwritten with
        // the old status. bookingsRef always holds the latest bookings.
        //
        // barns/extraStallFees/extraRvFees/rvAreas/supplies/supportSpaces only go out
        // when THIS tab actually changed them since baselineRef (see its comment) —
        // otherwise undefined, so the wrapper's `field ?? latest.field` keeps whatever
        // is currently saved instead of this tab's possibly-stale local copy.
        const b = baselineRef.current;
        await onSave({
            barns: fieldOrUnset(barns, b.barns),
            extraStallFees: fieldOrUnset(extraStallFees, b.extraStallFees),
            rvAreas: fieldOrUnset(rvAreas, b.rvAreas),
            extraRvFees: fieldOrUnset(extraRvFees, b.extraRvFees),
            supportSpaces: fieldOrUnset(supportSpaces, b.supportSpaces),
            supplies: fieldOrUnset(supplies, b.supplies),
            bookings: bookingsRef.current, publishStatus, manualFees, moveInDate, moveOutDate, datesLocked, billingMode, requiredDocs, processingFeeMode, chartPublish,
        }, opts);
        // What we just sent (or, for an unsent field, what this tab already believed
        // it to be) is now the newest thing THIS tab knows — resets the comparison
        // point for the next save.
        baselineRef.current = { barns, extraStallFees, extraRvFees, rvAreas, supplies, supportSpaces };
        setLastSavedAt(new Date());
        setIsDirty(false);
    }, [onSave, barns, extraStallFees, rvAreas, extraRvFees, supportSpaces, supplies, bookings, publishStatus, manualFees, moveInDate, moveOutDate, datesLocked, billingMode, requiredDocs, processingFeeMode, chartPublish]);

    const handleSave = () => persist();

    // Floating auto-save — quietly persists inventory & status edits as you work.
    // Bookings have their own immediate-save paths, so they're excluded here to
    // avoid clashing with the remote-sync effect above.
    const autoSaveFirstRun = useRef(true);
    useEffect(() => {
        if (autoSaveFirstRun.current) { autoSaveFirstRun.current = false; return; }
        setIsDirty(true);
        const t = setTimeout(() => { persist({ silent: true }); }, 1500);
        return () => clearTimeout(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [barns, extraStallFees, rvAreas, extraRvFees, supplies, publishStatus, manualFees, moveInDate, moveOutDate, datesLocked, billingMode, requiredDocs, processingFeeMode, chartPublish]);

    // KPI row at the top of the dashboard — the cards shown change with whichever
    // section is picked in the dropdown, so each section highlights numbers that
    // are actually relevant to it instead of one fixed set for every section.
    const sectionStats = useMemo(() => {
        switch (activeSection) {
            case 'inventory': {
                const cards = [
                    { label: 'Stalls', value: totalStalls },
                    { label: 'RV Spots', value: totalRvSpots },
                ];
                if (supportSpaces.length > 0) cards.push({ label: 'Support Spaces', value: supportSpaces.length });

                // Always show these common supply types so the row isn't empty before
                // anything's been added — the most commonly ordered show supplies.
                const DEFAULT_SUPPLY_LABELS = ['Hay (Grass)', 'Shavings', 'Stall Mat Rental'];
                const suppliesByName = new Map(supplies.map(s => [(s.name || '').trim().toLowerCase(), s]));
                DEFAULT_SUPPLY_LABELS.forEach(label => {
                    const key = label.toLowerCase();
                    const match = suppliesByName.get(key);
                    cards.push({ label, value: match?.stockQty || 0 });
                    if (match) suppliesByName.delete(key);
                });
                // Any other supplies actually added — custom names, Hay (Alfalfa), etc.
                suppliesByName.forEach(s => cards.push({ label: s.name || 'Supply', value: s.stockQty || 0 }));

                return cards;
            }
            case 'fees':
                return [
                    { label: 'Barns Priced', value: barns.length },
                    { label: 'RV Areas Priced', value: rvAreas.length },
                    { label: 'Extra Stall Fees', value: extraStallFees.length },
                    { label: 'Supplies Priced', value: supplies.length },
                ];
            case 'pricing':
                return [
                    { label: 'Projected Revenue', value: `$${projectedRevenue.toLocaleString()}` },
                    { label: 'Total Units', value: totalStalls + totalRvSpots },
                    { label: 'Show Nights', value: showNights },
                    { label: 'Extra Stall Fees', value: extraStallFees.length },
                ];
            case 'bookings':
                return [
                    { label: 'Bookings', value: stallBookings.length },
                    { label: 'Confirmed', value: confirmedOnly },
                    { label: 'Checked In', value: checkedInOnly },
                    { label: 'Occupancy', value: `${occupancyRate}%` },
                ];
            case 'supplyorders': {
                const countAtStage = (key) => allSupplyOrders.filter(o => SUPPLY_STAGES[stageIndexOf(o)].key === key).length;
                return [
                    { label: 'Total Orders', value: allSupplyOrders.length },
                    { label: 'Delivered', value: countAtStage('delivered') },
                    { label: 'Out for Delivery', value: countAtStage('out_for_delivery') },
                    { label: 'Ready to Load', value: countAtStage('received') },
                    { label: 'Pending', value: countAtStage('new') },
                ];
            }
            case 'masterlist': {
                const totalHorses = stallBookings.reduce(
                    (sum, b) => sum + (b.horseCount != null ? b.horseCount : (b.horseNames || []).length), 0
                );
                return [
                    { label: 'Exhibitors', value: stallBookings.length },
                    { label: 'Horses', value: totalHorses },
                    { label: 'Confirmed', value: confirmedOnly },
                    { label: 'Checked In', value: checkedInOnly },
                ];
            }
            case 'assign':
                return [
                    { label: 'Stalls Assigned', value: `${occupiedStalls} / ${totalStalls}` },
                    { label: 'RV Spots Assigned', value: `${occupiedRvSpots} / ${totalRvSpots}` },
                ];
            case 'analytics':
            default:
                return [
                    { label: 'Stalls', value: totalStalls },
                    { label: 'RV Spots', value: totalRvSpots },
                    { label: 'Bookings', value: stallBookings.length },
                    { label: 'Confirmed', value: confirmedOnly },
                    { label: 'Occupancy', value: `${occupancyRate}%` },
                    { label: 'Projected Revenue', value: `$${projectedRevenue.toLocaleString()}` },
                ];
        }
    }, [
        activeSection, totalStalls, totalRvSpots, supportSpaces, supplies, barns, rvAreas,
        extraStallFees, projectedRevenue, showNights, stallBookings, confirmedOnly, checkedInOnly,
        occupancyRate, liveSupplyOrders, preShowDeliveryOrders, occupiedStalls, occupiedRvSpots,
    ]);

    // Four grouped nav categories (Robert: "barn and event setup, booking and
    // stall management, hay/shaving and barn services, and analytics") —
    // Charts is pulled out of Analytics into here since he wants to jump
    // straight from Assign Stalls to the charts.
    const SECTION_CATEGORIES = useMemo(() => [
        {
            id: 'setup', label: 'Barn & Event Setup', icon: Warehouse,
            items: [
                { value: 'inventory', label: 'Inventory' },
                { value: 'fees', label: 'Fees' },
                { value: 'pricing', label: 'Pricing Summary' },
                { value: 'branding', label: 'Event Branding & Public Links' },
                { value: 'notifications', label: 'Notification Settings' },
            ],
        },
        {
            id: 'booking', label: 'Booking & Stall Management', icon: ClipboardList,
            count: stallBookings.length,
            // The old "Bookings" tab (plain list, edit/delete/invoice) is retired —
            // Master List now covers everything it did (Robert: "get rid of
            // bookings... put it all onto a master list"). Its TabsContent and the
            // BookingRow component are left in the file, just unreachable from here,
            // in case anything needs a second look later.
            items: [
                { value: 'masterlist', label: 'Master List' },
                { value: 'assign', label: 'Assign Stalls, RV & Camping' },
                { value: 'charts', label: 'Charts (Trends)' },
            ],
        },
        {
            id: 'supplies', label: 'Delivery Services', icon: ShoppingCart,
            count: preShowDeliveryOrders.length + liveSupplyOrders.length,
            items: [
                { value: 'supplyorders', label: `Hay & Shavings (${preShowDeliveryOrders.length + liveSupplyOrders.length})` },
            ],
        },
        {
            // Robert 11-15: day-by-day view of stalls, RV, horses and pre-delivered supplies.
            id: 'calendar', label: 'Calendar', icon: CalendarDays,
            items: [
                { value: 'calendar', label: 'Calendar' },
            ],
        },
        {
            // Robert 11-19: grounds maintenance requests - acknowledge, finish, optionally publish.
            id: 'maintenance', label: 'Grounds Maintenance', icon: Wrench,
            items: [
                { value: 'maintenance', label: 'Maintenance Requests' },
            ],
        },
        {
            id: 'analytics', label: 'Analytics', icon: BarChart3,
            items: [
                { value: 'analytics', label: 'Analytics' },
            ],
        },
    ], [stallBookings.length, preShowDeliveryOrders.length, liveSupplyOrders.length]);

    return (
        <ReadOnlyContext.Provider value={isLocked}>
        <div className="space-y-6">
            <ConfirmationDialog
                isOpen={!!barnToRemove}
                onClose={() => setBarnToRemove(null)}
                onConfirm={() => { removeBarn(barnToRemove.id); setBarnToRemove(null); }}
                title={`Delete ${barnToRemove?.name || 'this barn'}?`}
                description={`This removes the barn and its ${(barnToRemove?.stalls || []).length} stall${(barnToRemove?.stalls || []).length === 1 ? '' : 's'}${barnToRemoveAssigned > 0 ? `, including ${barnToRemoveAssigned} already assigned to bookings (they will become unassigned)` : ''}. It is saved with your next auto-save.`}
                confirmText="Delete barn"
            />
            {/* Read-only banner (Locked or Published) */}
            {isLocked && (
                <div className="flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/30 px-3 py-2 text-sm text-slate-700 dark:text-slate-300">
                    {publishStatus === 'published' ? <Globe className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                    {publishStatus === 'published'
                        ? <span><strong>Published — setup is read-only.</strong> Exhibitors can book now. Bookings and payments can still be edited. Switch to <strong>Draft</strong> (top of page) to change barns, fees or supplies.</span>
                        : <span><strong>Locked — setup is read-only.</strong> Bookings and payments can still be edited. Switch to <strong>Draft</strong> (top of page) to change barns, fees or supplies.</span>}
                </div>
            )}

            {/* KPIs — the cards shown depend on the section picked in the dropdown above.
                Master List has its own, fuller stat bar (Total Bookings/Exhibitors/
                Horses/Stalls/RV, Supplies, Revenue Summary) right above its table, so
                this generic row would just repeat the same numbers a second time. */}
            {activeSection === 'supplyorders' ? (
                <SupplyOrderStatTiles {...supplyOrderCounts} />
            ) : activeSection !== 'masterlist' && activeSection !== 'branding' && activeSection !== 'notifications' && activeSection !== 'calendar' && activeSection !== 'maintenance' && (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                    {sectionStats.map((stat, i) => {
                        const palette = STAT_COLOR_PALETTE[i % STAT_COLOR_PALETTE.length];
                        return (
                            <div key={stat.label} className={cn('rounded-xl border p-4', palette.bg, palette.border)}>
                                <p className="text-xs font-medium text-muted-foreground uppercase">{stat.label}</p>
                                <p className={cn('text-2xl font-bold', palette.text)}>{stat.value}</p>
                            </div>
                        );
                    })}
                </div>
            )}

            {sectionSelectContainer && createPortal(
                <div className="flex flex-wrap gap-2">
                    {SECTION_CATEGORIES.map(cat => {
                        const Icon = cat.icon;
                        const isActiveCategory = cat.items.some(i => i.value === activeSection);
                        const badge = cat.count > 0 && (
                            <span className={cn(
                                'inline-flex items-center justify-center rounded-full px-1.5 h-4 min-w-4 text-[10px] font-semibold',
                                isActiveCategory ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-primary/10 text-primary'
                            )}>
                                {cat.count}
                            </span>
                        );

                        // Single-item categories: a dropdown with one entry is just a slower button.
                        if (cat.items.length === 1) {
                            return (
                                <Button
                                    key={cat.id}
                                    type="button"
                                    variant={isActiveCategory ? 'default' : 'outline'}
                                    size="sm"
                                    className="h-9 text-xs gap-1.5"
                                    onClick={() => setActiveSection(cat.items[0].value)}
                                >
                                    <Icon className="h-3.5 w-3.5" />
                                    {cat.label}
                                    {badge}
                                </Button>
                            );
                        }

                        return (
                            <DropdownMenu key={cat.id}>
                                <DropdownMenuTrigger asChild>
                                    <Button
                                        type="button"
                                        variant={isActiveCategory ? 'default' : 'outline'}
                                        size="sm"
                                        className="h-9 text-xs gap-1.5"
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        {cat.label}
                                        {badge}
                                        {/* The open tab is highlighted in the dropdown and shown by the
                                            page itself — repeating its (long) name here made the button huge. */}
                                        <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start">
                                    <DropdownMenuLabel className="text-[10px] uppercase text-muted-foreground">{cat.label}</DropdownMenuLabel>
                                    {cat.items.map(item => (
                                        <DropdownMenuItem
                                            key={item.value}
                                            onClick={() => setActiveSection(item.value)}
                                            className={cn('text-xs', activeSection === item.value && 'bg-accent font-medium')}
                                        >
                                            {item.label}
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        );
                    })}
                </div>,
                sectionSelectContainer
            )}

            <Tabs value={activeSection} onValueChange={setActiveSection}>
                <div className="flex items-center justify-start flex-wrap gap-3">
                    {/* Lifecycle status + auto-save (Draft / Locked / Published) */}
                    <div className="flex items-center gap-2 sm:gap-3 rounded-full border bg-background px-2.5 py-1.5 shadow-sm">
                        <div className="flex items-center rounded-full bg-muted p-0.5">
                            {PUBLISH_STATUSES.map(s => {
                                const Icon = s.icon;
                                const isActive = publishStatus === s.id;
                                return (
                                    <button
                                        key={s.id}
                                        type="button"
                                        title={s.hint}
                                        onClick={() => requestStatusChange(s.id)}
                                        className={cn(
                                            'flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                                            isActive ? s.active : 'text-muted-foreground hover:text-foreground'
                                        )}
                                    >
                                        <Icon className="h-3.5 w-3.5" />
                                        <span className="hidden sm:inline">{s.label}</span>
                                    </button>
                                );
                            })}
                        </div>

                        <div className="h-5 w-px bg-border" />

                        {isLocked ? (
                            <span className="hidden md:inline text-[11px] text-muted-foreground whitespace-nowrap">
                                {publishStatus === 'published' ? 'Published — read-only' : 'Locked — read-only'}
                            </span>
                        ) : (
                            <>
                                <Button size="sm" onClick={handleSave} disabled={isSaving} className="h-7 rounded-full px-3">
                                    {isSaving ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Save className="h-3.5 w-3.5 mr-1.5" />}
                                    {isSaving ? 'Saving…' : 'Save All'}
                                </Button>
                                <span className="hidden md:inline text-[11px] text-muted-foreground whitespace-nowrap">
                                    {isSaving
                                        ? 'Saving…'
                                        : isDirty
                                            ? 'Unsaved changes…'
                                            : lastSavedAt
                                                ? `Saved ${lastSavedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                                : 'Auto-save on'}
                                </span>
                            </>
                        )}
                    </div>
                </div>

                {/* ── Event Branding & Public Links — cover image + public booking link ── */}
                <TabsContent value="branding" className="mt-4 min-w-0">
                    {brandingContent}
                </TabsContent>

                {/* ── Notification Settings — who gets which email (kept editable once published,
                    like Branding, because contacts change during the show) ── */}
                <TabsContent value="notifications" className="mt-4 min-w-0 space-y-4">
                    <Suspense fallback={<div className="py-8 text-center text-sm text-muted-foreground">Loading settings…</div>}>
                        <ShowTimeZoneCard value={show.project_data?.showTimeZone} onSave={onSaveShowTimeZone} />
                        <NotificationSettingsPanel
                            saved={show.project_data?.notificationContacts}
                            secrets={show.project_data?.notificationSecrets}
                            showId={show.id}
                            supplies={supplies}
                            onSave={onSaveNotificationContacts}
                        />
                    </Suspense>
                </TabsContent>

                {/* ── Inventory Tab — Livestock Housing only (counts + layouts) ── */}
                <TabsContent value="inventory" className="mt-4 min-w-0">
                          <fieldset disabled={isLocked} className={cn('space-y-4 min-w-0', isLocked && READONLY_FIELDS)}>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Building2 className="h-5 w-5 text-primary" />
                                    <h3 className="text-base font-semibold">Livestock Housing</h3>
                                    <Badge variant="outline" className="text-xs">{barns.length} area{barns.length !== 1 ? 's' : ''} · {totalStalls} stall{totalStalls !== 1 ? 's' : ''}</Badge>
                                </div>
                                <div className="flex items-center gap-2">
                                    <Button onClick={addBarn} variant="outline" size="sm" title={isLocked ? 'Switch to Draft to add barns' : undefined}>
                                        <Plus className="h-4 w-4 mr-1.5" /> Add Barn
                                    </Button>
                                    <Button onClick={autoGenerateBarns} variant="outline" size="sm" title={isLocked ? 'Switch to Draft to auto-generate barns' : undefined}>
                                        <Wand2 className="h-4 w-4 mr-1.5" /> Auto-Generate
                                    </Button>
                                </div>
                            </div>
                            <p className="text-xs text-muted-foreground -mt-2">Horse stalls, cattle pens, sheep/goat pens.</p>

                            {barns.length === 0 ? (
                                <Card>
                                    <CardContent className="py-10 text-center">
                                        <Warehouse className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                                        <p className="text-sm text-muted-foreground">No livestock housing configured. Click "Add Barn" or "Auto-Generate" to get started.</p>
                                    </CardContent>
                                </Card>
                            ) : (
                                <div className="space-y-4">
                                    {barns.map(barn => (
                                        <BarnCard
                                            key={barn.id}
                                            barn={barn}
                                            showId={show.id}
                                            venueName={pd.venueName || ''}
                                            showName={pd.showName || show.project_name || ''}
                                            onUpdate={(field, value) => updateBarn(barn.id, field, value)}
                                            onUpdateFields={(patch) => updateBarnFields(barn.id, patch)}
                                            onRemove={() => setBarnToRemove(barn)}
                                            onDuplicate={() => duplicateBarn(barn.id)}
                                            liveBookingIds={liveBookingIds}
                                            moveInDate={moveInDate}
                                            moveOutDate={moveOutDate}
                                            datesLocked={datesLocked}
                                            setMoveInDate={setMoveInDate}
                                            setMoveOutDate={setMoveOutDate}
                                            setDatesLocked={setDatesLocked}
                                        />
                                    ))}
                                </div>
                            )}

                            {/* RV & Camping — adjust how many spots + hookup/power details (no map needed). */}
                            <div className="border-t pt-4 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <Car className="h-5 w-5 text-cyan-600" />
                                    <h3 className="text-base font-semibold">RV &amp; Camping</h3>
                                    <Badge variant="outline" className="text-xs">{rvAreas.length} area{rvAreas.length !== 1 ? 's' : ''} · {rvAreas.reduce((sum, r) => sum + (r.spotCount || 0), 0)} spot{rvAreas.reduce((sum, r) => sum + (r.spotCount || 0), 0) !== 1 ? 's' : ''}</Badge>
                                </div>
                                <Button onClick={addRvArea} variant="outline" size="sm">
                                    <Plus className="h-4 w-4 mr-1.5" /> Add RV Area
                                </Button>
                            </div>
                            <p className="text-xs text-muted-foreground -mt-2">Adjust the number of RV / camping spots and their hookup, power, water details.</p>

                            {rvAreas.length === 0 ? (
                                <Card>
                                    <CardContent className="py-10 text-center">
                                        <Car className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                                        <p className="text-sm text-muted-foreground">No RV/camping areas yet. Click "Add RV Area" to set how many spots you have.</p>
                                    </CardContent>
                                </Card>
                            ) : (
                                <div className="space-y-4">
                                    {rvAreas.map(rv => (
                                        <RvAreaCard
                                            key={rv.id}
                                            rvArea={rv}
                                            onUpdate={(field, value) => updateRvArea(rv.id, field, value)}
                                            onRemove={() => removeRvArea(rv.id)}
                                            otherRvAreas={rvAreas.filter(r => r.id !== rv.id)}
                                            venueName={pd.venueName || ''}
                                            showName={pd.showName || show.project_name || ''}
                                            bookings={bookings}
                                            moveInDate={moveInDate}
                                            moveOutDate={moveOutDate}
                                            datesLocked={datesLocked}
                                            setMoveInDate={setMoveInDate}
                                            setMoveOutDate={setMoveOutDate}
                                            setDatesLocked={setDatesLocked}
                                        />
                                    ))}
                                </div>
                            )}

                            {/* Supplies — track stock on hand; it draws down as exhibitors buy. Prices live in the Fees tab. */}
                            <div className="border-t pt-4 flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                    <ShoppingCart className="h-5 w-5 text-amber-600" />
                                    <h3 className="text-base font-semibold">Supplies</h3>
                                    <Badge variant="outline" className="text-xs">{supplies.length} item{supplies.length !== 1 ? 's' : ''}</Badge>
                                </div>
                                <Button onClick={() => addSupply()} variant="outline" size="sm">
                                    <Plus className="h-4 w-4 mr-1.5" /> Add Supply
                                </Button>
                            </div>
                            <p className="text-xs text-muted-foreground -mt-2">Hay, shavings, mats — set how many you have. Stock counts down as people buy; leave Stock at 0 for unlimited.</p>

                            {/* Quick-add presets (inventory-first — price it later in the Fees tab) */}
                            <div className="flex flex-wrap gap-1.5 -mt-1">
                                {SUPPLY_PRESETS.filter(p => !supplies.some(s => s.name === p.name)).map(preset => (
                                    <Button key={preset.name} variant="outline" size="sm" className="h-7 text-xs" onClick={() => addSupply(preset)}>
                                        <Plus className="h-3 w-3 mr-1" /> {preset.name}
                                    </Button>
                                ))}
                            </div>

                            {supplies.length === 0 ? (
                                <Card>
                                    <CardContent className="py-10 text-center">
                                        <ShoppingCart className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                                        <p className="text-sm text-muted-foreground">No supplies yet — use the quick-add buttons or "Add Supply" to start tracking stock.</p>
                                    </CardContent>
                                </Card>
                            ) : (
                                <div className="space-y-2">
                                    {supplies.map(item => (
                                        <SupplyItemCard
                                            key={item.id}
                                            item={item}
                                            variant="inventory"
                                            sold={soldForSupply(item)}
                                            onUpdate={(field, value) => updateSupply(item.id, field, value)}
                                            onRemove={() => removeSupply(item.id)}
                                        />
                                    ))}
                                </div>
                            )}
                          </fieldset>
                </TabsContent>

                {/* ── Fees Tab — all area fee details consolidated in one place ── */}
                <TabsContent value="fees" className="mt-4">
                          <fieldset disabled={isLocked} className={cn('space-y-5', isLocked && READONLY_FIELDS)}>
                            <div className="flex items-center gap-2">
                                <DollarSign className="h-5 w-5 text-emerald-600" />
                                <h3 className="text-base font-semibold">Fees</h3>
                            </div>
                            <p className="text-xs text-muted-foreground -mt-3">
                                Set fees here — they match the Fee Structure page. Stalls are added in the Inventory tab; RV/camping & supplies are added right here.
                            </p>

                            {/* Billing mode — how stalls are sold online for this show. */}
                            <div className="rounded-lg border bg-muted/20 p-3 space-y-2.5">
                                <div className="flex items-center gap-2">
                                    <DollarSign className="h-4 w-4 text-emerald-600" />
                                    <h4 className="text-sm font-semibold">Billing</h4>
                                    <span className="text-[11px] text-muted-foreground">How exhibitors pay for stalls online</span>
                                </div>
                                <div className="grid gap-2 sm:grid-cols-2">
                                    {[
                                        { id: 'invoice_after', title: 'Invoice after confirmation', desc: 'Admin confirms the booking, then an invoice is generated for the exhibitor to pay.' },
                                        { id: 'at_booking', title: 'Bill at booking', desc: 'Exhibitor pre-pays online at the moment they book, before admin confirms.' },
                                    ].map(opt => {
                                        const active = billingMode === opt.id;
                                        return (
                                            <button
                                                key={opt.id}
                                                type="button"
                                                onClick={() => setBillingMode(opt.id)}
                                                className={cn(
                                                    'text-left rounded-lg border p-3 transition',
                                                    active
                                                        ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                                                        : 'border-border hover:border-emerald-400/60 hover:bg-muted/40'
                                                )}
                                            >
                                                <div className="flex items-center gap-2">
                                                    <span className={cn('h-3.5 w-3.5 rounded-full border-2 shrink-0',
                                                        active ? 'border-emerald-500 bg-emerald-500' : 'border-muted-foreground/40')} />
                                                    <span className="text-sm font-medium">{opt.title}</span>
                                                </div>
                                                <p className="text-[11px] text-muted-foreground mt-1 ml-5">{opt.desc}</p>
                                            </button>
                                        );
                                    })}
                                </div>
                                <p className="text-[11px] text-muted-foreground">
                                    Online card payment (Stripe) is wired up in a later step — this setting decides which flow the public booking page will use.
                                </p>
                            </div>

                            {/* Processing-fee payer — only matters once payouts are connected;
                                before that, every payment stays 100% on the platform account
                                and this setting has nothing to apply to. */}
                            {payoutsEnabled && (
                                <div className="rounded-lg border bg-muted/20 p-3 space-y-2.5">
                                    <div className="flex items-center gap-2">
                                        <DollarSign className="h-4 w-4 text-emerald-600" />
                                        <h4 className="text-sm font-semibold">Card processing fee</h4>
                                        <span className="text-[11px] text-muted-foreground">Who covers Stripe's processing cost — 2.9% + $0.30 per transaction</span>
                                    </div>
                                    <div className="grid gap-2 sm:grid-cols-2">
                                        {[
                                            { id: 'show', title: 'Show absorbs the fee', desc: 'Deducted from your payout — the exhibitor pays exactly the listed total.' },
                                            { id: 'customer', title: 'Customer pays the fee', desc: 'Added on top at checkout, so your payout is not reduced.' },
                                        ].map(opt => {
                                            const active = processingFeeMode === opt.id;
                                            return (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => setProcessingFeeMode(opt.id)}
                                                    className={cn(
                                                        'text-left rounded-lg border p-3 transition',
                                                        active
                                                            ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500'
                                                            : 'border-border hover:border-emerald-400/60 hover:bg-muted/40'
                                                    )}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <span className={cn('h-3.5 w-3.5 rounded-full border-2 shrink-0',
                                                            active ? 'border-emerald-500 bg-emerald-500' : 'border-muted-foreground/40')} />
                                                        <span className="text-sm font-medium">{opt.title}</span>
                                                    </div>
                                                    <p className="text-[11px] text-muted-foreground mt-1 ml-5">{opt.desc}</p>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <p className="text-[11px] text-muted-foreground">
                                        EquiPatterns' 5% platform fee is the same either way — this only changes who covers Stripe's own card fee.
                                    </p>
                                </div>
                            )}
                          </fieldset>
                          {/* Required documents — which papers each horse must have (Robert 2026-11-19).
                              Drives the exhibitor upload page and the Master List's Health Documents column.
                              Left editable on a locked show: the office may change what it asks for at any time. */}
                          <div className="min-w-0">
                              <div className="rounded-lg border bg-muted/20 p-3 space-y-2.5">
                                  <div className="flex items-center gap-2">
                                      <FileText className="h-4 w-4 text-emerald-600" />
                                      <h4 className="text-sm font-semibold">Required documents</h4>
                                      <span className="text-[11px] text-muted-foreground">Papers each horse needs for this show</span>
                                  </div>
                                  <div className="grid gap-2 sm:grid-cols-3">
                                      {HORSE_DOC_KINDS.map((k) => {
                                          const on = !!requiredDocs[k.key];
                                          return (
                                              <label key={k.key} className={cn('flex items-center gap-2 rounded-lg border p-3 cursor-pointer transition',
                                                  on ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500' : 'border-border hover:border-emerald-400/60 hover:bg-muted/40')}>
                                                  <input type="checkbox" className="h-4 w-4 accent-emerald-600" checked={on}
                                                      onChange={(e) => setRequiredDocs((p) => ({ ...p, [k.key]: e.target.checked }))} />
                                                  <span className="text-sm font-medium">{k.label}</span>
                                              </label>
                                          );
                                      })}
                                  </div>
                                  <p className="text-[11px] text-muted-foreground">
                                      {HORSE_DOC_KINDS.some((k) => requiredDocs[k.key])
                                          ? 'Exhibitors are asked for the checked papers only. The Health Documents column in the Master List follows this.'
                                          : 'No papers are required for this show. Exhibitors are not asked to upload anything.'}
                                  </p>
                              </div>
                          </div>
                          {/* Payout account status + "Manage bank account" — deliberately OUTSIDE the
                              fieldset above (and the one reopened below). This isn't show data to
                              lock; it's the organizer's own Stripe account, so it has to stay
                              clickable even once the show is Locked/Published (Robert's "change their
                              bank accounts" ask, 2026-09-20 — the old placement inside the fieldset
                              made this uncontrollable dead text on any published show, which is what
                              he hit). Kept right under Billing, its original spot, instead of at the
                              bottom of the tab. */}
                          <div className="rounded-lg border bg-muted/20 p-3">
                              {payoutsEnabled ? (
                                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1 flex-wrap">
                                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                                      Payouts connected — you keep 95% of each online payment; EquiPatterns retains a 5% platform fee.
                                      <button type="button" onClick={openPayoutDashboard} disabled={payoutDashboardLoading}
                                          className="underline font-medium inline-flex items-center gap-1 disabled:opacity-60">
                                          {payoutDashboardLoading ? 'Opening…' : <>Manage bank account <ExternalLink className="h-3 w-3" /></>}
                                      </button>
                                  </p>
                              ) : (
                                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                                      Online payments need a connected payout account first. EquiPatterns retains a 5% platform fee from each payment — you receive the other 95%, deposited by Stripe.{' '}
                                      <button type="button" onClick={() => setPayoutSetupOpen(true)} className="underline font-medium">Set up payouts</button>
                                  </p>
                              )}
                          </div>
                          <fieldset disabled={isLocked} className={cn('space-y-5', isLocked && READONLY_FIELDS)}>

                            {/* Stall Fees — every charge on a stall booking. Pick which barns a fee
                                covers (one, several, or all); tick more than one and it's the same
                                fee at the same price on each. A barn's own nightly rate is just a
                                Per Night fee scoped to it — add as many fees per barn as needed and
                                they add up (e.g. a facility-wide Circuit Fee plus one barn's rate). */}
                            <div className="space-y-3 rounded-lg border bg-card p-4 mb-6 shadow-sm">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <Building2 className="h-4 w-4 text-primary" />
                                        <h4 className="text-sm font-semibold">Stall Fees</h4>
                                        <Badge variant="outline" className="text-xs">{extraStallFees.length + manualFeesByCategory('stall').length}</Badge>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <BulkAdjustControl label="Stall" onApply={bulkAdjustStallFees} />
                                        <Button onClick={addExtraStallFee} size="sm" className="h-8 text-xs shrink-0" disabled={barns.length === 0}>
                                            <Plus className="h-3.5 w-3.5 mr-1" /> Add Fee
                                        </Button>
                                    </div>
                                </div>
                                <p className="text-xs text-muted-foreground -mt-1">
                                    Circuit fee, flat fee, late-entry rate, a barn&apos;s nightly rate — pick which barns each fee applies to. Charged on <strong>new</strong> bookings; bookings already taken keep their original price.
                                </p>

                                {barns.length === 0 && manualFeesByCategory('stall').length === 0 ? (
                                    <p className="text-xs text-muted-foreground italic">Add a barn first in the Livestock Housing tab, then come back here to set its fee.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {extraStallFees.length === 0 ? (
                                            <p className="text-xs text-muted-foreground italic">None yet — click "Add Fee" for a barn's nightly rate, a circuit fee, or a second fee on one barn.</p>
                                        ) : extraStallFees.map(fee => (
                                            <ExtraStallFeeRow
                                                key={fee.id}
                                                fee={fee}
                                                barns={barns}
                                                onUpdateField={(field, value) => updateExtraStallFee(fee.id, field, value)}
                                                onRemove={() => removeExtraStallFee(fee.id)}
                                            />
                                        ))}
                                        {manualFeesByCategory('stall').map(f => renderManualFee(f, ['flat', 'per_night', 'per_stall', 'per_booking', 'custom']))}
                                    </div>
                                )}
                            </div>

                            {/* RV & Camping Fees — same model as Stall Fees: pick which RV areas
                                each fee applies to (one, several, or all); an area with no fee
                                of its own falls back to "All RV areas" instead of stacking. */}
                            <div className="space-y-3 rounded-lg border bg-card p-4 mb-6 shadow-sm">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <Car className="h-4 w-4 text-cyan-600" />
                                        <h4 className="text-sm font-semibold">RV & Camping Fees</h4>
                                        <Badge variant="outline" className="text-xs">{extraRvFees.length + manualFeesByCategory('rv').length}</Badge>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <BulkAdjustControl label="RV" onApply={bulkAdjustRvFees} />
                                        <Button onClick={addExtraRvFee} size="sm" className="h-8 text-xs shrink-0" disabled={rvAreas.length === 0}>
                                            <Plus className="h-3.5 w-3.5 mr-1" /> Add Fee
                                        </Button>
                                    </div>
                                </div>
                                <p className="text-xs text-muted-foreground -mt-1">
                                    Flat fee (entire stay) or per-night rate — pick which RV areas each fee applies to. Charged on <strong>new</strong> bookings; bookings already taken keep their original price.
                                </p>
                                {rvAreas.length === 0 && manualFeesByCategory('rv').length === 0 ? (
                                    <p className="text-xs text-muted-foreground italic">Add an RV area first in the Inventory tab, then come back here to set its fee.</p>
                                ) : (
                                    <div className="space-y-2">
                                        {extraRvFees.length === 0 ? (
                                            <p className="text-xs text-muted-foreground italic">None yet — click "Add Fee" for an area's rate, or a fee covering several areas.</p>
                                        ) : extraRvFees.map(fee => (
                                            <ExtraRvFeeRow
                                                key={fee.id}
                                                fee={fee}
                                                rvAreas={rvAreas}
                                                onUpdateField={(field, value) => updateExtraRvFee(fee.id, field, value)}
                                                onRemove={() => removeExtraRvFee(fee.id)}
                                            />
                                        ))}
                                        {manualFeesByCategory('rv').map(f => renderManualFee(f, ['flat', 'per_night', 'custom']))}
                                    </div>
                                )}
                                {rvAreas.length > 0 && (
                                    <div className="space-y-4 pt-2">
                                        {rvAreas.map(rv => (
                                            <RvAreaCard
                                                key={rv.id}
                                                rvArea={rv}
                                                variant="fees"
                                                extraRvFees={extraRvFees}
                                                onAddFee={addExtraRvFee}
                                                onUpdate={(field, value) => updateRvArea(rv.id, field, value)}
                                                onRemove={() => removeRvArea(rv.id)}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Supply Fees */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <ShoppingCart className="h-4 w-4 text-amber-600" />
                                        <h4 className="text-sm font-semibold">Supply Fees</h4>
                                        <Badge variant="outline" className="text-xs">{supplies.length + manualFeesByCategory('supply').length}</Badge>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <BulkAdjustControl label="Supply" onApply={bulkAdjustSupplyFees} />
                                        <Button onClick={() => addSupply()} variant="outline" size="sm" className="h-7 text-xs">
                                            <Plus className="h-3.5 w-3.5 mr-1" /> Add Supply Fee
                                        </Button>
                                    </div>
                                </div>
                                {/* Quick-add presets */}
                                <div className="flex flex-wrap gap-1.5">
                                    {SUPPLY_PRESETS.filter(p => !supplies.some(s => s.name === p.name)).map(preset => (
                                        <Button key={preset.name} variant="outline" size="sm" className="h-7 text-xs" onClick={() => addSupply(preset)}>
                                            <Plus className="h-3 w-3 mr-1" /> {preset.name}
                                        </Button>
                                    ))}
                                </div>
                                {supplies.length === 0 && manualFeesByCategory('supply').length === 0 ? (
                                    <p className="text-xs text-muted-foreground italic">No supplies yet — use the quick-add buttons or "Add Supply Fee".</p>
                                ) : (
                                    <div className="space-y-2">
                                        {supplies.map(item => (
                                            <SupplyItemCard
                                                key={item.id}
                                                item={item}
                                                onUpdate={(field, value) => updateSupply(item.id, field, value)}
                                                onRemove={() => removeSupply(item.id)}
                                            />
                                        ))}
                                        {manualFeesByCategory('supply').map(f => renderManualFee(f, ['flat', 'per_bale', 'per_bag', 'per_night', 'custom']))}
                                    </div>
                                )}
                            </div>
                          </fieldset>
                </TabsContent>

                {/* ── Bookings Tab ── */}
                <TabsContent value="bookings" className="space-y-4 mt-4">
                    <div className="flex items-center gap-3 flex-wrap">
                        <AddBookingDialog
                            inventory={{ barns, ...rvBookingFormInventory(rvAreas, extraRvFees), supplies, extraStallFees }}
                            suppliesSold={suppliesSold}
                            defaultNights={showNights}
                            onAdd={addBooking}
                        />
                        <div className="relative flex-1 max-w-sm">
                            <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
                            <Input
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search exhibitor, horse, trainer, or ref #..."
                                className="h-8 pl-8 text-sm"
                            />
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {filteredBookings.length} of {bookings.length} bookings
                        </p>
                        <Badge
                            variant="outline"
                            className="text-[10px] gap-1 border-emerald-400/60 text-emerald-700 dark:text-emerald-300"
                            title="Set this in the Fees tab → Billing"
                        >
                            <DollarSign className="h-3 w-3" />
                            {billingMode === 'at_booking' ? 'Bill at booking' : 'Invoice after confirm'}
                        </Badge>
                    </div>

                    {filteredBookings.length === 0 ? (
                        <Card>
                            <CardContent className="py-12 text-center">
                                <ShoppingCart className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
                                <p className="text-muted-foreground">
                                    {bookings.length === 0
                                        ? 'No bookings yet. Click "Add Booking" to start.'
                                        : 'No bookings match your search.'
                                    }
                                </p>
                            </CardContent>
                        </Card>
                    ) : (
                        <div className="space-y-2">
                            {filteredBookings.map(booking => (
                                <div key={booking.id} className="flex items-start gap-2">
                                    <div className="flex-1">
                                        <BookingRow
                                            booking={booking}
                                            barns={barns}
                                            rvAreas={rvAreas}
                                            supplies={supplies}
                                            suppliesSold={suppliesSold}
                                            extraStallFees={extraStallFees}
                                            extraRvFees={extraRvFees}
                                            onUpdate={(field, value) => updateBooking(booking.id, field, value)}
                                            onRemove={() => removeBooking(booking.id)}
                                            onStatusChange={changeBookingStatus}
                                            onAssignStall={(stallId) => assignSingleStall(booking, stallId)}
                                            onSaveItems={(patch) => saveBookingEdit(booking.id, patch)}
                                        />
                                    </div>
                                    {(() => {
                                        // Recompute live (stalls × nights × current price) so the balance and
                                        // the "Email invoice" button below reflect the real amount owed — not
                                        // the stale stored total, which is $0 for pre-fee bookings.
                                        const bPricedStalls = getAssignedStallsForBooking(booking, barns)
                                            .map(s => ({
                                                ...s,
                                                pricePerNight: barns.find(b => b.id === s.barnId)?.pricePerNight || 0,
                                                barnName: barns.find(b => b.id === s.barnId)?.name,
                                            }));
                                        const bTotal = computeBookingTotal(booking, bPricedStalls, extraStallFees);
                                        const bPaid = Number(booking.paidAmount ?? (booking.paymentStatus === 'paid' ? bTotal : 0));
                                        const bDue = Math.max(0, bTotal - bPaid);
                                        return (
                                    <div className="flex flex-col gap-1">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-7 px-2 text-xs"
                                        title="Download invoice PDF"
                                        onClick={() => downloadBookingInvoice(booking)}
                                    >
                                        <FileText className="h-3 w-3 mr-1" /> Invoice
                                    </Button>
                                    {bDue > 0 && booking.email && (
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-7 px-2 text-xs border-emerald-400/60 text-emerald-700 dark:text-emerald-300"
                                            disabled={invoicingId === booking.id}
                                            title={`Email a Stripe invoice for ${fmtMoney(bDue)} to ${booking.email}`}
                                            onClick={() => emailBookingInvoice(booking)}
                                        >
                                            {invoicingId === booking.id
                                                ? <><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Sending…</>
                                                : <><Mail className="h-3 w-3 mr-1" /> Email Invoice</>}
                                        </Button>
                                    )}
                                    </div>
                                        );
                                    })()}
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Status summary */}
                    {bookings.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                            {BOOKING_STATUSES.map(status => {
                                const count = bookings.filter(b => b.status === status).length;
                                if (count === 0) return null;
                                return (
                                    <Badge key={status} className={cn('text-xs', STATUS_COLORS[status])}>
                                        {status.replace('_', ' ')}: {count}
                                    </Badge>
                                );
                            })}
                        </div>
                    )}
                </TabsContent>

                {/* ── Hay & Shavings Orders Tab (pre-show delivery + live at-show reorders) ── */}
                <TabsContent value="supplyorders" className="space-y-4 mt-4">

                    {/* List | Map View — the map is for walking the barn and delivering stall by stall. */}
                    <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="inline-flex rounded-md border p-0.5 bg-muted/40">
                            <Button
                                size="sm"
                                variant={supplyView === 'list' ? 'default' : 'ghost'}
                                className="h-8 text-xs"
                                onClick={() => setSupplyView('list')}
                            >
                                <ListIcon className="h-3.5 w-3.5 mr-1.5" /> List
                            </Button>
                            <Button
                                size="sm"
                                variant={supplyView === 'map' ? 'default' : 'ghost'}
                                className="h-8 text-xs"
                                onClick={() => setSupplyView('map')}
                            >
                                <MapIcon className="h-3.5 w-3.5 mr-1.5" /> Map View
                            </Button>
                            <Button
                                size="sm"
                                variant={supplyView === 'analytics' ? 'default' : 'ghost'}
                                className="h-8 text-xs"
                                onClick={() => setSupplyView('analytics')}
                            >
                                <BarChart3 className="h-3.5 w-3.5 mr-1.5" /> Analytics
                            </Button>
                        </div>
                        <div className="flex items-center gap-2">
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button size="sm" variant="outline" className="h-8 text-xs">
                                        <Truck className="h-3.5 w-3.5 mr-1.5" /> Load Sheet{loadSheetIds.size > 0 ? ` (${loadSheetIds.size})` : ''} <ChevronDown className="h-3.5 w-3.5 ml-1" />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem onClick={() => applyLoadSheetPreset('today')}>Today's Load Sheet</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => applyLoadSheetPreset('selected')}>Selected Orders ({loadSheetIds.size})</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => applyLoadSheetPreset('byBarn')}>By Barn / Location</DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => applyLoadSheetPreset('allUndelivered')}>All Undelivered Orders</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                            {/* Robert 11-01: jump from the Load Sheet straight to the map and deliver stall by stall. */}
                            {supplyView !== 'map' && (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-8 text-xs"
                                    onClick={() => setSupplyView('map')}
                                >
                                    <MapIcon className="h-3.5 w-3.5 mr-1.5" /> Deliver on Map
                                </Button>
                            )}
                            <Button
                                size="sm"
                                className="h-8 text-xs"
                                disabled={loadSheetOrders.length === 0}
                                onClick={printLoadSheetWithQr}
                            >
                                <Printer className="h-3.5 w-3.5 mr-1.5" /> Print Load Sheet
                            </Button>
                        </div>
                    </div>

                    {supplyView === 'map' ? (
                        <SupplyDeliveryMap
                            bookings={bookings}
                            barns={barns}
                            supplies={supplies}
                            orders={preShowDeliveryOrders}
                            onMarkDelivered={(order, item) => applyItemStage({
                                order, item, targetKey: 'delivered',
                                onFulfill: updateBookingFieldsLocal, showName: show.project_name, toast,
                            })}
                            renderOrder={(bookingId) => {
                                const order = preShowDeliveryOrders.find(o => o.id === bookingId);
                                return order ? (
                                    <SupplyOrderCard order={order} onFulfill={updateBookingFieldsLocal} showName={show.project_name} />
                                ) : null;
                            }}
                        />
                    ) : supplyView === 'analytics' ? (
                        <SupplyAnalyticsPanel
                            supplies={supplies}
                            allOrders={allSupplyOrders}
                            cards={supplyStockCards.cards}
                            allSuppliesCard={supplyStockCards.allSuppliesCard}
                            supplyByBarn={supplyByBarn}
                            showName={show.project_name}
                        />
                    ) : (
                        <div className="grid lg:grid-cols-[1fr_340px] gap-4 items-start">
                            <UnifiedSupplyOrdersPanel
                                orders={allSupplyOrders}
                                onFulfill={updateBookingFieldsLocal}
                                onRefresh={() => refreshLiveOrders({ silent: false })}
                                isRefreshing={isRefreshingOrders}
                                isLive={publishStatus === 'published'}
                                showName={show.project_name}
                                selectedIds={loadSheetIds}
                                onToggleSelect={toggleLoadSheetId}
                                onSelectMany={setLoadSheetIdsMany}
                                unitOf={supplyUnitOf}
                                itemFilter={supplyItemFilter}
                                setItemFilter={setSupplyItemFilter}
                            />
                            <LoadSheetPanel
                                itemFilter={supplyItemFilter}
                                orders={loadSheetOrders}
                                supplies={supplies}
                                sortBy={loadSheetSort}
                                onSortBy={setLoadSheetSort}
                                onMarkOutForDelivery={markLoadSheetOutForDelivery}
                                onPrint={printLoadSheetWithQr}
                                onOpenMap={() => setSupplyView('map')}
                                isBusy={isMarkingOutForDelivery}
                            />
                        </div>
                    )}
                </TabsContent>

                {/* ── Master List Tab (Phase 1: spreadsheet-style roster) ── */}
                <TabsContent value="masterlist" className="space-y-4 mt-4">
                    <MasterListPanel
                        bookings={bookings}
                        barns={barns}
                        rvAreas={rvAreas}
                        extraStallFees={extraStallFees}
                        showName={show.project_name || 'Show'}
                        showId={show.id}
                        deliverySecrets={pd.deliverySecrets || {}}
                        horseDocSecrets={pd.horseDocSecrets || {}}
                        onEnsureHorseDocSecret={async (bookingId) => (await onSaveHorseDocSecrets([bookingId]))?.[bookingId] || ''}
                        onRequestHorseDocs={requestHorseDocs}
                        onUpdateFields={updateBookingFieldsLocal}
                        requiredDocs={requiredDocs}
                        onUpdateField={(bookingId, field, value) => updateBooking(bookingId, field, value)}
                        onRecordPayment={recordPayment}
                        onStatusChange={changeBookingStatus}
                        onRemove={removeBooking}
                        onDownloadInvoice={downloadBookingInvoice}
                        onEmailInvoice={emailBookingInvoice}
                        invoicingId={invoicingId}
                        onLogActivity={logActivity}
                        addBookingSlot={(
                            <AddBookingDialog
                                inventory={{ barns, ...rvBookingFormInventory(rvAreas, extraRvFees), supplies, extraStallFees }}
                                suppliesSold={suppliesSold}
                                defaultNights={showNights}
                                onAdd={addBooking}
                            />
                        )}
                    />
                </TabsContent>

                {/* ── Assign Stalls Tab (Phase 2: drag-drop / click-to-assign board) ── */}
                <TabsContent value="assign" className="space-y-4 mt-4">
                    <AssignBoard
                        bookings={bookings}
                        barns={barns}
                        rvAreas={rvAreas}
                        supplies={supplies}
                        onApplyBarns={async (newBarns) => {
                            const prevBarns = barns;
                            setBarns(newBarns);
                            try {
                                const shown = onUpdateBarns ? await onUpdateBarns(newBarns, prevBarns) : newBarns;
                                if (shown && shown !== newBarns) setBarns(shown);
                                logStallAssignmentChanges(prevBarns, newBarns);
                            } catch (err) {
                                // Save refused or failed (the toast already says why). Show what is
                                // really saved instead of leaving stalls looking assigned.
                                setBarns(err?.latest ? overlayAssignments(prevBarns, err.latest, 'stalls') : prevBarns);
                            }
                        }}
                        onApplyRvAreas={async (newRvAreas) => {
                            const prevRvAreas = rvAreas;
                            setRvAreas(newRvAreas);
                            try {
                                const shown = onUpdateRvAreas ? await onUpdateRvAreas(newRvAreas, prevRvAreas) : newRvAreas;
                                if (shown && shown !== newRvAreas) setRvAreas(shown);
                                logRvAssignmentChanges(prevRvAreas, newRvAreas);
                            } catch (err) {
                                setRvAreas(err?.latest ? overlayAssignments(prevRvAreas, err.latest, 'spots') : prevRvAreas);
                            }
                        }}
                        // Manual grouping: move an exhibitor into (or out of) a trainer block.
                        // '' clears the override and falls back to the trainer they booked with.
                        onSetBookingGroup={async (bookingId, groupName) => {
                            setBookings(prev => prev.map(b => b.id === bookingId ? { ...b, stallGroup: groupName } : b));
                            if (onUpdateBookingFields) await onUpdateBookingFields(bookingId, { stallGroup: groupName });
                        }}
                        chartPublish={chartPublish}
                        publishStatus={publishStatus}
                        onApplyChartPublish={async (next) => {
                            setChartPublish(next);
                            await onSave({ barns, extraStallFees, rvAreas, extraRvFees, supportSpaces, supplies, bookings, publishStatus, manualFees, moveInDate, moveOutDate, datesLocked, billingMode, requiredDocs, processingFeeMode, chartPublish: next });
                            setLastSavedAt(new Date());
                            setIsDirty(false);
                        }}
                        meta={{
                            showName: show.project_name || 'Show',
                            facility: pd?.showDetails?.venue?.facilityName || '',
                            dateRange: [
                                pd?.showDetails?.general?.startDate || pd?.startDate,
                                pd?.showDetails?.general?.endDate || pd?.endDate,
                            ].filter(Boolean).join(' – '),
                        }}
                    />
                </TabsContent>

                {/* ── Pricing Summary Tab ── */}
                <TabsContent value="pricing" className="mt-4 space-y-4">
                    {(barns.length > 0 || rvAreas.length > 0 || supportSpaces.length > 0) && showNights > 0 && (
                        <div className="rounded-xl border p-4 bg-gradient-to-r from-indigo-50 to-blue-50 dark:from-indigo-950/30 dark:to-blue-950/30 border-indigo-200 dark:border-indigo-800">
                            <div className="flex items-center gap-2 mb-3">
                                <Moon className="h-4 w-4 text-indigo-600" />
                                <h3 className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">Stall Fee Calculator</h3>
                                <div className="flex items-center rounded-md border border-indigo-300 dark:border-indigo-700 overflow-hidden text-[11px] ml-2">
                                    <button
                                        type="button"
                                        onClick={() => setWhatIfMode(false)}
                                        className={cn('px-2 py-1', !whatIfMode ? 'bg-indigo-600 text-white' : 'bg-transparent text-indigo-700 dark:text-indigo-300')}
                                    >
                                        Capacity
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setWhatIfMode(true)}
                                        className={cn('px-2 py-1', whatIfMode ? 'bg-indigo-600 text-white' : 'bg-transparent text-indigo-700 dark:text-indigo-300')}
                                        title="Type a hypothetical number sold to estimate revenue &amp; profit — doesn't change your real inventory or bookings."
                                    >
                                        What-If
                                    </button>
                                </div>
                                <Badge variant="outline" className="text-[10px] ml-auto">
                                    {(pd?.showDetails?.general?.startDate || pd.startDate) && new Date(pd?.showDetails?.general?.startDate || pd.startDate).toLocaleDateString()} — {(pd?.showDetails?.general?.endDate || pd.endDate) && new Date(pd?.showDetails?.general?.endDate || pd.endDate).toLocaleDateString()}
                                </Badge>
                            </div>
                            {whatIfMode && (
                                <p className="text-[11px] text-indigo-700 dark:text-indigo-300 -mt-2 mb-2">
                                    Type how many you expect to sell — this is just an estimate and doesn't touch your real inventory, bookings, or the Pricing &amp; Revenue Summary below.
                                </p>
                            )}
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead>
                                        <tr className="text-xs text-muted-foreground uppercase">
                                            <th className="text-left px-2 py-1 font-medium">Barn / Area</th>
                                            <th className="text-right px-2 py-1 font-medium">Price</th>
                                            <th className="text-right px-2 py-1 font-medium">Cost</th>
                                            <th className="text-center px-2 py-1 font-medium">Nights</th>
                                            <th className="text-right px-2 py-1 font-medium">Per Stall Total</th>
                                            <th className="text-center px-2 py-1 font-medium">{whatIfMode ? 'Est. Sold' : 'Units'}</th>
                                            <th className="text-right px-2 py-1 font-medium">{whatIfMode ? 'Est. Revenue' : 'Max Revenue'}</th>
                                            <th className="text-right px-2 py-1 font-medium">{whatIfMode ? 'Est. Profit' : 'Max Profit'}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {calcRows.map(row => {
                                            return (
                                                <tr key={row.key} className="border-t border-indigo-100 dark:border-indigo-800/50">
                                                    <td className="px-2 py-1.5 font-medium">
                                                        {row.name} {row.tag && <span className="text-xs text-cyan-600">{row.tag}</span>}
                                                    </td>
                                                    <td className="px-2 py-1.5 text-right">{row.priceLabel}</td>
                                                    <td className="px-2 py-1.5 text-right text-muted-foreground">{row.costLabel}</td>
                                                    <td className="px-2 py-1.5 text-center">{row.nightsLabel}</td>
                                                    <td className="px-2 py-1.5 text-right font-semibold">{fmt$(row.perUnit)}</td>
                                                    <td className="px-2 py-1.5 text-center">
                                                        {whatIfMode ? (
                                                            <Input
                                                                type="number"
                                                                min={0}
                                                                value={whatIfCounts[row.key] ?? row.capacity}
                                                                onChange={(e) => setWhatIfQty(row.key, e.target.value)}
                                                                className="h-7 text-xs w-20 mx-auto text-center"
                                                            />
                                                        ) : row.capacity}
                                                    </td>
                                                    <td className="px-2 py-1.5 text-right font-bold text-indigo-700 dark:text-indigo-300">{fmt$(row.revenue)}</td>
                                                    <td className="px-2 py-1.5 text-right font-bold text-emerald-700 dark:text-emerald-400">{fmt$(row.profit)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot>
                                        <tr className="border-t-2 border-indigo-200 dark:border-indigo-700 font-bold">
                                            <td className="px-2 py-1.5" colSpan={5}>Total</td>
                                            <td className="px-2 py-1.5 text-center">{calcTotals.qty}</td>
                                            <td className="px-2 py-1.5 text-right text-indigo-700 dark:text-indigo-300">{fmt$(calcTotals.revenue)}</td>
                                            <td className="px-2 py-1.5 text-right text-emerald-700 dark:text-emerald-400">{fmt$(calcTotals.profit)}</td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                            {payoutsEnabled && (
                                <p className="mt-2 text-[11px] text-muted-foreground">
                                    Estimates are after fees ({processingFeeMode === 'customer' ? '5%' : 'about 8%'}).
                                </p>
                            )}

                            {/* A barn's own Flat/Per-Night fee is already folded into its row
                                above — this lists what's still charged on top, at booking time
                                (per-stall, per-horse, custom, plus any Flat fee that didn't land
                                on an existing barn). */}
                            {extraStallFees.some(isExtraFee) && (
                                <div className="mt-3 border-t border-indigo-200 dark:border-indigo-800 pt-2 space-y-1">
                                    <p className="text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                                        Extra stall fees <span className="font-normal text-muted-foreground">— charged per booking, not part of the capacity total above</span>
                                    </p>
                                    {extraStallFees.filter(isExtraFee).map(fee => (
                                        <div key={fee.id} className="flex flex-wrap items-center gap-x-2 text-xs">
                                            <span className="font-medium">{fee.name || 'Stall Fee'}</span>
                                            <Badge variant="outline" className="text-[10px] font-normal">{scopeLabelForFee(fee, barns)}</Badge>
                                            <span className="text-muted-foreground">
                                                ${(fee.amount || 0).toLocaleString()} · {(FEE_UNIT_TYPE_OPTIONS.find(o => o.value === (fee.unitType || 'per_stall'))?.label || '')}
                                                {fee.dueDate ? ` · due ${fee.dueDate}` : ''}
                                                {fee.lateFee ? ` · late +$${fee.lateFee}` : ''}
                                            </span>
                                            {!!fee.cost && (
                                                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                                    · profit ${((fee.amount || 0) - (fee.cost || 0)).toLocaleString()}/unit
                                                </span>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    <Card>
                        <CardHeader className="pb-3">
                            <CardTitle className="text-base flex items-center gap-2">
                                <DollarSign className="h-4 w-4 text-primary" /> Pricing & Revenue Summary
                            </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-6">
                            {barns.length === 0 && rvAreas.length === 0 && supportSpaces.length === 0 && supplies.length === 0 ? (
                                <p className="text-sm text-muted-foreground text-center py-6">Add livestock housing, RV / camping, or supplies to see pricing summary.</p>
                            ) : (
                                <>
                                    {/* Spaces table */}
                                    {(barns.length > 0 || rvAreas.length > 0 || supportSpaces.length > 0) && (
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="border-b bg-muted/30">
                                                        <th className="text-left px-3 py-2 font-medium">Area</th>
                                                        <th className="text-center px-3 py-2 font-medium">Type</th>
                                                        <th className="text-center px-3 py-2 font-medium">Count</th>
                                                        <th className="text-right px-3 py-2 font-medium">Price</th>
                                                        <th className="text-right px-3 py-2 font-medium">Cost</th>
                                                        <th className="text-center px-3 py-2 font-medium">Booked</th>
                                                        <th className="text-right px-3 py-2 font-medium">
                                                            Max Revenue ({showNights || 3} nights)
                                                            {payoutsEnabled && <span className="block text-[10px] font-normal text-muted-foreground">after {processingFeeMode === 'customer' ? '5%' : '~8%'} fees</span>}
                                                        </th>
                                                        <th className="text-right px-3 py-2 font-medium">Max Profit</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {barns.flatMap(barn => {
                                                        const typeInfo = STALL_TYPES.find(t => t.id === barn.stallType) || STALL_TYPES[0];
                                                        const bookedCount = bookedStallsForBarn(barn);
                                                        const capacity = barn.stallCount || 0;
                                                        const variants = [];
                                                        if (barnHasNightly(barn)) {
                                                            variants.push({
                                                                key: `${barn.id}::night`,
                                                                priceLabel: `$${moneyNum((barn.pricePerNight || 0))}/night`,
                                                                costLabel: `$${moneyNum(nightlyCostForBarn(barn.id, extraStallFees))}/night`,
                                                                perUnit: nightlyRateForBarn(barn.id, extraStallFees) * (showNights || 3),
                                                                costPerUnit: nightlyCostForBarn(barn.id, extraStallFees) * (showNights || 3),
                                                            });
                                                        }
                                                        if (barnIsFlat(barn)) {
                                                            variants.push({
                                                                key: `${barn.id}::flat`,
                                                                priceLabel: `$${moneyNum(barnFlatTotal(barn))} flat`,
                                                                costLabel: `$${moneyNum(flatCostForBarn(barn.id, extraStallFees))} flat`,
                                                                perUnit: barnFlatTotal(barn),
                                                                costPerUnit: flatCostForBarn(barn.id, extraStallFees),
                                                            });
                                                        }
                                                        if (variants.length === 0) {
                                                            variants.push({ key: `${barn.id}::none`, priceLabel: '$0', costLabel: '$0', perUnit: 0, costPerUnit: 0 });
                                                        }
                                                        return variants.map(v => {
                                                            const maxRev = estimateFees(capacity * v.perUnit).net;
                                                            const maxProfit = maxRev - capacity * v.costPerUnit;
                                                            return (
                                                                <tr key={v.key} className="border-b last:border-0">
                                                                    <td className="px-3 py-2 font-medium">{barn.name}</td>
                                                                    <td className="px-3 py-2 text-center text-muted-foreground">{typeInfo.name}</td>
                                                                    <td className="px-3 py-2 text-center">{capacity}</td>
                                                                    <td className="px-3 py-2 text-right">{v.priceLabel}</td>
                                                                    <td className="px-3 py-2 text-right text-muted-foreground">{v.costLabel}</td>
                                                                    <td className="px-3 py-2 text-center">
                                                                        <Badge variant={bookedCount > 0 ? 'default' : 'outline'} className="text-xs">
                                                                            {bookedCount}
                                                                        </Badge>
                                                                    </td>
                                                                    <td className="px-3 py-2 text-right font-semibold">{fmt$(maxRev)}</td>
                                                                    <td className="px-3 py-2 text-right font-semibold text-emerald-600">{fmt$(maxProfit)}</td>
                                                                </tr>
                                                            );
                                                        });
                                                    })}
                                                    {rvUnits.flatMap(rv => {
                                                        const hookupInfo = RV_HOOKUP_TYPES.find(t => t.id === rv.hookupType) || RV_HOOKUP_TYPES[0];
                                                        const rvBooked = bookedSpotsForRvArea(rv);
                                                        const capacity = rv.spotCount || 0;
                                                        const variants = [];
                                                        if (nightlyRateForRvArea(rv.id, rvPriceFees) > 0) {
                                                            variants.push({
                                                                key: `${rv.id}::night`,
                                                                priceLabel: `$${moneyNum(nightlyRateForRvArea(rv.id, rvPriceFees))}/night`,
                                                                costLabel: `$${moneyNum(nightlyCostForRvArea(rv.id, rvPriceFees))}/night`,
                                                                perUnit: nightlyRateForRvArea(rv.id, rvPriceFees) * (showNights || 3),
                                                                costPerUnit: nightlyCostForRvArea(rv.id, rvPriceFees) * (showNights || 3),
                                                            });
                                                        }
                                                        if (rvIsFlat(rv)) {
                                                            variants.push({
                                                                key: `${rv.id}::flat`,
                                                                priceLabel: `$${moneyNum(rvFlatTotal(rv))} flat`,
                                                                costLabel: `$${moneyNum(flatCostForRvArea(rv.id, rvPriceFees))} flat`,
                                                                perUnit: rvFlatTotal(rv),
                                                                costPerUnit: flatCostForRvArea(rv.id, rvPriceFees),
                                                            });
                                                        }
                                                        if (variants.length === 0) {
                                                            variants.push({ key: `${rv.id}::none`, priceLabel: '$0', costLabel: '$0', perUnit: 0, costPerUnit: 0 });
                                                        }
                                                        return variants.map(v => {
                                                            const maxRev = estimateFees(capacity * v.perUnit).net;
                                                            const maxProfit = maxRev - capacity * v.costPerUnit;
                                                            return (
                                                                <tr key={v.key} className="border-b last:border-0">
                                                                    <td className="px-3 py-2 font-medium">{rv.name}</td>
                                                                    <td className="px-3 py-2 text-center text-cyan-600">{hookupInfo.name}</td>
                                                                    <td className="px-3 py-2 text-center">{capacity}</td>
                                                                    <td className="px-3 py-2 text-right">{v.priceLabel}</td>
                                                                    <td className="px-3 py-2 text-right text-muted-foreground">{v.costLabel}</td>
                                                                    <td className="px-3 py-2 text-center">
                                                                        <Badge variant={rvBooked > 0 ? 'default' : 'outline'} className="text-xs">{rvBooked}</Badge>
                                                                    </td>
                                                                    <td className="px-3 py-2 text-right font-semibold">{fmt$(maxRev)}</td>
                                                                    <td className="px-3 py-2 text-right font-semibold text-emerald-600">{fmt$(maxProfit)}</td>
                                                                </tr>
                                                            );
                                                        });
                                                    })}
                                                </tbody>
                                                <tfoot>
                                                    <tr className="bg-muted/30 font-semibold">
                                                        <td className="px-3 py-2">Total</td>
                                                        <td className="px-3 py-2" />
                                                        <td className="px-3 py-2 text-center">{totalUnits}</td>
                                                        <td className="px-3 py-2" />
                                                        <td className="px-3 py-2" />
                                                        <td className="px-3 py-2 text-center">
                                                            {barns.reduce((s, b) => s + bookedStallsForBarn(b), 0)
                                                                + rvUnits.reduce((s, r) => s + bookedSpotsForRvArea(r), 0)}
                                                        </td>
                                                        <td className="px-3 py-2 text-right">
                                                            {fmt$(summaryMaxRevenue)}
                                                        </td>
                                                        <td className="px-3 py-2 text-right text-emerald-600">
                                                            {fmt$(summaryMaxProfit)}
                                                        </td>
                                                    </tr>
                                                </tfoot>
                                            </table>
                                        </div>
                                    )}

                                    {/* A barn's own Flat/Per-Night fee is already folded into its row in the
                                        table above; this lists what's still charged on top, at booking time
                                        (per-stall, per-horse, custom, plus any Flat fee that didn't land on
                                        an existing barn). */}
                                    {extraStallFees.some(isExtraFee) && (
                                        <div>
                                            <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                                                <DollarSign className="h-4 w-4 text-emerald-600" /> Extra Stall Fees
                                                <span className="text-xs font-normal text-muted-foreground">charged per booking — not part of the capacity totals above</span>
                                            </h4>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-sm">
                                                    <thead>
                                                        <tr className="border-b bg-muted/30">
                                                            <th className="text-left px-3 py-2 font-medium">Fee</th>
                                                            <th className="text-left px-3 py-2 font-medium">Applies to</th>
                                                            <th className="text-right px-3 py-2 font-medium">Amount</th>
                                                            <th className="text-right px-3 py-2 font-medium">Cost</th>
                                                            <th className="text-right px-3 py-2 font-medium">Profit</th>
                                                            <th className="text-center px-3 py-2 font-medium">Unit</th>
                                                            <th className="text-center px-3 py-2 font-medium">Due</th>
                                                            <th className="text-right px-3 py-2 font-medium">Late Fee / Price after due date</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {extraStallFees.filter(isExtraFee).map(fee => (
                                                            <tr key={fee.id} className="border-b last:border-0">
                                                                <td className="px-3 py-2 font-medium">{fee.name || 'Stall Fee'}</td>
                                                                <td className="px-3 py-2">{scopeLabelForFee(fee, barns)}</td>
                                                                <td className="px-3 py-2 text-right">${(fee.amount || 0).toFixed(2)}</td>
                                                                <td className="px-3 py-2 text-right text-muted-foreground">${(fee.cost || 0).toFixed(2)}</td>
                                                                <td className="px-3 py-2 text-right font-semibold text-emerald-600">${((fee.amount || 0) - (fee.cost || 0)).toFixed(2)}</td>
                                                                <td className="px-3 py-2 text-center text-muted-foreground">
                                                                    {FEE_UNIT_TYPE_OPTIONS.find(o => o.value === (fee.unitType || 'per_stall'))?.label || '—'}
                                                                </td>
                                                                <td className="px-3 py-2 text-center text-muted-foreground">{fee.dueDate || '—'}</td>
                                                                <td className="px-3 py-2 text-right">{fee.lateFee ? `$${fee.lateFee}` : '—'}</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    )}

                                    {/* Supplies pricing */}
                                    {supplies.length > 0 && (
                                        <div>
                                            <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                                                <ShoppingCart className="h-4 w-4 text-amber-600" /> Supplies Pricing
                                            </h4>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-sm">
                                                    <thead>
                                                        <tr className="border-b bg-muted/30">
                                                            <th className="text-left px-3 py-2 font-medium">Item</th>
                                                            <th className="text-right px-3 py-2 font-medium">Price</th>
                                                            <th className="text-right px-3 py-2 font-medium">Cost</th>
                                                            <th className="text-center px-3 py-2 font-medium">Unit</th>
                                                            <th className="text-center px-3 py-2 font-medium">Stock</th>
                                                            <th className="text-center px-3 py-2 font-medium">Sold</th>
                                                            <th className="text-center px-3 py-2 font-medium">Remaining</th>
                                                            <th className="text-right px-3 py-2 font-medium">Stock Value</th>
                                                            <th className="text-right px-3 py-2 font-medium">Stock Profit</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {supplies.map(item => {
                                                            const stock = item.stockQty || 0;
                                                            const sold = soldForSupply(item);
                                                            const remaining = stock - sold;
                                                            return (
                                                                <tr key={item.id} className="border-b last:border-0">
                                                                    <td className="px-3 py-2 font-medium">{item.name}</td>
                                                                    <td className="px-3 py-2 text-right">${(item.price || 0).toFixed(2)}</td>
                                                                    <td className="px-3 py-2 text-right text-muted-foreground">${(item.cost || 0).toFixed(2)}</td>
                                                                    <td className="px-3 py-2 text-center text-muted-foreground">{item.unit || '-'}</td>
                                                                    <td className="px-3 py-2 text-center">{stock === 0 ? <span className="text-muted-foreground">∞</span> : stock}</td>
                                                                    <td className="px-3 py-2 text-center">{sold}</td>
                                                                    <td className="px-3 py-2 text-center">
                                                                        {stock === 0 ? (
                                                                            <span className="text-muted-foreground">No limit</span>
                                                                        ) : (
                                                                            <span className={cn('font-semibold', remaining <= 0 ? 'text-red-600' : remaining <= Math.max(1, Math.ceil(stock * 0.1)) ? 'text-amber-600' : 'text-emerald-600')}>
                                                                                {remaining}
                                                                            </span>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-right font-semibold">${((item.price || 0) * stock).toLocaleString()}</td>
                                                                    <td className="px-3 py-2 text-right font-semibold text-emerald-600">${(((item.price || 0) - (item.cost || 0)) * stock).toLocaleString()}</td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                    <tfoot>
                                                        <tr className="bg-muted/30 font-semibold">
                                                            <td className="px-3 py-2" colSpan={7}>Total Stock Value</td>
                                                            <td className="px-3 py-2 text-right">
                                                                ${supplies.reduce((sum, s) => sum + ((s.price || 0) * (s.stockQty || 0)), 0).toLocaleString()}
                                                            </td>
                                                            <td className="px-3 py-2 text-right text-emerald-600">
                                                                ${supplies.reduce((sum, s) => sum + (((s.price || 0) - (s.cost || 0)) * (s.stockQty || 0)), 0).toLocaleString()}
                                                            </td>
                                                        </tr>
                                                    </tfoot>
                                                </table>
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}

                            {/* What confirmed bookings really bring in, fee by fee. Unlike the
                                Max columns above (what you COULD sell), this is real money:
                                each booking's card/platform fee is worked out on its own. */}
                            {(
                                <div className="mt-4 rounded-lg border p-3">
                                    <p className="text-sm font-semibold mb-2">
                                        Collected so far <span className="font-normal text-muted-foreground text-xs">— real bookings, exact fees per booking{analytics.revenue.total > 0 ? '' : ' (no bookings yet)'}</span>
                                    </p>
                                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                                        {[
                                            { label: 'Booked', value: fmt$(analytics.revenue.total), cls: '' },
                                            { label: payoutsEnabled ? (processingFeeMode === 'customer' ? 'Platform fee (5%)' : 'Platform + card fees') : 'Fees', value: analytics.fees.total > 0 ? `−${fmt$(analytics.fees.total)}` : '—', cls: 'text-muted-foreground' },
                                            { label: 'You keep', value: fmt$(analytics.net.total), cls: 'text-indigo-700 dark:text-indigo-300' },
                                            { label: 'Cost', value: `−${fmt$(analytics.cost.total)}`, cls: 'text-muted-foreground' },
                                            { label: 'Profit', value: fmt$(analytics.profit.total), cls: analytics.profit.total < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400' },
                                        ].map(t => (
                                            <div key={t.label} className="rounded-md bg-muted/30 px-2 py-1.5">
                                                <div className="text-[10px] uppercase text-muted-foreground">{t.label}</div>
                                                <div className={cn('text-sm font-bold', t.cls)}>{t.value}</div>
                                            </div>
                                        ))}
                                    </div>
                                    {!payoutsEnabled && (
                                        <p className="text-[11px] text-muted-foreground mt-1.5">Fees show once payouts are connected.</p>
                                    )}

                                    {/* Exact money, one row per confirmed booking — adds up to the
                                        boxes above. CSV is for the show's accountant. */}
                                    {analytics.bookingRows.length > 0 && (
                                        <details className="mt-3">
                                            <summary className="text-xs font-medium cursor-pointer text-indigo-700 dark:text-indigo-300">
                                                Per-booking breakdown ({analytics.bookingRows.length})
                                            </summary>
                                            <div className="flex justify-end my-2">
                                                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={downloadBookingMoneyCsv}>
                                                    <Download className="h-3 w-3 mr-1" /> Download CSV
                                                </Button>
                                            </div>
                                            <div className="overflow-x-auto">
                                                <table className="w-full text-xs">
                                                    <thead>
                                                        <tr className="text-muted-foreground uppercase">
                                                            <th className="text-left px-2 py-1 font-medium">Exhibitor</th>
                                                            <th className="text-left px-2 py-1 font-medium">Status</th>
                                                            <th className="text-left px-2 py-1 font-medium">Payment</th>
                                                            <th className="text-right px-2 py-1 font-medium">Booking total</th>
                                                            <th className="text-right px-2 py-1 font-medium">Platform 5%</th>
                                                            <th className="text-right px-2 py-1 font-medium">Card fee</th>
                                                            <th className="text-right px-2 py-1 font-medium">Show keeps</th>
                                                            <th className="text-right px-2 py-1 font-medium">Cost</th>
                                                            <th className="text-right px-2 py-1 font-medium">Profit</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {analytics.bookingRows.map(r => (
                                                            <tr key={r.id} className="border-t">
                                                                <td className="px-2 py-1 font-medium">{r.name}</td>
                                                                <td className="px-2 py-1 capitalize">{String(r.status).replace('_', ' ')}</td>
                                                                <td className="px-2 py-1 capitalize">{r.payment === 'check' ? 'Check' : r.payment}</td>
                                                                <td className="px-2 py-1 text-right">{fmt$(r.gross)}</td>
                                                                <td className="px-2 py-1 text-right text-muted-foreground">{r.platformFee > 0 ? `−${fmt$(r.platformFee)}` : '—'}</td>
                                                                <td className="px-2 py-1 text-right text-muted-foreground">{r.cardFee > 0 ? `−${fmt$(r.cardFee)}` : '—'}</td>
                                                                <td className="px-2 py-1 text-right">{fmt$(r.net)}</td>
                                                                <td className="px-2 py-1 text-right text-muted-foreground">{r.cost > 0 ? `−${fmt$(r.cost)}` : '—'}</td>
                                                                <td className={cn('px-2 py-1 text-right font-semibold', r.profit < 0 ? 'text-red-600' : 'text-emerald-700 dark:text-emerald-400')}>{fmt$(r.profit)}</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                    <tfoot>
                                                        <tr className="border-t-2 font-bold">
                                                            <td className="px-2 py-1" colSpan={3}>Total</td>
                                                            <td className="px-2 py-1 text-right">{fmt$(analytics.revenue.total)}</td>
                                                            <td className="px-2 py-1 text-right text-muted-foreground">{analytics.bookingRows.some(r => r.platformFee > 0) ? `−${fmt$(analytics.bookingRows.reduce((s, r) => s + r.platformFee, 0))}` : '—'}</td>
                                                            <td className="px-2 py-1 text-right text-muted-foreground">{analytics.bookingRows.some(r => r.cardFee > 0) ? `−${fmt$(analytics.bookingRows.reduce((s, r) => s + r.cardFee, 0))}` : '—'}</td>
                                                            <td className="px-2 py-1 text-right">{fmt$(analytics.net.total)}</td>
                                                            <td className="px-2 py-1 text-right text-muted-foreground">{analytics.cost.total > 0 ? `−${fmt$(analytics.cost.total)}` : '—'}</td>
                                                            <td className="px-2 py-1 text-right text-emerald-700 dark:text-emerald-400">{fmt$(analytics.profit.total)}</td>
                                                        </tr>
                                                    </tfoot>
                                                </table>
                                            </div>
                                            <p className="text-[11px] text-muted-foreground mt-1.5">Confirmed bookings only. Checks carry no card fee; the show still owes the 5%.</p>
                                        </details>
                                    )}
                                </div>
                            )}

                            {projectedRevenue > 0 && (
                                <div className="mt-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200">
                                    <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
                                        Projected Revenue from Current Bookings: <span className="text-lg font-bold">${projectedRevenue.toLocaleString()}</span>
                                    </p>
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* ── Charts Tab — pulled out of Analytics so it's reachable right after
                     Assign Stalls (Robert: "once stalls are assigned, you could just go
                     straight to the charts") ── */}
                <TabsContent value="charts" className="mt-4 space-y-4">
                    {analytics.noShow.total > 0 ? (
                        <Suspense fallback={<div className="py-8 text-center text-sm text-muted-foreground">Loading charts…</div>}>
                            {/* stallBookings, not bookings: at-show hay reorders are not stall
                                bookings and must not inflate the status / timeline charts. */}
                            <AnalyticsCharts analytics={analytics} bookings={stallBookings} />
                        </Suspense>
                    ) : (
                        <div className="text-center py-12 text-sm text-muted-foreground border border-dashed rounded-lg">
                            📭 No bookings yet — charts fill in as exhibitors reserve.
                        </div>
                    )}
                </TabsContent>

                {/* ── Grounds Maintenance — requests list (own table; see MaintenancePanel) ── */}
                <TabsContent value="maintenance" className="mt-4 space-y-4">
                    <Suspense fallback={<div className="py-8 text-center text-sm text-muted-foreground">Loading requests…</div>}>
                        <MaintenancePanel showId={show.id} />
                    </Suspense>
                </TabsContent>

                {/* ── Calendar Tab — day-by-day stalls / RV / horses / pre-delivered supplies ── */}
                <TabsContent value="calendar" className="mt-4 space-y-4">
                    <Suspense fallback={<div className="py-8 text-center text-sm text-muted-foreground">Loading calendar…</div>}>
                        <HousingCalendarPanel
                            bookings={bookings}
                            supplies={supplies}
                            startDate={moveInDate}
                            endDate={moveOutDate}
                            barns={barns}
                            rvAreas={rvAreas}
                            extraStallFees={extraStallFees}
                            showId={show.id}
                            dayNotes={pd.housingDayNotes}
                            onUpdateDayNote={onUpdateDayNote}
                            showName={pd?.name || pd?.showName}
                        />
                    </Suspense>
                </TabsContent>

                {/* ── Analytics Tab ── */}
                <TabsContent value="analytics" className="mt-4 space-y-4">
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2">📊 Analytics</CardTitle>
                            <CardDescription>
                                Per-show metrics. Auto-computed from your bookings, stalls, and RV data — updates live as bookings come in.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                                {/* 1. Occupancy */}
                                <div className="rounded-xl border-2 p-5 bg-amber-50 dark:bg-amber-950/20 border-amber-200">
                                    <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 uppercase tracking-wide mb-1">Occupancy</p>
                                    <p className="text-4xl font-bold text-amber-900 dark:text-amber-200">{analytics.occupancy.rate}%</p>
                                    <p className="text-xs text-amber-700/80 dark:text-amber-400/80 mt-2">
                                        {analytics.occupancy.occupied} of {analytics.occupancy.total} units occupied
                                    </p>
                                </div>

                                {/* 2. Revenue */}
                                <div className="rounded-xl border-2 p-5 bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200">
                                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 uppercase tracking-wide mb-1">Realized Revenue</p>
                                    <p className="text-4xl font-bold text-emerald-900 dark:text-emerald-200">${analytics.revenue.total.toLocaleString()}</p>
                                    <div className="text-xs text-emerald-700/80 dark:text-emerald-400/80 mt-2 space-y-0.5">
                                        <p>Stalls: ${analytics.revenue.byStalls.toLocaleString()}</p>
                                        <p>RV: ${analytics.revenue.byRv.toLocaleString()}</p>
                                        {analytics.revenue.bySupport > 0 && <p>Support: ${analytics.revenue.bySupport.toLocaleString()}</p>}
                                        {analytics.revenue.bySupplies > 0 && <p>Supplies: ${analytics.revenue.bySupplies.toLocaleString()}</p>}
                                    </div>
                                </div>

                                {/* 3. Profit — Revenue minus each item's Cost / Expense field */}
                                <div className="rounded-xl border-2 p-5 bg-teal-50 dark:bg-teal-950/20 border-teal-200">
                                    <p className="text-xs font-semibold text-teal-700 dark:text-teal-300 uppercase tracking-wide mb-1">Realized Profit</p>
                                    <p className="text-4xl font-bold text-teal-900 dark:text-teal-200">{fmt$(analytics.profit.total)}</p>
                                    <div className="text-xs text-teal-700/80 dark:text-teal-400/80 mt-2 space-y-0.5">
                                        <p>Booked: {fmt$(analytics.revenue.total)}</p>
                                        {payoutsEnabled && <p>Fees: −{fmt$(analytics.fees.total)}</p>}
                                        <p>You keep: {fmt$(analytics.net.total)}</p>
                                        <p>Cost: −{fmt$(analytics.cost.total)}</p>
                                    </div>
                                </div>

                                {/* 4. No-show / cancel rate */}
                                <div className="rounded-xl border-2 p-5 bg-red-50 dark:bg-red-950/20 border-red-200">
                                    <p className="text-xs font-semibold text-red-700 dark:text-red-300 uppercase tracking-wide mb-1">No-show / Cancel</p>
                                    <p className="text-4xl font-bold text-red-900 dark:text-red-200">{analytics.noShow.rate}%</p>
                                    <p className="text-xs text-red-700/80 dark:text-red-400/80 mt-2">
                                        {analytics.noShow.count} of {analytics.noShow.total} booking{analytics.noShow.total !== 1 ? 's' : ''}
                                    </p>
                                </div>

                                {/* 5. Peak demand zone */}
                                <div className="rounded-xl border-2 p-5 bg-purple-50 dark:bg-purple-950/20 border-purple-200">
                                    <p className="text-xs font-semibold text-purple-700 dark:text-purple-300 uppercase tracking-wide mb-1">Peak Demand</p>
                                    {analytics.peakDemand ? (
                                        <>
                                            <p className="text-2xl font-bold text-purple-900 dark:text-purple-200 leading-tight truncate" title={analytics.peakDemand.name}>
                                                {analytics.peakDemand.name}
                                            </p>
                                            <p className="text-xs text-purple-700/80 dark:text-purple-400/80 mt-2">
                                                {analytics.peakDemand.count} booking{analytics.peakDemand.count !== 1 ? 's' : ''} requested
                                            </p>
                                            {analytics.demandList.length > 1 && (
                                                <div className="text-[11px] text-purple-700/70 dark:text-purple-400/70 mt-2 pt-2 border-t border-purple-200 dark:border-purple-800 space-y-0.5">
                                                    {analytics.demandList.slice(1, 4).map(d => (
                                                        <p key={d.refId} className="truncate" title={d.name}>
                                                            {d.name} · {d.count}
                                                        </p>
                                                    ))}
                                                </div>
                                            )}
                                        </>
                                    ) : (
                                        <p className="text-sm text-purple-700/80 dark:text-purple-400/80 italic">No bookings yet</p>
                                    )}
                                </div>

                                {/* 6. Power load */}
                                <div className="rounded-xl border-2 p-5 bg-blue-50 dark:bg-blue-950/20 border-blue-200">
                                    <p className="text-xs font-semibold text-blue-700 dark:text-blue-300 uppercase tracking-wide mb-1">RV Power Load</p>
                                    {analytics.powerLoad.ampsCapacity > 0 ? (
                                        <>
                                            <p className="text-4xl font-bold text-blue-900 dark:text-blue-200">{analytics.powerLoad.pct}%</p>
                                            <p className="text-xs text-blue-700/80 dark:text-blue-400/80 mt-2">
                                                {analytics.powerLoad.ampsUsed} A used of {analytics.powerLoad.ampsCapacity} A available
                                            </p>
                                            {analytics.powerLoad.pct > 80 && (
                                                <p className="text-[11px] text-red-600 dark:text-red-400 mt-2 font-semibold">
                                                    ⚠ Approaching capacity
                                                </p>
                                            )}
                                        </>
                                    ) : (
                                        <p className="text-sm text-blue-700/80 dark:text-blue-400/80 italic">No RV power data</p>
                                    )}
                                </div>
                            </div>

                            {/* ── Breakdown by area ──
                                The cards above are show-wide. Robert reads occupancy and
                                money barn by barn, and RV by hookup type, so each of those
                                gets its own row here. */}
                            <div className="mt-6 space-y-5">
                                {/* Stalls, barn by barn */}
                                {analytics.byBarn.length > 0 && (
                                    <div>
                                        <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                                            <Building2 className="h-4 w-4 text-primary" /> Stalls by Barn
                                        </h4>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="border-b bg-muted/30 text-xs uppercase text-muted-foreground">
                                                        <th className="text-left px-3 py-2 font-medium">Barn</th>
                                                        <th className="text-center px-3 py-2 font-medium">Occupied</th>
                                                        <th className="text-center px-3 py-2 font-medium">Stalls</th>
                                                        <th className="text-right px-3 py-2 font-medium">Occupancy</th>
                                                        <th className="text-left px-3 py-2 font-medium w-32">&nbsp;</th>
                                                        <th className="text-right px-3 py-2 font-medium">Revenue</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {analytics.byBarn.map(b => (
                                                        <tr key={b.id} className="border-b last:border-0">
                                                            <td className="px-3 py-2 font-medium">{b.name}</td>
                                                            <td className="px-3 py-2 text-center">{b.occupied}</td>
                                                            <td className="px-3 py-2 text-center text-muted-foreground">{b.total}</td>
                                                            <td className="px-3 py-2 text-right font-semibold">{b.rate}%</td>
                                                            <td className="px-3 py-2"><OccupancyBar pct={b.rate} /></td>
                                                            <td className="px-3 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">${b.revenue.toLocaleString()}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                                {/* A facility-wide fee belongs to no single barn — show it here so
                                                    the rows add up to the Stalls figure on the revenue card. */}
                                                {analytics.facilityFeeRevenue > 0 && (
                                                    <tfoot>
                                                        <tr className="border-t">
                                                            <td className="px-3 py-2 text-muted-foreground" colSpan={5}>
                                                                Facility-wide stall fees (all barns)
                                                            </td>
                                                            <td className="px-3 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">
                                                                ${analytics.facilityFeeRevenue.toLocaleString()}
                                                            </td>
                                                        </tr>
                                                        <tr className="border-t font-semibold">
                                                            <td className="px-3 py-2" colSpan={5}>Total stall revenue</td>
                                                            <td className="px-3 py-2 text-right text-emerald-700 dark:text-emerald-300">
                                                                ${analytics.revenue.byStalls.toLocaleString()}
                                                            </td>
                                                        </tr>
                                                    </tfoot>
                                                )}
                                            </table>
                                        </div>
                                    </div>
                                )}

                                {/* RV / camping, grouped by hookup + power type */}
                                {analytics.byRvType.length > 0 && (
                                    <div>
                                        <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                                            <Car className="h-4 w-4 text-cyan-600" /> RV &amp; Camping by Type
                                        </h4>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="border-b bg-muted/30 text-xs uppercase text-muted-foreground">
                                                        <th className="text-left px-3 py-2 font-medium">Hookup type</th>
                                                        <th className="text-center px-3 py-2 font-medium">Booked</th>
                                                        <th className="text-center px-3 py-2 font-medium">Spots</th>
                                                        <th className="text-right px-3 py-2 font-medium">Occupancy</th>
                                                        <th className="text-left px-3 py-2 font-medium w-32">&nbsp;</th>
                                                        <th className="text-right px-3 py-2 font-medium">Revenue</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {analytics.byRvType.map(r => (
                                                        <tr key={r.key} className="border-b last:border-0">
                                                            <td className="px-3 py-2 font-medium">{r.label}</td>
                                                            <td className="px-3 py-2 text-center">{r.occupied}</td>
                                                            <td className="px-3 py-2 text-center text-muted-foreground">{r.total}</td>
                                                            <td className="px-3 py-2 text-right font-semibold">{r.rate}%</td>
                                                            <td className="px-3 py-2"><OccupancyBar pct={r.rate} /></td>
                                                            <td className="px-3 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">${r.revenue.toLocaleString()}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}

                                {/* Hay, shavings & mats — what actually sold */}
                                {analytics.bySupplyItem.length > 0 && (
                                    <div>
                                        <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                                            <ShoppingCart className="h-4 w-4 text-amber-600" /> Hay, Shavings &amp; Supplies
                                        </h4>
                                        <div className="overflow-x-auto">
                                            <table className="w-full text-sm">
                                                <thead>
                                                    <tr className="border-b bg-muted/30 text-xs uppercase text-muted-foreground">
                                                        <th className="text-left px-3 py-2 font-medium">Item</th>
                                                        <th className="text-center px-3 py-2 font-medium">Sold</th>
                                                        <th className="text-center px-3 py-2 font-medium">Unit</th>
                                                        <th className="text-right px-3 py-2 font-medium">Revenue</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {analytics.bySupplyItem.map(s => (
                                                        <tr key={s.id} className="border-b last:border-0">
                                                            <td className="px-3 py-2 font-medium">{s.name}</td>
                                                            <td className="px-3 py-2 text-center">{s.qty}</td>
                                                            <td className="px-3 py-2 text-center text-muted-foreground">{s.unit}</td>
                                                            <td className="px-3 py-2 text-right font-semibold text-emerald-700 dark:text-emerald-300">${s.revenue.toLocaleString()}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>
                                )}

                                <SupplyByBarnReport rows={supplyByBarn} showName={show.project_name} />
                            </div>

                            {/* Empty state */}
                            {analytics.noShow.total === 0 && (
                                <div className="mt-6 text-center py-8 text-sm text-muted-foreground border border-dashed rounded-lg">
                                    📭 No bookings yet — the tables above show your barns, RV types and supplies; the numbers fill in as exhibitors reserve.
                                </div>
                            )}
                        </CardContent>
                    </Card>

                </TabsContent>
            </Tabs>

            {/* Second step before going live on the public Events page. Includes a quick
                readiness recap (stall fees + billing mode) so the last thing an organizer
                sees before publishing is confirmation those are actually set the way they
                want — not just a generic "are you sure?". */}
            <ConfirmationDialog
                isOpen={confirmPublish}
                onClose={() => setConfirmPublish(false)}
                onConfirm={() => { setConfirmPublish(false); setPublishStatus('published'); }}
                title="Publish to the event page?"
                description={<>
                    This makes Stalling & Grounds for "{show.project_name || 'this show'}" live on the public Events page — anyone can view it and book stalls. You can switch back to Draft to take it down.
                    <br /><br />
                    Ready to go: {stallFeeCount} stall fee{stallFeeCount === 1 ? '' : 's'} set up · Billing: {BILLING_MODE_LABELS[billingMode] || billingMode}.
                </>}
                confirmText="Yes, publish"
                cancelText="Cancel"
            />

            {/* Payout account required before a show can go live for the first time. */}
            <ConfirmationDialog
                isOpen={payoutSetupOpen}
                onClose={() => setPayoutSetupOpen(false)}
                onConfirm={startPayoutOnboarding}
                title="Set up payouts before publishing"
                description="Before this show can go live for booking, connect a bank account so exhibitor payments can reach you. EquiPatterns keeps a 5% platform fee from each online stall/RV payment — the other 95% is deposited to this account by Stripe. You'll be taken to Stripe to finish a short setup — takes a few minutes."
                confirmText={payoutSetupLoading ? 'Opening Stripe…' : 'Set Up Payouts'}
                cancelText="Not yet"
            />
        </div>
        </ReadOnlyContext.Provider>
    );
};

// ── Fee sync (Stalling & Grounds → Fee Structure) ──
// Stalling & Grounds is the source of truth for the three physical fee categories
// (stalls, RV, supplies). On every save we regenerate matching entries for the Fee
// Structure list. Each generated fee is tagged source:'housing' with a stable id
// (housing-<itemId>) so we can replace them without ever touching the fees an
// organizer typed manually on the Fee Structure page.
// Classify a Fee Structure fee into a Housing category so a fee typed on the Fee
// page shows in the matching Fees-tab group. Returns 'stall' | 'rv' | 'supply' | null.
function feeCategory(f) {
    const id = (f.standard_id || '').toLowerCase();
    const n = (f.name || '').toLowerCase();
    if (id.includes('stall') || n.includes('stall')) return 'stall';
    if (id.includes('rv') || n.includes('rv') || n.includes('camp')) return 'rv';
    if (id.includes('shav') || id.includes('bed') || n.includes('shav') || n.includes('hay') || n.includes('bedding') || f.unit_type === 'per_bag') return 'supply';
    return null;
}

function buildHousingFees({ barns = [], extraStallFees = [], rvAreas = [], extraRvFees = [], supplies = [] }) {
    // Scope note carried onto the Fee Structure page so "Circuit Fee" reads as
    // facility-wide there too, without needing the Housing tab open.
    const scopeNote = (fee) => `Applies to ${scopeLabelForFee(fee, barns)}`;
    const scopeNoteRv = (fee) => `Applies to ${scopeLabelForRvFee(fee, rvAreas)}`;
    const make = (sourceType, item, { name, amount, unitDefault }) => ({
        id: `housing-${item.id}`,
        source: 'housing',
        sourceType,
        sourceId: item.id,
        is_standard: true,
        name: name || 'Fee',
        amount: Number(amount) || 0,
        unit_type: item.unitType || unitDefault,
        custom_unit_label: item.unitType === 'custom' ? (item.customUnitLabel || '') : undefined,
        payment_timing: item.paymentTiming || 'pre_entry',
        due_date: item.dueDate || null,
        late_fee_amount: item.lateFee || '',
        notes: item.notes || '',
    });

    return [
        // A barn's own nightly rate is just one of these fees (unitType 'per_night',
        // scoped to that barn) — there is no separate per-barn fee row to sync.
        ...extraStallFees.map(f => ({
            ...make('stall_extra', f, { name: f.name || 'Stall Fee', amount: f.amount, unitDefault: 'per_stall' }),
            notes: [f.notes, scopeNote(f)].filter(Boolean).join(' — '),
        })),
        // An RV area's own rate is just one of these fees (unitType 'per_night'
        // or 'flat', scoped to that area) — same model as stall fees above.
        ...extraRvFees.map(f => ({
            ...make('rv_extra', f, { name: f.name || 'RV Fee', amount: f.amount, unitDefault: 'per_night' }),
            notes: [f.notes, scopeNoteRv(f)].filter(Boolean).join(' — '),
        })),
        ...supplies.map(s => make('supply', s, { name: s.name, amount: s.price, unitDefault: s.unit === 'bale' ? 'per_bale' : 'per_bag' })),
    ];
}

// ── Main Page ──

const HousingGroundsManagerPage = () => {
    const navigate = useNavigate();
    const { showId } = useParams();
    const { user } = useAuth();
    const { toast } = useToast();
    const [shows, setShows] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [selectedShow, setSelectedShow] = useState(null);
    const [sectionSelectMount, setSectionSelectMount] = useState(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isCreatingShow, setIsCreatingShow] = useState(false);
    // Terms & Conditions approval, stored once per user on their profile.
    // `termsProfile` is undefined until loaded (so the dialog never flashes).
    const [termsProfile, setTermsProfile] = useState(undefined);
    const [isSavingTerms, setIsSavingTerms] = useState(false);

    useEffect(() => {
        if (!user) return;
        let cancelled = false;
        supabase
            .from('profiles')
            .select('housing_terms_accepted_at, housing_terms_version')
            .eq('id', user.id)
            .maybeSingle()
            .then(({ data, error }) => {
                if (cancelled) return;
                if (error) console.error('Error loading housing terms status:', error);
                setTermsProfile(data || {});
            });
        return () => { cancelled = true; };
    }, [user]);

    const termsApproved = termsProfile !== undefined && !needsHousingTerms(termsProfile);
    const termsPending = termsProfile !== undefined && !termsApproved;

    const approveTerms = async () => {
        if (!user) return;
        setIsSavingTerms(true);
        const stamp = { housing_terms_accepted_at: new Date().toISOString(), housing_terms_version: HOUSING_TERMS_VERSION };
        const { error } = await supabase.from('profiles').update(stamp).eq('id', user.id);
        setIsSavingTerms(false);
        if (error) {
            toast({ title: 'Could not save approval', description: error.message, variant: 'destructive' });
            return;
        }
        setTermsProfile(stamp);
    };

    const declineTerms = () => {
        if (showId) { navigate(`/horse-show-manager/show/${showId}`); return; }
        setSelectedShow(null);
    };

    const fetchShows = useCallback(async () => {
        if (!user) { setIsLoading(false); return; }
        const { data, error } = await supabase
            .from('projects')
            .select('id, project_name, project_type, project_data, status, created_at')
            .not('project_type', 'in', '("pattern_folder","pattern_hub","pattern_upload","contract")')
            .or(NOT_ARCHIVED_FILTER)
            .eq('user_id', user.id)
            .order('created_at', { ascending: false });
        let combined = data || [];
        if (!error && showId && !combined.some(s => s.id === showId)) {
            // Not one of my own shows — I may still be a Full/Section Admin on it
            // via Manage Access. RLS on `projects` allows owner OR admin, so this
            // only succeeds if I'm actually listed.
            const { data: adminShow } = await supabase
                .from('projects')
                .select('id, project_name, project_type, project_data, status, created_at, user_id, admins')
                .eq('id', showId)
                .maybeSingle();
            if (adminShow) combined = [...combined, adminShow];
        }
        if (!error) {
            setShows(combined);
            if (showId) {
                const match = combined.find(s => s.id === showId);
                if (match) setSelectedShow(match);
            }
        }
        setIsLoading(false);
    }, [user, showId]);

    useEffect(() => { fetchShows(); }, [fetchShows]);

    // The "Link to Existing Show" dropdown lists one entry per real show, not one per
    // saved record (a show and its pattern book are separate rows).
    const showGroups = useMemo(() => groupShowRecords(shows), [shows]);

    // Refetch when tab regains focus so kiosk-side changes appear here automatically.
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState === 'visible') fetchShows();
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [fetchShows]);

    // Every save below goes through this. It (1) waits its turn, so two saves fired
    // together can't overwrite each other, and (2) re-reads the LATEST saved show
    // right before writing, so a booking or Stripe payment that arrived while this
    // page was open is kept instead of being replaced by the copy loaded earlier.
    // `buildNext(latest)` returns { data: newProjectData, result }; `result` is
    // handed back to the caller.
    const selectedShowId = selectedShow?.id;
    const enqueueWrite = useMemo(() => createSerialQueue(), []);
    const commitShowData = useCallback((buildNext) => enqueueWrite(async () => {
        if (!selectedShowId) return null;
        // maybeSingle (not single): zero rows used to surface as the confusing
        // "Cannot coerce the result to a single JSON object". Zero rows means the
        // login token lapsed or access changed mid-session — refresh once and retry,
        // then explain in plain words. We never write without reading the latest copy
        // first, so a missing row must stop the save (writing blind could wipe data).
        const readLatest = () => supabase
            .from('projects')
            .select('project_data')
            .eq('id', selectedShowId)
            .maybeSingle();
        let { data: row, error: readError } = await readLatest();
        if (!readError && !row) {
            await supabase.auth.refreshSession();
            ({ data: row, error: readError } = await readLatest());
        }
        if (readError) throw readError;
        if (!row) {
            throw new Error('Could not load the latest saved copy of this show. Your login may have expired or your access changed. Please refresh the page (or sign in again) and retry — your last saved data is safe.');
        }
        const { data: updatedData, result } = buildNext(row.project_data || {});
        const { data: written, error } = await supabase
            .from('projects')
            .update({ project_data: updatedData })
            .eq('id', selectedShowId)
            .select('id');
        if (error) throw error;
        if (!written?.length) {
            throw new Error('The save was not accepted (no permission to update this show). Please refresh the page or sign in again.');
        }
        setSelectedShow(prev => ({ ...prev, project_data: updatedData }));
        setShows(prev => prev.map(s => s.id === selectedShowId ? { ...s, project_data: updatedData } : s));
        return result;
    }), [enqueueWrite, selectedShowId]);

    // Persist stall / RV-spot assignments immediately (Assign board, Smart Auto-Assign).
    // Sends only the stalls THIS tab changed and applies them on top of the newest
    // saved copy, so a second staff tab's assignments are kept instead of replaced.
    // If someone else already took one of the stalls, nothing is saved: the toast
    // says so and the error carries `latest` so the caller can refresh the board.
    // A barn / stall edit (rename, add, delete) is not an assignment change, so it
    // still saves the whole array like before. `prev` is this tab's copy before the click.
    // Returns the layout to show: this tab's own copy with who-holds-what from the saved one.
    const saveUnitAssignments = useCallback(async ({ field, unitsKey, noun, next, prev }) => {
        if (!selectedShowId) return next;
        const diff = prev ? diffUnitAssignments(prev, next, unitsKey) : { assignmentOnly: false, changes: [] };
        try {
            const saved = await commitShowData(latest => {
                const svc = latest.stallingService || {};
                let groups = next;
                if (diff.assignmentOnly) {
                    const merged = applyUnitChanges(svc[field] || [], diff.changes, unitsKey);
                    if (merged.conflicts.length) {
                        const err = new Error(`That ${noun} was just changed by someone else.`);
                        err.code = 'ASSIGN_CONFLICT';
                        err.latest = svc[field] || [];
                        throw err;
                    }
                    groups = merged.groups;
                }
                return {
                    data: stampModuleStatusOnSave({
                        ...latest,
                        stallingService: { ...svc, [field]: groups },
                    }, 'housing'),
                    result: groups,
                };
            });
            return diff.assignmentOnly ? overlayAssignments(next, saved, unitsKey) : next;
        } catch (error) {
            if (error.code === 'ASSIGN_CONFLICT') {
                toast({
                    title: `That ${noun} was just changed`,
                    description: 'Someone else assigned it a moment ago. The board has been refreshed — please check and try again.',
                    variant: 'destructive',
                });
            } else {
                toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
            }
            throw error;
        }
    }, [selectedShowId, commitShowData, toast]);

    const updateBarnsImmediate = useCallback(
        (nextBarns, prevBarns) => saveUnitAssignments({ field: 'barns', unitsKey: 'stalls', noun: 'stall', next: nextBarns, prev: prevBarns }),
        [saveUnitAssignments]
    );

    // Same for camper spots.
    const updateRvAreasImmediate = useCallback(
        (nextRvAreas, prevRvAreas) => saveUnitAssignments({ field: 'rvAreas', unitsKey: 'spots', noun: 'RV spot', next: nextRvAreas, prev: prevRvAreas }),
        [saveUnitAssignments]
    );

    // Persist the cover image URL immediately so it shows on the public event card.
    const updateCoverImageImmediate = useCallback(async (url) => {
        if (!selectedShowId) return;
        try {
            await commitShowData(latest => ({ data: { ...latest, coverImageUrl: url || '' } }));
            toast({ title: url ? 'Cover image saved' : 'Cover image removed', description: 'It will show on the public event card.' });
        } catch (error) {
            toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
        }
    }, [selectedShowId, commitShowData, toast]);

    // Public event page settings (hide / edit text). Saved straight away, like the cover image.
    // `change` gets the newest saved publicPage and returns the next one.
    const updatePublicPageImmediate = useCallback(async (change) => {
        if (!selectedShowId) return;
        try {
            await commitShowData(latest => ({ data: { ...latest, publicPage: change(latest.publicPage || {}) } }));
            toast({ title: 'Public page updated', description: 'The event page now shows your changes.' });
        } catch (error) {
            toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
        }
    }, [selectedShowId, commitShowData, toast]);

    // Persist a single booking's status immediately (no Save All needed).
    const updateBookingStatusImmediate = useCallback(async (bookingId, newStatus) => {
        if (!selectedShowId) return null;
        try {
            return await commitShowData(latest => {
                const svc = latest.stallingService || {};
                const currentBookings = svc.bookings || [];
                const updatedBookings = currentBookings.map(b =>
                    b.id === bookingId
                        ? {
                            ...b,
                            status: newStatus,
                            ...(newStatus === 'checked_in' ? { checkedInAt: new Date().toISOString() } : {}),
                            ...(newStatus === 'checked_out' ? { checkedOutAt: new Date().toISOString() } : {}),
                        }
                        : b
                );

                // Cancelling has to give the stalls AND RV spots back. Only the status used
                // to change, so they stayed pinned to the cancelled booking — the occupancy
                // chart stopped counting them, but every "is this stall/spot free?" check
                // still said taken: the barn/RV map, auto-assign, the Assign Board and the
                // public booking page. They could not be sold again until somebody
                // unassigned each one by hand. (RV spots were missed here for a while —
                // only Delete released them, Cancel only ever released stalls.)
                //
                // Released in the SAME write as the status, so a second save cannot put
                // the old assignments back.
                let updatedBarns = svc.barns || [];
                let updatedRvAreas = svc.rvAreas || [];
                let releasedStalls = 0;
                let releasedRvSpots = 0;
                if (newStatus === 'cancelled') {
                    releasedStalls = updatedBarns.reduce(
                        (sum, barn) => sum + (barn.stalls || []).filter(s => s.bookingId === bookingId).length,
                        0
                    );
                    if (releasedStalls > 0) {
                        updatedBarns = unassignBookingStalls(updatedBarns, bookingId);
                    }
                    releasedRvSpots = updatedRvAreas.reduce(
                        (sum, area) => sum + (area.spots || []).filter(s => s.bookingId === bookingId).length,
                        0
                    );
                    if (releasedRvSpots > 0) {
                        updatedRvAreas = unassignBookingRvSpots(updatedRvAreas, bookingId);
                    }
                }

                return {
                    data: stampModuleStatusOnSave({
                        ...latest,
                        stallingService: { ...svc, bookings: updatedBookings, barns: updatedBarns, rvAreas: updatedRvAreas },
                    }, 'housing'),
                    result: { barns: updatedBarns, rvAreas: updatedRvAreas, bookings: updatedBookings, releasedStalls, releasedRvSpots },
                };
            }).then(outcome => {
                const released = [
                    outcome.releasedStalls > 0 ? `${outcome.releasedStalls} stall${outcome.releasedStalls !== 1 ? 's' : ''}` : null,
                    outcome.releasedRvSpots > 0 ? `${outcome.releasedRvSpots} RV spot${outcome.releasedRvSpots !== 1 ? 's' : ''}` : null,
                ].filter(Boolean).join(' and ');
                toast({
                    title: 'Status updated',
                    description: released
                        ? `Booking is now cancelled. ${released} released and available to book again.`
                        : `Booking is now ${newStatus.replace('_', ' ')}.`,
                });
                return outcome;
            });
        } catch (error) {
            toast({ title: 'Status save failed', description: error.message, variant: 'destructive' });
            return null;
        }
    }, [selectedShowId, commitShowData, toast]);

    // Patch arbitrary fields on one booking and save immediately (no Save All).
    // Used by the Hay & Shavings Orders tab to flip fulfillmentStatus on the spot,
    // and by every booking edit (name, nights, items, payment...) so it isn't lost.
    const updateBookingFieldsImmediate = useCallback(async (bookingId, patch) => {
        if (!selectedShowId) return;
        try {
            await commitShowData(latest => {
                const svc = latest.stallingService || {};
                const updatedBookings = (svc.bookings || []).map(b =>
                    b.id === bookingId ? { ...b, ...patch } : b
                );
                return {
                    data: stampModuleStatusOnSave({
                        ...latest,
                        stallingService: { ...svc, bookings: updatedBookings },
                    }, 'housing'),
                };
            });
        } catch (error) {
            toast({ title: 'Save failed', description: error.message, variant: 'destructive' });
        }
    }, [selectedShowId, commitShowData, toast]);

    // Operations Calendar day notes (Robert 2026-11-16). Kept on the show as
    // housingDayNotes = { 'yyyy-MM-dd': [{ id, text, by, at }] }. Each add / delete is
    // applied to the NEWEST saved copy, so two staff adding notes at once keep both.
    // Not blocked by Draft / Locked / Published: notes are written during the show.
    const updateDayNote = useCallback(async ({ action, date, note, noteId }) => {
        if (!selectedShowId || !date) return;
        try {
            await commitShowData(latest => {
                const all = { ...(latest.housingDayNotes || {}) };
                const list = [...(all[date] || [])];
                if (action === 'add' && note) list.push(note);
                if (action === 'delete') {
                    const i = list.findIndex(n => n.id === noteId);
                    if (i >= 0) list.splice(i, 1);
                }
                if (list.length) all[date] = list; else delete all[date];
                return { data: { ...latest, housingDayNotes: all } };
            });
        } catch (error) {
            toast({ title: 'Note not saved', description: error.message, variant: 'destructive' });
        }
    }, [selectedShowId, commitShowData, toast]);

    // Delivery QR secrets (one per order, created the first time it is printed on a
    // Load Sheet). Kept in their own map on the show — not on the booking — because
    // the customer booking page returns the whole booking and must never see them.
    // Merged onto the newest saved copy; a secret that already exists is kept, so a
    // QR printed earlier keeps working. Returns the full map.
    const saveDeliverySecrets = useCallback(async (fresh, showSecret) => {
        if (!selectedShowId) return { secrets: {}, showSecret: '' };
        return commitShowData(latest => {
            const merged = { ...fresh, ...(latest.deliverySecrets || {}) };
            const sheetSecret = latest.deliveryShowSecret || showSecret;
            return {
                data: { ...latest, deliverySecrets: merged, deliveryShowSecret: sheetSecret },
                result: { secrets: merged, showSecret: sheetSecret },
            };
        });
    }, [selectedShowId, commitShowData]);

    // Operational contacts (Notification Settings). Saved on their own key, on top of
    // the newest saved copy, so nothing else on the show is touched.
    const saveNotificationContacts = useCallback(async (contacts) => {
        if (!selectedShowId) return;
        await commitShowData(latest => ({
            data: {
                ...latest,
                notificationContacts: contacts,
                notificationSecrets: syncSecrets(contacts, latest.notificationSecrets),
            },
        }));
    }, [selectedShowId, commitShowData]);

    // Show time zone (Notification Settings tab). Its own key on the newest saved copy, so nothing
    // else on the show is touched. Editable even when Published, like the contacts.
    const saveShowTimeZone = useCallback(async (zone) => {
        if (!selectedShowId) return;
        await commitShowData(latest => ({ data: { ...latest, showTimeZone: zone } }));
    }, [selectedShowId, commitShowData]);

    // Horse health upload links (one secret per booking, created the first time the
    // office copies or emails that booking's link). Kept in their own map on the show,
    // never on the booking. A secret that already exists is kept, so a link sent
    // earlier keeps working. Returns the secret for that booking.
    const saveHorseDocSecrets = useCallback(async (bookingIds) => {
        if (!selectedShowId || !Array.isArray(bookingIds) || bookingIds.length === 0) return {};
        return commitShowData(latest => {
            const have = latest.horseDocSecrets || {};
            const fresh = Object.fromEntries(bookingIds.filter(id => id && !have[id]).map(id => [id, newHorseDocSecret()]));
            const merged = { ...fresh, ...have };
            return { data: { ...latest, horseDocSecrets: merged }, result: merged };
        });
    }, [selectedShowId, commitShowData]);

    // Delete a booking immediately (no Save All needed). The delete button in the
    // Bookings list only ever updated local React state — a deleted booking looked
    // gone until the next remote refresh silently brought it right back, because
    // it was never actually removed from the database. Releases any stalls/RV
    // spots pinned to it in the SAME write, same as cancelling, so they don't
    // stay stuck "taken" by a booking that no longer exists.
    const removeBookingImmediate = useCallback(async (bookingId) => {
        if (!selectedShowId) return;
        try {
            return await commitShowData(latest => {
                const svc = latest.stallingService || {};
                const updatedBookings = (svc.bookings || []).filter(b => b.id !== bookingId);
                const updatedBarns = unassignBookingStalls(svc.barns || [], bookingId);
                const updatedRvAreas = unassignBookingRvSpots(svc.rvAreas || [], bookingId);
                return {
                    data: stampModuleStatusOnSave({
                        ...latest,
                        stallingService: { ...svc, bookings: updatedBookings, barns: updatedBarns, rvAreas: updatedRvAreas },
                    }, 'housing'),
                    // So the caller can refresh its own barns/rvAreas display right away —
                    // the delete DOES release both stalls and RV spots in the database, but
                    // without this the SAME tab kept showing them taken until reload (only
                    // the bookings list itself was updated locally).
                    result: { barns: updatedBarns, rvAreas: updatedRvAreas },
                };
            });
        } catch (error) {
            toast({ title: 'Delete failed', description: error.message, variant: 'destructive' });
        }
    }, [selectedShowId, commitShowData, toast]);

    // Append a manually-created booking to the DB immediately (no Save All needed),
    // mirroring updateBookingStatusImmediate so it survives a refresh right away.
    const addBookingImmediate = useCallback(async (booking) => {
        if (!selectedShowId) return;
        try {
            await commitShowData(latest => {
                const svc = latest.stallingService || {};
                return {
                    data: stampModuleStatusOnSave({
                        ...latest,
                        stallingService: { ...svc, bookings: [...(svc.bookings || []), booking] },
                    }, 'housing'),
                };
            });
        } catch (error) {
            toast({ title: 'Could not save booking', description: error.message, variant: 'destructive' });
            throw error;
        }
    }, [selectedShowId, commitShowData, toast]);

    // Start a brand-new show from the Show Details step (no linked show).
    const createShowFromDetails = useCallback(async (details) => {
        if (!user) return;
        setIsCreatingShow(true);
        try {
            const { data: mine, error: mineError } = await supabase
                .from('projects')
                .select('project_data')
                .eq('project_type', 'show')
                .eq('user_id', user.id);
            if (mineError) throw mineError;
            const row = buildNewShowRow({ details, userId: user.id, showNumber: nextShowNumber(mine), id: uuidv4() });
            const { data: created, error } = await supabase
                .from('projects')
                .insert([row])
                .select('id, project_name, project_type, project_data, status, created_at')
                .single();
            if (error) throw error;
            setShows(prev => [created, ...prev]);
            setSelectedShow(created);
            toast({ title: 'Show created', description: `${created.project_name} is ready for stalling and grounds setup.` });
        } catch (error) {
            toast({ title: 'Could not create show', description: error.message, variant: 'destructive' });
        } finally {
            setIsCreatingShow(false);
        }
    }, [user, toast]);

    const handleSave = async ({ barns, extraStallFees, rvAreas, extraRvFees, supportSpaces, supplies, bookings, publishStatus, manualFees: editedManualFees, moveInDate, moveOutDate, datesLocked, billingMode, requiredDocs, processingFeeMode, chartPublish }, { silent = false } = {}) => {
        if (!selectedShowId) return;
        setIsSaving(true);
        try {
            await commitShowData(latest => {
                const latestSvc = latest.stallingService || {};
                // barns/extraStallFees/extraRvFees/rvAreas/supportSpaces/supplies arrive as
                // undefined when this tab never touched them (see baselineRef in
                // StallingDashboard) — resolved to the latest saved copy right here, BEFORE
                // anything below reads them, so a stale tab's periodic save can no longer
                // silently wipe a fee/barn/supply another tab just added.
                const resolvedBarns = barns ?? latestSvc.barns ?? [];
                const resolvedExtraStallFees = extraStallFees ?? latestSvc.extraStallFees ?? [];
                const resolvedExtraRvFees = extraRvFees ?? latestSvc.extraRvFees ?? [];
                const resolvedRvAreas = rvAreas ?? latestSvc.rvAreas ?? [];
                const resolvedSupportSpaces = supportSpaces ?? latestSvc.supportSpaces ?? [];
                const resolvedSupplies = supplies ?? latestSvc.supplies ?? [];
                // Fees typed on the Fee Structure page (source !== 'housing'). Use the
                // edited copy from the dashboard when provided (two-way sync), else fall
                // back to whatever is on the record. Housing-sourced fees are regenerated.
                const manualFees = editedManualFees || (latest.fees || []).filter(f => f.source !== 'housing');
                const housingFees = buildHousingFees({
                    barns: resolvedBarns, extraStallFees: resolvedExtraStallFees,
                    rvAreas: resolvedRvAreas, extraRvFees: resolvedExtraRvFees, supplies: resolvedSupplies,
                });
                const effectiveStatus = publishStatus || latestSvc.publishStatus || 'draft';
                const stamped = stampModuleStatusOnSave({
                    ...latest,
                    stallingService: {
                        ...latestSvc,
                        barns: resolvedBarns, rvAreas: resolvedRvAreas,
                        supportSpaces: resolvedSupportSpaces, supplies: resolvedSupplies,
                        // The page's bookings merged into the LATEST saved list: a customer
                        // booking or card payment that landed while this page was open is
                        // kept, not overwritten by the older copy held here.
                        bookings: mergeBookingsForSave(latestSvc.bookings, bookings),
                        extraStallFees: resolvedExtraStallFees,
                        extraRvFees: resolvedExtraRvFees,
                        publishStatus: effectiveStatus,
                        // Keep prior values when an auto-save payload omits them.
                        moveInDate: moveInDate ?? latestSvc.moveInDate ?? '',
                        moveOutDate: moveOutDate ?? latestSvc.moveOutDate ?? '',
                        datesLocked: datesLocked ?? latestSvc.datesLocked ?? false,
                        billingMode: billingMode ?? latestSvc.billingMode ?? 'invoice_after',
                        requiredDocs: requiredDocs ?? latestSvc.requiredDocs ?? normalizeRequiredDocs(null),
                        processingFeeMode: processingFeeMode ?? latestSvc.processingFeeMode ?? 'show',
                        chartPublish: chartPublish ?? latestSvc.chartPublish ?? { enabled: false, layers: ['number', 'name', 'trainer'], perBarnPages: true },
                    },
                    fees: [...manualFees, ...housingFees],
                }, 'housing');
                // The Draft/Locked/Published bar is the source of truth — write it into
                // the shared module-status map so the Show overview reflects it.
                return {
                    data: {
                        ...stamped,
                        moduleStatuses: { ...(stamped.moduleStatuses || {}), housing: effectiveStatus },
                    },
                };
            });
            if (!silent) toast({ title: 'Stalling & Grounds Saved', description: 'All stalling, grounds, and booking data saved successfully.' });
        } catch (error) {
            toast({ title: 'Error saving', description: error.message, variant: 'destructive' });
        } finally {
            setIsSaving(false);
        }
    };

    if (isLoading) {
        return (
            <div className="flex h-screen items-center justify-center">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    return (
        <>
            <Helmet><title>Stalling & Grounds Manager - Horse Show Manager</title></Helmet>
            <div className="min-h-screen bg-background">
                <Navigation />
                <main className="max-w-screen-2xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
                    <PageHeader title="Stalling & Grounds Manager" subtitle={selectedShow?.project_name} backTo={showId ? `/horse-show-manager/show/${showId}` : '/horse-show-manager'} />

                    {selectedShow && <div ref={setSectionSelectMount} className="mb-4" />}

                    {!showId && (
                        <div className="mb-6">
                            <LinkToExistingShow
                                existingProjects={showGroups.map(g => g.primary)}
                                linkedProjectId={showGroups.find(g => g.members.some(m => m.id === selectedShow?.id))?.primary.id || selectedShow?.id || null}
                                hideProjectType
                                onLink={(projectId) => {
                                    if (projectId === 'none') { setSelectedShow(null); return; }
                                    const show = shows.find(s => s.id === projectId);
                                    if (show) setSelectedShow(show);
                                }}
                                description="Link to an existing show to manage its stalling and grounds."
                            />
                        </div>
                    )}

                    {!selectedShow && !showId && (
                        <HousingShowDetailsStep onCreate={createShowFromDetails} isCreating={isCreatingShow} />
                    )}

                    <HousingTermsDialog
                        open={!!selectedShow && termsPending}
                        isSaving={isSavingTerms}
                        onApprove={approveTerms}
                        onDecline={declineTerms}
                    />

                    {selectedShow && termsApproved && (
                        <>
                            <StallingDashboard
                                key={selectedShow.id}
                                show={selectedShow}
                                brandingContent={(
                                    <>
                                        {/* Event cover image — outside the editor so it stays editable even when Published. */}
                                        <Card className="mb-6 border-l-4 border-l-pink-500">
                                            <CardContent className="py-3 flex flex-wrap items-center justify-between gap-3">
                                                <div className="flex items-center gap-3">
                                                    {selectedShow.project_data?.coverImageUrl ? (
                                                        <img src={selectedShow.project_data.coverImageUrl} alt="Event cover" className="h-12 w-20 rounded object-cover border" />
                                                    ) : (
                                                        <div className="h-12 w-20 rounded border bg-muted flex items-center justify-center">
                                                            <ImagePlus className="h-5 w-5 text-muted-foreground" />
                                                        </div>
                                                    )}
                                                    <div>
                                                        <p className="text-sm font-semibold">Event cover image</p>
                                                        <p className="text-[11px] text-muted-foreground">Shown on the public Events page card. Optional — a colored banner is used if none.</p>
                                                    </div>
                                                </div>
                                                <LogoUploader
                                                    fieldId="cover"
                                                    showId={selectedShow.id}
                                                    currentLogoUrl={selectedShow.project_data?.coverImageUrl || ''}
                                                    onUploadComplete={(url) => updateCoverImageImmediate && updateCoverImageImmediate(url)}
                                                />
                                            </CardContent>
                                        </Card>

                                        {/* Booking link on the left, QR code on the right (stacks on a phone). */}
                                        <div className="grid gap-6 lg:grid-cols-3 items-start mb-6">
                                            <div className="lg:col-span-2 [&>*]:!mb-0">
                                                <BookingLinkCard show={selectedShow} />
                                            </div>
                                            <EventQrCard show={selectedShow} className="!mb-0" />
                                        </div>

                                        <PublicPageEditor pd={selectedShow.project_data || {}} onChange={updatePublicPageImmediate} showId={selectedShow.id} status={selectedShow.status} />
                                    </>
                                )}
                                onSave={handleSave}
                                isSaving={isSaving}
                                onUpdateBookingStatus={updateBookingStatusImmediate}
                                onUpdateBookingFields={updateBookingFieldsImmediate}
                                onSaveDeliverySecrets={saveDeliverySecrets}
                                onSaveHorseDocSecrets={saveHorseDocSecrets}
                                onSaveNotificationContacts={saveNotificationContacts}
                                onSaveShowTimeZone={saveShowTimeZone}
                                projectId={selectedShowId}
                                onUpdateBarns={updateBarnsImmediate}
                                onUpdateRvAreas={updateRvAreasImmediate}
                                onUpdateCover={updateCoverImageImmediate}
                                onAddBookingImmediate={addBookingImmediate}
                                onRemoveBookingImmediate={removeBookingImmediate}
                                onUpdateDayNote={updateDayNote}
                                sectionSelectContainer={sectionSelectMount}
                            />
                        </>
                    )}
                </main>
            </div>
        </>
    );
};

export default HousingGroundsManagerPage;
