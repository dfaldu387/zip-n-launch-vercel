import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { PRINT_BRAND_CSS, wrapPrintBody, chunkList } from '@/lib/printBranding';
import logoImage from '@/assets/logo.png';
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ConfirmationDialog } from '@/components/ConfirmationDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/lib/supabaseClient';
import { Search, Download, Printer, ArrowUpDown, ArrowUp, ArrowDown, ClipboardList, ChevronRight, ChevronDown, Mail, Phone, Users, FileText, Loader2, Pencil, Trash2, Check, X, MoreVertical, StickyNote, History, Camera, Maximize2 } from 'lucide-react';
import { getRequestedStallCount, getAssignedStallsForBooking } from '@/lib/stallAssignment';
import { ensureAllRvSpots, getAssignedRvSpotsForBooking } from '@/lib/rvAssignment';
import { computeBookingTotal } from '@/lib/bookingPricing';
import { formatNightDates } from '@/lib/stallNights';
import { getBookingRef, getBookingKind } from '@/lib/bookingRef';
import { AssignedChips, HorseChips } from '@/components/housing/AssignedChips';
import { getSupplyStage, getSupplyLastUpdate, getItemStatus, SUPPLY_STAGES } from '@/lib/supplyStatus';
import { getHorseSlots, healthStatus, describeRequestResult, isRequestable, getRequiredKinds } from '@/lib/horseDocs';
import { useToast } from '@/components/ui/use-toast';
import { requestMatchesRow, statusLabel as groundsStatusLabel } from '@/lib/maintenanceRequests';
import { HorseHealthDocs, HealthBadge, TrailerInfo } from '@/components/housing/HorseHealthDocs';
import { buildHealthDocsPdf, countHealthPapers } from '@/lib/healthDocsPdf';

const fmtMoney = (n) => `$${(Number(n) || 0).toFixed(2)}`;

// EquiPatterns' cut of every online payment (matches stalls-create-checkout /
// stalls-create-invoice edge functions and the Billing disclosure text in the
// Fees tab). Applied only to money actually received — never to the price owed
// on a still-Pending booking, so this sheet never shows money that isn't real yet.
const PLATFORM_FEE_RATE = 0.05;

// ── Phase 1: Master List ──
// A spreadsheet-style roster of everyone who booked (stalls + RV + pre-ordered
// supplies like shavings/hay). Read-only summary with sort / filter, plus two
// paper-ready exports: a CSV (opens in Excel/Sheets — includes contact, dates,
// supplies and horse names) and a printable Stalls & RV worklist with a tick-off
// column. Assignment itself still happens via the per-row "Manage Stalls" dialog.

// How many RV spots a booking asked for (across all rv line items).
const getRvCount = (booking) =>
    (booking?.items || []).reduce((sum, it) => sum + (it.type === 'rv' ? (Number(it.qty) || 0) : 0), 0);

// How many horses the exhibitor is bringing (several shapes across builders).
const getHorseCount = (booking) => {
    if (Number.isFinite(booking?.horseCount)) return booking.horseCount;
    if (Array.isArray(booking?.horseNames)) return booking.horseNames.length;
    return booking?.horseName ? 1 : 0;
};

// The actual horse names (array, comma-string, or single field — normalize to a list).
const getHorseNames = (booking) => {
    if (Array.isArray(booking?.horseNames)) return booking.horseNames.filter(Boolean);
    if (typeof booking?.horseNames === 'string') return booking.horseNames.split(',').map(s => s.trim()).filter(Boolean);
    if (booking?.horseName) return [booking.horseName];
    return [];
};

// Pre-ordered supplies (shavings / hay / feed) — one entry per supply line item.
// item.name already reads like "Shavings × 3"; strip the trailing "× n" so we can
// re-render it consistently as "Shavings ×3" and expose the qty on its own.
// Each item also carries its OWN fulfillment stage (Ordered/Received/Out for
// delivery/Delivered) — Robert: "we might go out and deliver the Shavings, but
// not get to the Hay yet" — pulled the same way the Hay & Shavings tab does.
const getSupplies = (booking) =>
    (booking?.items || [])
        .filter(it => it?.type === 'supply')
        .map(it => {
            const qty = Number(it.qty) || 0;
            const base = String(it.name || '').replace(/\s*×\s*\d+\s*$/, '').trim();
            const { status, stageTimestamps } = getItemStatus(booking, it.refId);
            const stage = SUPPLY_STAGES.find(s => s.key === status) || SUPPLY_STAGES[0];
            const timestamps = Object.values(stageTimestamps || {}).filter(Boolean).sort();
            return {
                name: base || it.name || 'Item',
                qty,
                refId: it.refId,
                // Set when the line was delivered by scanning its QR (who typed their name).
                deliveredBy: status === 'delivered' ? (booking?.itemStatuses?.[it.refId]?.deliveredBy || '') : '',
                stageLabel: stage.label,
                stageColor: stage.color,
                lastUpdated: timestamps.length ? timestamps[timestamps.length - 1] : (booking?.createdAt || null),
            };
        });

// 'YYYY-MM-DD' → 'Jul 3' without pulling in a date library.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (iso) => {
    if (!iso) return '';
    const [y, m, d] = String(iso).split('-').map(Number);
    if (!y || !m || !d) return String(iso);
    return `${MONTHS[m - 1]} ${d}`;
};

// Whole nights between two 'YYYY-MM-DD' dates (UTC math so daylight-saving can't skew it).
// Falls back to the stored night count when a booking has no usable dates.
const countNights = (arrival, departure, fallback) => {
    const toUtc = (iso) => {
        const [y, m, d] = String(iso || '').split('-').map(Number);
        return y && m && d ? Date.UTC(y, m - 1, d) : null;
    };
    const a = toUtc(arrival);
    const b = toUtc(departure);
    if (a != null && b != null && b > a) return Math.round((b - a) / 86400000);
    return Number(fallback) || 0;
};

// ISO timestamp → "Jul 14, 11:08 PM" for the "Booked" line in the detail panel.
const fmtDateTime = (iso) => {
    if (!iso) return '';
    try {
        return new Date(iso).toLocaleString(undefined, {
            month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        });
    } catch {
        return String(iso);
    }
};

// Build one flat row per booking with everything the table + export need.
const buildRow = (booking, barns, extraStallFees, rvWithSpots, docKinds) => {
    const requested = getRequestedStallCount(booking);
    const assigned = getAssignedStallsForBooking(booking, barns);
    const rvSpots = getAssignedRvSpotsForBooking(booking, rvWithSpots);
    const supplies = getSupplies(booking);
    const horseNamesArr = getHorseNames(booking);
    const horseSlots = getHorseSlots(booking, getHorseCount(booking), horseNamesArr);
    const health = healthStatus(horseSlots, docKinds);
    const supplyStage = getSupplyStage(booking);
    // Live-priced, same as the invoice/balance-due figures elsewhere in this
    // page — never the stored totalAmount, which freezes at booking time and
    // goes stale after a fee change (see bookingPricing.js).
    const pricedStalls = assigned.map(s => ({
        ...s,
        pricePerNight: barns.find(b => b.id === s.barnId)?.pricePerNight || 0,
        barnName: barns.find(b => b.id === s.barnId)?.name,
    }));
    const amount = computeBookingTotal(booking, pricedStalls, extraStallFees);
    // Money actually received, not the price owed. A real Stripe payment records
    // its own paidAmount (partial or full); a booking hand-marked Paid without one
    // is treated as paid in full. Anything else (Pending, cancelled, etc.) is $0 —
    // this sheet never counts a payment that hasn't happened yet.
    const paymentStatus = booking.paymentStatus || 'unpaid';
    const isCheck = paymentStatus === 'check';
    const paidAmount = paymentStatus === 'paid' ? (Number(booking.paidAmount) || amount)
        : paymentStatus === 'partial' ? (Number(booking.paidAmount) || 0)
        : isCheck ? (Number(booking.paidAmount) || Number(booking.checkAmount) || 0)
        : 0;
    // Robert (2026-09-23): a check never passes through Stripe, so nothing is
    // taken out of it automatically — the show holds 100% of that money and still
    // owes EquiPatterns the same 5%. It is kept OUT of the Stripe split
    // (platformFee / clubAmount) and tracked as checkFee, to bill the show at the end.
    const platformFee = isCheck ? 0 : paidAmount * PLATFORM_FEE_RATE;
    const clubAmount = isCheck ? 0 : paidAmount - platformFee;
    const checkAmount = isCheck ? paidAmount : 0;
    const checkFee = checkAmount * PLATFORM_FEE_RATE;
    return {
        booking,
        ref: getBookingRef(booking),
        kind: getBookingKind(booking),
        supplyStatus: supplies.length > 0 ? supplyStage.label : '',
        supplyStageKey: supplies.length > 0 ? supplyStage.key : '',
        supplyStageColor: supplyStage.color,
        supplyUpdatedAt: supplies.length > 0 ? getSupplyLastUpdate(booking) : null,
        name: booking.exhibitorName || '—',
        trainer: booking.trainerName || '',
        trainerEmail: booking.trainerEmail || '',
        trainerPhone: booking.trainerPhone || '',
        email: booking.email || '',
        phone: booking.phone || '',
        arrival: booking.arrivalDate || '',
        departure: booking.departureDate || '',
        arrivalLabel: fmtDate(booking.arrivalDate),
        departureLabel: fmtDate(booking.departureDate),
        departureYear: String(booking.departureDate || '').slice(0, 4),
        nights: countNights(booking.arrivalDate, booking.departureDate, booking.nights),
        // One line per stall / RV item: flat vs nightly, how many, and which nights.
        // Old bookings have no nightDates, so a nightly item reads "full stay".
        stayLines: (Array.isArray(booking.items) ? booking.items : [])
            .filter(it => (it.type === 'stall' || it.type === 'rv') && (Number(it.qty) || 0) > 0)
            .map(it => ({
                kind: it.type === 'rv' ? 'RV' : 'Stall',
                name: String(it.name || '').replace(/\s*[×x]\s*\d+\s*$/, ''),
                qty: Number(it.qty) || 0,
                flat: it.feeType === 'flat',
                nightsText: it.feeType === 'flat' ? '' : formatNightDates(it.nightDates),
            })),
        stalls: requested,
        assignedCount: assigned.length,
        stallNumbersArr: assigned.map(s => s.number),
        stallPlaces: assigned.map(s => ({ place: s.barnName || '', number: s.number })),
        stallNumbers: assigned.map(s => s.number).join(', '),
        rv: getRvCount(booking),
        rvAssignedCount: rvSpots.length,
        rvSpotNumbersArr: rvSpots.map(s => s.number),
        rvPlaces: rvSpots.map(s => ({ place: s.areaName || '', number: s.number })),
        rvSpotNumbers: rvSpots.map(s => s.number).join(', '),
        supplies,
        supplyCount: supplies.reduce((n, s) => n + s.qty, 0),
        suppliesStr: supplies.map(s => `${s.name} ×${s.qty}`).join(', '),
        horses: getHorseCount(booking),
        horseNamesArr,
        horseNamesStr: horseNamesArr.join(', '),
        horseSlots,
        health,
        healthSort: health.sort,
        docsRequestedAt: booking.horseDocsRequestedAt || '',
        trailer: booking.trailerInfo || null,
        trailerRequestedAt: booking.trailerInfoRequestedAt || '',
        // Robert: booking status is separate from payment — a paid booking
        // that hasn't been confirmed yet still reads Pending.
        status: booking.status || 'pending',
        amount,
        paidAmount,
        clubAmount,
        platformFee,
        paymentStatus,
        checkNumber: booking.checkNumber || '',
        checkAmount,
        checkFee,
    };
};

// Payment is its own status, separate from the booking status (Robert 2026-09-23):
// Unpaid / Paid by check (typed in by the manager) / Paid (card — only ever set by
// the exhibitor paying the emailed invoice online, never by hand). 'partial' is what
// an online pay-the-difference payment leaves behind; it still displays.
const PAYMENT_LABELS = { unpaid: 'Unpaid', check: 'Paid by check', paid: 'Paid', partial: 'Partial' };
const PAYMENT_STYLES = {
    unpaid: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    check: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    paid: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    partial: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
};

const BOOKING_STATUSES = ['pending', 'confirmed', 'cancelled', 'checked_in', 'checked_out'];

const STATUS_STYLES = {
    pending: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    confirmed: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
    cancelled: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    checked_in: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
    checked_out: 'bg-slate-500/15 text-slate-700 dark:text-slate-300',
};

// A generation timestamp for every export, so a printed/emailed copy is traceable.
// `human` reads like "Jul 7, 2026, 12:25 PM"; `file` is filename-safe "2026-07-07_1225".
const exportStamp = () => {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const human = d.toLocaleString(undefined, {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
    const file = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
    return { human, file };
};

const COLUMNS = [
    { key: 'name', label: 'Exhibitor', align: 'left' },
    { key: 'trainer', label: 'Trainer / Group', align: 'left' },
    { key: 'stalls', label: 'Stalls', align: 'center' },
    { key: 'assignedCount', label: 'Assigned', align: 'center' },
    { key: 'rv', label: 'RV', align: 'center' },
    { key: 'suppliesStr', label: 'Supplies', align: 'left' },
    { key: 'horses', label: 'Horses', align: 'center' },
    { key: 'healthSort', label: 'Health Documents', align: 'center' },
    { key: 'status', label: 'Status', align: 'left' },
    { key: 'paymentStatus', label: 'Payment', align: 'left' },
    { key: 'amount', label: 'Amount', align: 'right' },
    { key: 'paidAmount', label: 'Paid', align: 'right' },
];

const LOG_PREVIEW_COUNT = 5;

// Same customer = same email AND same exhibitor name ('' when no email).
const customerKey = (row) => {
    const email = (row.email || '').trim().toLowerCase();
    return email ? `${email}|${(row.name || '').trim().toLowerCase()}` : '';
};

// Robert: "each order this customer makes would have its own supply fulfillment
// box... we don't want to start mixing their orders together." One box per
// order (pre-order or at-show), titled with its type, order number and date.
// Read-only here — statuses are changed on the Hay & Shavings tab.
// Photos the driver took on the delivery page (QR). Stored privately; each opens
// through a short-lived signed link. The booking keeps only the file names — the
// folder holds the delivery secret — so the path is rebuilt here from the show's
// secrets map.
const DeliveryPhotosDialog = ({ open, onClose, photos, showId, bookingId, secret }) => {
    const [urls, setUrls] = useState({});
    const [error, setError] = useState('');
    React.useEffect(() => {
        if (!open) return;
        let cancelled = false;
        (async () => {
            setError('');
            const next = {};
            for (const ph of photos) {
                const { data, error: err } = await supabase.storage
                    .from('delivery-photos')
                    .createSignedUrl(`${showId}/${bookingId}/${secret}/${ph.file}`, 3600);
                if (err) { if (!cancelled) setError('Could not open some photos.'); continue; }
                next[ph.file] = data?.signedUrl;
            }
            if (!cancelled) setUrls(next);
        })();
        return () => { cancelled = true; };
    }, [open, photos, showId, bookingId, secret]);

    return (
        <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
            <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader><DialogTitle>Delivery photos</DialogTitle></DialogHeader>
                {error && <p className="text-sm text-rose-600">{error}</p>}
                <div className="grid gap-4 sm:grid-cols-2">
                    {photos.map(ph => (
                        <figure key={ph.file} className="space-y-1">
                            {urls[ph.file]
                                ? <a href={urls[ph.file]} target="_blank" rel="noopener noreferrer"><img src={urls[ph.file]} alt="Delivery" className="w-full rounded-md border" /></a>
                                : <div className="h-40 rounded-md border flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>}
                            <figcaption className="text-xs text-muted-foreground">{ph.by} · {fmtDateTime(ph.at)}</figcaption>
                        </figure>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    );
};

const SupplyFulfillmentBox = ({ row, isCurrent, showTitle, showId, deliverySecret }) => {
    const atShow = row.booking.orderType === 'live-supply';
    const photos = Array.isArray(row.booking.deliveryPhotos) ? row.booking.deliveryPhotos : [];
    const [photosOpen, setPhotosOpen] = useState(false);
    return (
        <div className={cn('rounded-md border overflow-hidden', isCurrent && showTitle && 'border-primary/40')}>
            {showTitle && (
                <div className="flex items-center gap-2 flex-wrap px-2 py-1 bg-muted/40 border-b text-[11px]">
                    <Badge variant="outline" className={cn('text-[9px] font-normal', atShow ? 'border-amber-400 text-amber-600' : 'border-sky-400 text-sky-600')}>
                        {atShow ? 'At-show order' : 'Pre-order'}
                    </Badge>
                    <span className="font-mono text-muted-foreground">#{row.ref}</span>
                    {row.booking.createdAt && <span className="text-muted-foreground">{fmtDateTime(row.booking.createdAt)}</span>}
                    {photos.length > 0 && deliverySecret && (
                        <button
                            type="button"
                            onClick={() => setPhotosOpen(true)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                        >
                            <Camera className="h-3 w-3" /> View photos ({photos.length})
                        </button>
                    )}
                    {isCurrent && <span className="ml-auto text-[10px] font-medium text-primary">This booking</span>}
                </div>
            )}
            {photos.length > 0 && deliverySecret && (
                <DeliveryPhotosDialog
                    open={photosOpen}
                    onClose={() => setPhotosOpen(false)}
                    photos={photos}
                    showId={showId}
                    bookingId={row.booking.id}
                    secret={deliverySecret}
                />
            )}
            <table className="w-full text-xs">
                <thead>
                    <tr className="bg-muted/50 text-muted-foreground">
                        <th className="px-2 py-1 text-left font-medium">Item</th>
                        <th className="px-2 py-1 text-center font-medium">Qty</th>
                        <th className="px-2 py-1 text-left font-medium">Status</th>
                        <th className="px-2 py-1 text-left font-medium">Last Updated</th>
                    </tr>
                </thead>
                <tbody>
                    {row.supplies.map((s, i) => (
                        <tr key={i} className="border-t">
                            <td className="px-2 py-1">
                                <span>{s.name}</span>
                                {!showTitle && (
                                    atShow
                                        ? <Badge variant="outline" className="ml-2 text-[9px] font-normal border-amber-400 text-amber-600">At show</Badge>
                                        : <Badge variant="outline" className="ml-2 text-[9px] font-normal border-sky-400 text-sky-600">Pre-order</Badge>
                                )}
                            </td>
                            <td className="px-2 py-1 text-center tabular-nums">{s.qty}</td>
                            <td className="px-2 py-1">
                                <Badge className={cn(s.stageColor, 'text-white text-[10px]')}>{s.stageLabel}</Badge>
                                {s.deliveredBy && <p className="text-[10px] text-muted-foreground mt-0.5">by {s.deliveredBy}</p>}
                            </td>
                            <td className="px-2 py-1 text-muted-foreground">
                                {s.lastUpdated ? fmtDateTime(s.lastUpdated) : '—'}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

const escHtml = (v) => String(v ?? '').replace(/[&<>"]/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// One order on one clean page (Robert 2026-12-14): opens the browser's print dialog,
// where "Save as PDF" gives the file. Portrait; the activity log is optional.
const printOrderPdf = ({ r, showName, docKinds, includeLog, logEntries, balanceDue }) => {
    const e = escHtml;
    const { human } = exportStamp();
    const kinds = docKinds || [];
    const line = (label, value) => value ? `<tr><th>${e(label)}</th><td>${value}</td></tr>` : '';
    const stay = (r.arrivalLabel || r.departureLabel)
        ? `${e(r.arrivalLabel || '?')} – ${e(r.departureLabel || '?')}${r.departureYear ? `, ${e(r.departureYear)}` : ''}${r.nights > 0 ? ` (${r.nights} night${r.nights === 1 ? '' : 's'})` : ''}`
        : '';
    const horsesHtml = r.horseSlots.length
        ? `<table class="grid"><thead><tr><th>#</th><th>Horse</th>${kinds.map(k => `<th>${e(k.label)}</th>`).join('')}</tr></thead><tbody>${
            r.horseSlots.map((s, i) => `<tr><td>${i + 1}</td><td>${e(s.name || '—')}</td>${
                kinds.map(k => `<td>${s[k.key] ? `Received${s[k.key].uploadedAt ? `<br><span class="muted">${e(fmtDateTime(s[k.key].uploadedAt))}</span>` : ''}` : '<span class="bad">Missing</span>'}</td>`).join('')}</tr>`).join('')
        }</tbody></table>`
        : '<p class="muted">No horses listed</p>';
    const suppliesHtml = r.supplies.length
        ? `<ul>${r.supplies.map(s => `<li>${e(s.name)} × ${e(s.qty)}</li>`).join('')}</ul>${r.supplyStatus ? `<p class="muted">Status: ${e(r.supplyStatus)}</p>` : ''}`
        : '<p class="muted">No supplies ordered</p>';
    const stayLinesHtml = r.stayLines.length
        ? `<ul>${r.stayLines.map(l => `<li>${e(l.qty)} × ${e(l.name)} — ${e(l.flat ? 'Flat, full stay' : l.nightsText ? `Nights: ${l.nightsText}` : 'Nightly, full stay')}</li>`).join('')}</ul>`
        : '';
    const logHtml = includeLog
        ? `<div class="logpage"><p class="sub">${e(showName)}</p><h1>${e(r.name)} <span class="muted">#${e(r.ref)}</span> — Activity Log</h1>${logEntries.length
            ? `<table class="grid log"><tbody>${logEntries.map(x => `<tr><td class="nw">${e(fmtDateTime(x.at))}</td><td>${e(x.message)}</td></tr>`).join('')}</tbody></table>`
            : '<p class="muted">No activity recorded</p>'}</div>`
        : '';
    const html = `<!doctype html><html><head><title>${e(showName)} — ${e(r.name)} #${e(r.ref)}</title>
        <style>
            *{box-sizing:border-box}
            @page{size:portrait;margin:14mm}
            body{font-family:system-ui,Arial,sans-serif;color:#111;font-size:12.5px;margin:0}
            .hdr{display:flex;align-items:center;gap:12px;margin-bottom:4px}
            .hdr img{height:40px;width:auto;max-width:150px;object-fit:contain}
            .logpage{break-before:page;page-break-before:always}
            h1{font-size:20px;margin:0 0 3px}
            h2{font-size:13px;margin:10px 0 5px;padding-bottom:3px;border-bottom:1px solid #ccc;text-transform:uppercase;letter-spacing:.03em}
            .sub{color:#666;font-size:13px;margin:0 0 3px}
            .muted{color:#666;font-size:13px;margin:2px 0}
            .bad{color:#b91c1c;font-weight:600}
            .cols{display:grid;grid-template-columns:1fr 1fr;gap:0 24px}
            table{border-collapse:collapse;width:100%}
            table.kv th{text-align:left;font-weight:600;color:#555;width:34%;padding:3px 8px 3px 0;vertical-align:top}
            table.kv td{padding:3px 0}
            table.grid{font-size:12px}
            table.grid th,table.grid td{border:1px solid #ccc;padding:3px 6px;text-align:left}
            table.grid th{background:#f3f4f6}
            td.nw{white-space:nowrap;width:1%}
            ul{margin:2px 0;padding-left:18px}
            section{break-inside:avoid}
            table.log{font-size:11px}
            table.log td{padding:2px 6px}
            ${PRINT_BRAND_CSS}
        </style></head><body>
        ${wrapPrintBody(`
        <div class="hdr"><img src="${new URL(logoImage, window.location.origin).href}" alt="EquiPatterns" />
        <div><p class="sub">${e(showName)} — Order details</p>
        <h1>${e(r.name)} <span class="muted">#${e(r.ref)}</span></h1>
        <p class="sub">Generated ${e(human)}</p></div></div>
        <div class="cols">
            <section><h2>Contact</h2><table class="kv">
                ${line('Exhibitor', e(r.name))}${line('Email', e(r.email))}${line('Phone', e(r.phone))}
                ${line('Trainer / Group', e(r.trainer))}${line('Trainer email', e(r.trainerEmail))}${line('Trainer phone', e(r.trainerPhone))}
            </table></section>
            <section><h2>Status &amp; Payment</h2><table class="kv">
                ${line('Booking', e(String(r.status).replace('_', ' ')))}
                ${line('Payment', e(PAYMENT_LABELS[r.paymentStatus] || r.paymentStatus))}
                ${r.paymentStatus === 'check' && r.checkNumber ? line('Check #', e(r.checkNumber)) : ''}
                ${line('Amount', e(fmtMoney(r.amount)))}${line('Paid', e(fmtMoney(r.paidAmount)))}${line('Balance due', e(fmtMoney(balanceDue)))}
                ${line('Stay', stay)}
                ${line('Booked', r.booking.createdAt ? e(fmtDateTime(r.booking.createdAt)) : '')}
            </table></section>
        </div>
        <div class="cols">
            <section><h2>Stalls (${r.assignedCount}${r.stalls ? ` of ${r.stalls}` : ''})</h2>
                <p>${r.stallNumbers ? chunkList(r.stallNumbers).map(e).join('<br>') : '<span class="muted">Unassigned</span>'}</p></section>
            <section><h2>RV${r.rv > 0 ? ` (${r.rvAssignedCount} of ${r.rv})` : ''}</h2>
                <p>${r.rv > 0 ? (r.rvSpotNumbers ? chunkList(r.rvSpotNumbers).map(e).join('<br>') : '<span class="muted">Unassigned</span>') : '<span class="muted">No RV booked</span>'}</p></section>
        </div>
        ${r.trailer && (r.trailer.licensePlate || r.trailer.trailerType) ? `<section><h2>Trailer</h2><p>${e([r.trailer.licensePlate && `Plate ${r.trailer.licensePlate}`, r.trailer.trailerType].filter(Boolean).join(' · '))}${r.trailer.updatedAt ? ` <span class="muted">(received ${e(fmtDateTime(r.trailer.updatedAt))})</span>` : ''}</p></section>` : ''}
        <div class="cols">
        <section><h2>Booked Stalls &amp; RV — Nights</h2>${stayLinesHtml || '<p class="muted">None</p>'}</section>
        <section><h2>Supplies</h2>${suppliesHtml}</section>
        </div>
        <section><h2>Horses (${r.horses}) &amp; Health Documents</h2>${horsesHtml}</section>
        <section><h2>Notes</h2><p style="white-space:pre-wrap">${r.booking.notes ? e(r.booking.notes) : '<span class="muted">No notes</span>'}</p></section>
        ${logHtml}
        `)}
        </body></html>`;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(html);
    w.document.close();
    w.focus();
    // Wait for the logo so it is in the printout.
    const img = w.document.images[0];
    let done = false;
    const go = () => { if (done) return; done = true; w.print(); };
    if (img && !img.complete) { img.onload = go; img.onerror = go; setTimeout(go, 3000); } else go();
};

// One row (collapsed + expandable detail) — its own component so Edit/Delete
// can hold local draft/confirm state without re-rendering the whole table.
const MasterListRow = ({
    r, isOpen, onToggleExpand, showName = 'Show', onHealthPdf, healthBusy = false, farmOrderCount = 1, supplyOrders = [], groundsRequests = [], showId, deliverySecrets = {},
    horseDocSecrets = {}, onEnsureHorseDocSecret, onRequestHorseDocs, onUpdateFields, docKinds,
    onUpdateField, onRecordPayment, onStatusChange, onRemove, onDownloadInvoice, onEmailInvoice, invoicingId, onLogActivity,
}) => {
    const booking = r.booking;
    // This booking's own supplies first guaranteed present; other orders by the
    // same customer follow (pre-orders, then at-show, oldest first).
    // Activity Log: newest first; bookings from before the log existed still get a
    // sensible first line, synthesized from when they were booked.
    const [logExpanded, setLogExpanded] = useState(false);
    // Full-screen order view (Robert 2026-12-14) + its print option.
    const [fullOpen, setFullOpen] = useState(false);
    const [includeLog, setIncludeLog] = useState(false);
    useEffect(() => {
        if (!fullOpen) return undefined;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const onKey = (e) => {
            if (e.key !== 'Escape') return;
            // Esc belongs to an open dialog / menu first; only close the screen when none is open.
            if (document.querySelector('[role="dialog"],[role="alertdialog"],[role="listbox"],[role="menu"]')) return;
            setFullOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => { document.body.style.overflow = prevOverflow; window.removeEventListener('keydown', onKey); };
    }, [fullOpen]);
    const logEntries = booking.activityLog?.length
        ? [...booking.activityLog].reverse()
        : (booking.createdAt ? [{ at: booking.createdAt, message: 'Booking created' }] : []);
    const fulfillmentOrders = supplyOrders.some(o => o.booking.id === booking.id) ? supplyOrders : [r, ...supplyOrders];
    const partial = r.assignedCount > 0 && r.assignedCount < r.stalls;
    const extraStalls = Math.max(r.assignedCount - r.horses, 0);
    const balanceDue = Math.max(0, r.amount - r.paidAmount);

    // Editing is explicit and two-step, same pattern as the old Bookings tab:
    // press Edit → change fields → Save (or Cancel to discard nothing happens
    // until then). Delete needs a second click to confirm.
    const [isEditing, setIsEditing] = useState(false);
    const [draft, setDraft] = useState(null);
    const [payError, setPayError] = useState('');
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    // A card/online payment is money Stripe already collected — setting it back to
    // Unpaid here doesn't refund anything, it only erases THIS APP'S OWN RECORD that
    // the exhibitor paid. The payment dropdown already blocks picking "Paid (online)"
    // by hand, but switching AWAY from it to Unpaid was a single click with no
    // warning. Ask first, same two-step pattern as Delete.
    const [confirmUnpaidOnline, setConfirmUnpaidOnline] = useState(false);

    // Notes have their own Edit button, separate from the booking-fields
    // edit above — Robert's mockup treats them as their own block, and they
    // save on their own without touching status/payment.
    const [isEditingNotes, setIsEditingNotes] = useState(false);
    const [notesDraft, setNotesDraft] = useState('');
    const startEditNotes = () => {
        setNotesDraft(booking.notes || '');
        setIsEditingNotes(true);
        if (!isOpen && !fullOpen) onToggleExpand();
    };
    const saveNotes = () => {
        if (notesDraft !== (booking.notes || '')) onUpdateField(booking.id, 'notes', notesDraft);
        setIsEditingNotes(false);
    };
    const cancelEditNotes = () => setIsEditingNotes(false);

    const startEdit = () => {
        setDraft({
            exhibitorName: booking.exhibitorName || '',
            trainerName: booking.trainerName || '',
            status: booking.status || 'pending',
            paymentStatus: booking.paymentStatus || 'unpaid',
            checkNumber: booking.checkNumber || '',
            checkAmount: r.paymentStatus === 'check' ? r.paidAmount : '',
        });
        setPayError('');
        setConfirmDelete(false);
        setIsEditing(true);
        if (!isOpen && !fullOpen) onToggleExpand();
    };
    const cancelEdit = () => { setDraft(null); setIsEditing(false); setPayError(''); };
    const saveEdit = () => {
        if (!draft) { setIsEditing(false); return; }
        const currentPay = booking.paymentStatus || 'unpaid';
        // Paid by check needs both the check number and the amount — that's what
        // the show is billed from at the end, so neither may be left blank.
        const checkAmountNum = Number(draft.checkAmount) || 0;
        const checkNumberTrim = String(draft.checkNumber || '').trim();
        if (draft.paymentStatus === 'check' && (!checkNumberTrim || checkAmountNum <= 0)) {
            setPayError('Enter the check number and the amount paid.');
            return;
        }
        // Switching a real online payment back to Unpaid erases that payment record —
        // confirm first instead of silently applying it.
        if (draft.paymentStatus === 'unpaid' && (currentPay === 'paid' || currentPay === 'partial')) {
            setConfirmUnpaidOnline(true);
            return;
        }
        commitSaveEdit();
    };

    // The actual save — runs immediately for every other edit, and after
    // confirmation for the one dangerous case above.
    const commitSaveEdit = () => {
        if (!draft) { setIsEditing(false); return; }
        const currentPay = booking.paymentStatus || 'unpaid';
        const checkAmountNum = Number(draft.checkAmount) || 0;
        const checkNumberTrim = String(draft.checkNumber || '').trim();
        const checkChanged = draft.paymentStatus === 'check'
            && (currentPay !== 'check'
                || checkAmountNum !== r.paidAmount
                || checkNumberTrim !== (booking.checkNumber || ''));
        if (checkChanged) {
            const now = new Date().toISOString();
            onRecordPayment?.(booking.id, {
                paymentStatus: 'check',
                checkNumber: checkNumberTrim,
                checkAmount: checkAmountNum,
                paidAmount: checkAmountNum,
                paidAt: now,
                checkRecordedAt: booking.checkRecordedAt || now,
            }, `Payment: paid by check #${checkNumberTrim} — ${fmtMoney(checkAmountNum)}`);
        } else if (draft.paymentStatus === 'unpaid' && currentPay !== 'unpaid') {
            onRecordPayment?.(booking.id, {
                paymentStatus: 'unpaid', paidAmount: 0, paidAt: null,
                checkNumber: '', checkAmount: 0, checkRecordedAt: null,
            }, `Payment reset to Unpaid (was ${(PAYMENT_LABELS[currentPay] || currentPay).toLowerCase()})`);
        }
        // Status gets its own dedicated log line (via onStatusChange), so it's
        // left out of this summary to avoid saying the same thing twice.
        const changedLabels = [];
        if (draft.exhibitorName !== (booking.exhibitorName || '')) {
            onUpdateField(booking.id, 'exhibitorName', draft.exhibitorName);
            changedLabels.push('exhibitor');
        }
        if (draft.trainerName !== (booking.trainerName || '')) {
            onUpdateField(booking.id, 'trainerName', draft.trainerName);
            changedLabels.push('trainer/group');
        }
        if (draft.status !== (booking.status || 'pending')) onStatusChange?.(booking.id, draft.status);
        // Payment changes are saved (and logged) on their own above, at once.
        if (changedLabels.length) onLogActivity?.(booking.id, `Updated: ${changedLabels.join(', ')}`);
        setDraft(null);
        setIsEditing(false);
        setConfirmUnpaidOnline(false);
    };
    const setDraftField = (field, value) => setDraft(d => ({ ...d, [field]: value }));

    const confirmDeleteBooking = async () => {
        setDeleting(true);
        try { await onRemove?.(booking.id); } finally { setDeleting(false); setConfirmDelete(false); }
    };

    const isEmailing = invoicingId === booking.id;

    // The order detail is built once and shown twice: in the drop-down under the row and
    // in the full-screen view (Robert 2026-12-14), so the two can never drift apart.
    const renderDetail = (full) => (
                        <div className={cn('space-y-2.5', full && 'text-sm pt-3')}>
                            {/* Sticky identity bar — stays under the table header while the detail scrolls,
                                so you always see whose booking this is (Robert 2026-09-24). */}
                            <div className={cn('sticky z-[5] -mx-4 px-4 py-2 bg-background border-y flex flex-wrap items-center gap-x-3 gap-y-1.5', full ? 'top-0' : 'top-[37px]')}>
                                <Users className="h-4 w-4 text-primary shrink-0" />
                                <span className="text-sm font-semibold">{r.name}</span>
                                <span className="text-[11px] font-mono text-muted-foreground">#{r.ref}</span>
                                <Badge className={cn('text-[10px] capitalize', STATUS_STYLES[r.status] || '')}>{r.status.replace('_', ' ')}</Badge>
                                {r.trainer && <span className="text-muted-foreground">Trainer: <span className="text-foreground">{r.trainer}</span></span>}
                                <span className="text-muted-foreground hidden lg:inline">
                                    {[r.booking.createdAt ? `Booked: ${fmtDateTime(r.booking.createdAt)}` : '',
                                      r.booking.source ? `Source: ${r.booking.source}` : ''].filter(Boolean).join(' · ')}
                                </span>
                                <div className="flex-1" />
                                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => onDownloadInvoice?.(booking)}>
                                    <FileText className="h-3.5 w-3.5 mr-1" /> Invoice
                                </Button>
                                {balanceDue > 0 && booking.email && (
                                    <Button variant="outline" size="sm" className="h-7 text-xs" disabled={isEmailing} onClick={() => onEmailInvoice?.(booking)}>
                                        {isEmailing ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Mail className="h-3.5 w-3.5 mr-1" />}
                                        Email Invoice
                                    </Button>
                                )}
                                <Button variant="outline" size="sm" className="h-7 text-xs" disabled={isEditing} onClick={startEdit}>
                                    <Pencil className="h-3.5 w-3.5 mr-1" /> Edit
                                </Button>
                                <Button variant="outline" size="sm" className="h-7 text-xs text-rose-600 border-rose-300 hover:text-rose-600 hover:bg-rose-500/10" onClick={() => setConfirmDelete(true)}>
                                    <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                                </Button>
                            </div>

                            {/* Edit form — Exhibitor / Trainer / Status / Payment / Paid amount */}
                            {isEditing && draft && (
                                <div className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-900/10 p-2.5 space-y-2">
                                    <div className="grid gap-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6">
                                        <div>
                                            <p className="font-medium text-muted-foreground mb-1">Exhibitor</p>
                                            <Input value={draft.exhibitorName} onChange={(e) => setDraftField('exhibitorName', e.target.value)} className="h-7 text-xs" />
                                        </div>
                                        <div>
                                            <p className="font-medium text-muted-foreground mb-1">Trainer / Group</p>
                                            <Input value={draft.trainerName} onChange={(e) => setDraftField('trainerName', e.target.value)} className="h-7 text-xs" />
                                        </div>
                                        <div>
                                            <p className="font-medium text-muted-foreground mb-1">Status</p>
                                            <Select value={draft.status} onValueChange={(v) => setDraftField('status', v)}>
                                                <SelectTrigger className="h-7 text-xs capitalize"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    {BOOKING_STATUSES.map(s => (
                                                        <SelectItem key={s} value={s} className="text-xs capitalize">{s.replace('_', ' ')}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div>
                                            <p className="font-medium text-muted-foreground mb-1">Payment</p>
                                            <Select value={draft.paymentStatus} onValueChange={(v) => { setDraftField('paymentStatus', v); setPayError(''); }}>
                                                <SelectTrigger className="h-7 text-xs"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="unpaid" className="text-xs">Unpaid</SelectItem>
                                                    <SelectItem value="check" className="text-xs">Paid by check</SelectItem>
                                                    {/* Card payments come only from the exhibitor paying the
                                                        emailed invoice online — shown when already set, never pickable. */}
                                                    {(booking.paymentStatus === 'paid') && (
                                                        <SelectItem value="paid" disabled className="text-xs">Paid (online)</SelectItem>
                                                    )}
                                                    {(booking.paymentStatus === 'partial') && (
                                                        <SelectItem value="partial" disabled className="text-xs">Partial (online)</SelectItem>
                                                    )}
                                                </SelectContent>
                                            </Select>
                                            {draft.paymentStatus !== 'check' && (
                                                <p className="text-[10px] text-muted-foreground mt-1">
                                                    “Paid” is set automatically when the exhibitor pays the emailed invoice online.
                                                </p>
                                            )}
                                        </div>
                                        {draft.paymentStatus === 'check' && (
                                            <>
                                                <div>
                                                    <p className="font-medium text-muted-foreground mb-1">Check number</p>
                                                    <Input
                                                        value={draft.checkNumber}
                                                        onChange={(e) => { setDraftField('checkNumber', e.target.value); setPayError(''); }}
                                                        placeholder="e.g. 1042"
                                                        className="h-7 text-xs"
                                                    />
                                                </div>
                                                <div>
                                                    <p className="font-medium text-muted-foreground mb-1">Amount paid</p>
                                                    <Input
                                                        type="number" min="0" step="0.01"
                                                        value={draft.checkAmount}
                                                        onChange={(e) => { setDraftField('checkAmount', e.target.value); setPayError(''); }}
                                                        placeholder="0.00"
                                                        className="h-7 text-xs"
                                                    />
                                                </div>
                                            </>
                                        )}
                                    </div>
                                    {payError && <p className="text-rose-600 text-[11px]">{payError}</p>}
                                    <div className="flex items-center gap-1.5 pt-0.5">
                                        <Button size="sm" className="h-7 text-xs" onClick={saveEdit}>
                                            <Check className="h-3.5 w-3.5 mr-1" /> Save
                                        </Button>
                                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={cancelEdit}>
                                            <X className="h-3.5 w-3.5 mr-1" /> Cancel
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {/* Vertical, labelled columns (Robert 2026-09-24): every block reads
                                top-to-bottom under its own heading, like the Status/Payment columns. */}
                            <div className={cn('grid gap-x-4 gap-y-3 grid-cols-2 md:grid-cols-4', !full && 'xl:grid-cols-[1.4fr_1.4fr_0.9fr_2.2fr_1fr_0.8fr_0.8fr_1.2fr]', full && 'gap-y-5')}>
                                <div className="space-y-1 min-w-0">
                                    <p className="font-semibold text-foreground">Contact Information</p>
                                    <p className="inline-flex items-center gap-1.5"><Users className="h-3 w-3 text-muted-foreground shrink-0" /> {r.name}</p>
                                    {r.email ? <p className="flex items-start gap-1.5 break-words min-w-0"><Mail className="h-3 w-3 mt-0.5 text-muted-foreground shrink-0" /> {r.email}</p> : null}
                                    {r.phone ? <p className="flex items-center gap-1.5"><Phone className="h-3 w-3 text-muted-foreground shrink-0" /> {r.phone}</p> : null}
                                    {!r.email && !r.phone && <p className="italic text-muted-foreground">No contact on file</p>}
                                </div>

                                <div className="space-y-1 min-w-0">
                                    <p className="font-semibold text-foreground">Trainer / Group</p>
                                    {(r.trainer || r.trainerEmail || r.trainerPhone) ? (
                                        <>
                                            <p className="inline-flex items-center gap-1.5"><Users className="h-3 w-3 text-muted-foreground shrink-0" /> {r.trainer || '—'}</p>
                                            {r.trainerEmail ? <p className="flex items-start gap-1.5 break-words min-w-0"><Mail className="h-3 w-3 mt-0.5 text-muted-foreground shrink-0" /> {r.trainerEmail}</p> : null}
                                            {r.trainerPhone ? <p className="flex items-center gap-1.5"><Phone className="h-3 w-3 text-muted-foreground shrink-0" /> {r.trainerPhone}</p> : null}
                                        </>
                                    ) : <p className="italic text-muted-foreground">None listed</p>}
                                </div>

                                <div className="space-y-1 min-w-0">
                                    <p className="font-semibold text-foreground">Horses ({r.horses})</p>
                                    {r.horseNamesArr.length > 6
                                        ? <div className="flex flex-wrap items-center gap-1"><HorseChips names={r.horseNamesArr} owner={r.name} chipClassName="text-[11px]" /></div>
                                    : r.horseNamesArr.length
                                        ? <ol className="space-y-0.5">
                                            {r.horseNamesArr.map((h, i) => <li key={i}>{i + 1}. {h}</li>)}
                                        </ol>
                                        : <p className="italic text-muted-foreground">None listed</p>}
                                </div>

                                <div className="space-y-1 min-w-0 col-span-2 md:col-span-2 xl:col-span-1">
                                    <p className="font-semibold text-foreground">Health Documents</p>
                                    <HorseHealthDocs
                                        slots={r.horseSlots}
                                        kinds={docKinds}
                                        showId={showId}
                                        bookingId={booking.id}
                                        horseDocs={booking.horseDocs}
                                        secret={horseDocSecrets?.[booking.id]}
                                        onEnsureSecret={onEnsureHorseDocSecret ? () => onEnsureHorseDocSecret(booking.id) : null}
                                        onRequest={onRequestHorseDocs ? () => onRequestHorseDocs([booking.id]) : null}
                                        onRequestKind={onRequestHorseDocs ? (kind) => onRequestHorseDocs([booking.id], kind === 'health' ? undefined : kind) : null}
                                        trailerSlot={<TrailerInfo
                                            trailer={r.trailer}
                                            onSave={(info) => onUpdateField?.(booking.id, 'trailerInfo', info)}
                                            onLog={(msg) => onLogActivity?.(booking.id, msg)}
                                        />}
                                        trailerComplete={!!(r.trailer?.licensePlate && r.trailer?.trailerType)}
                                        trailerRequestedAt={r.trailerRequestedAt}
                                        canEmail={!!r.email}
                                        requestedAt={r.docsRequestedAt}
                                        onChange={(next) => onUpdateField?.(booking.id, 'horseDocs', next)}
                                        onLog={(msg) => onLogActivity?.(booking.id, msg)}
                                        onEditHorses={onUpdateFields ? (patch, msg) => onUpdateFields(booking.id, { ...patch, _activityMessage: msg }) : null}
                                    />
                                </div>

                                <div className="space-y-1 min-w-0">
                                    <p className="font-semibold text-foreground">Stalls ({r.assignedCount}{r.stalls ? ` of ${r.stalls}` : ''})</p>
                                    <div className="flex flex-wrap gap-1">
                                        {r.stallNumbersArr.length
                                            ? <AssignedChips numbers={r.stallNumbersArr} places={r.stallPlaces} color="bg-emerald-600" noun="Stalls" owner={r.name} />
                                            : <span className="italic text-muted-foreground">Unassigned</span>}
                                    </div>
                                    <p className="text-muted-foreground">
                                        Extra beyond horses:{' '}
                                        <span className={cn('font-semibold', extraStalls > 0 ? 'text-amber-600' : 'text-muted-foreground')}>
                                            {extraStalls > 0 ? `+${extraStalls}` : '0'}
                                        </span>
                                    </p>
                                </div>

                                <div className="space-y-1 min-w-0">
                                    <p className="font-semibold text-foreground">RV{r.rv > 0 ? ` (${r.rvAssignedCount} of ${r.rv})` : ''}</p>
                                    {r.rv > 0 ? (
                                        <div className="flex flex-wrap gap-1">
                                            {r.rvSpotNumbersArr.length
                                                ? <AssignedChips numbers={r.rvSpotNumbersArr} places={r.rvPlaces} color="bg-violet-600" noun="RV" owner={r.name} />
                                                : <span className="italic text-muted-foreground">Unassigned</span>}
                                        </div>
                                    ) : <p className="italic text-muted-foreground">No RV booked</p>}
                                </div>

                                {/* Stay details — when they move in and out. */}
                                <div className="space-y-1 min-w-0">
                                    <p className="font-semibold text-foreground">Stay Details</p>
                                    {(r.arrivalLabel || r.departureLabel) ? (
                                        <>
                                            <p><span className="text-muted-foreground">In:</span> {r.arrivalLabel || '?'}</p>
                                            <p><span className="text-muted-foreground">Out:</span> {r.departureLabel || '?'}{r.departureYear ? `, ${r.departureYear}` : ''}</p>
                                        </>
                                    ) : <p className="italic text-muted-foreground">No dates on file</p>}
                                    {r.nights > 0 && <p className="text-muted-foreground">{r.nights} night{r.nights === 1 ? '' : 's'}</p>}
                                </div>

                                <div className="space-y-1 min-w-0">
                                    <p className="font-semibold text-foreground">Status &amp; Payment</p>
                                    <p className="flex items-center gap-1.5">
                                        <span className="text-muted-foreground">Booking:</span>
                                        <Badge className={cn('text-[10px] capitalize', STATUS_STYLES[r.status] || '')}>{r.status.replace('_', ' ')}</Badge>
                                    </p>
                                    <p className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-muted-foreground">Payment:</span>
                                        <Badge className={cn('text-[10px] whitespace-nowrap', PAYMENT_STYLES[r.paymentStatus] || PAYMENT_STYLES.unpaid)}>
                                            {PAYMENT_LABELS[r.paymentStatus] || r.paymentStatus}
                                        </Badge>
                                    </p>
                                    {r.paymentStatus === 'check' && r.checkNumber && (
                                        <p className="text-muted-foreground">Check #{r.checkNumber}</p>
                                    )}
                                    <p><span className="text-muted-foreground">Amount:</span> <span className="font-semibold">{fmtMoney(r.amount)}</span></p>
                                    <p><span className="text-muted-foreground">Paid:</span> <span className={cn('font-semibold', r.paidAmount > 0 && 'text-emerald-700 dark:text-emerald-400')}>{fmtMoney(r.paidAmount)}</span></p>
                                    <p className={cn('font-semibold', balanceDue > 0 ? 'text-amber-600' : 'text-muted-foreground')}>
                                        Balance Due: {fmtMoney(balanceDue)}
                                    </p>
                                    {r.paidAmount > 0 && (
                                        r.paymentStatus === 'check' ? (
                                            <p className="text-[10px] text-muted-foreground">Platform fee owed by show (5%): {fmtMoney(r.checkFee)}</p>
                                        ) : (
                                            <p className="text-[10px] text-muted-foreground">Club gets (95%): {fmtMoney(r.clubAmount)} · Platform fee (5%): {fmtMoney(r.platformFee)}</p>
                                        )
                                    )}
                                </div>
                            </div>

                            {/* What was booked and for which nights — full width so it reads on one line each. */}
                            {r.stayLines.length > 0 && (
                                <div className="rounded-md border bg-background/60 p-2.5 space-y-1">
                                    <p className="font-semibold text-foreground">Booked Stalls &amp; RV — Nights</p>
                                    {r.stayLines.map((l, i) => (
                                        <p key={i} className="flex flex-wrap items-center gap-x-2">
                                            <span className="font-medium">{l.qty} × {l.name}</span>
                                            <Badge variant="secondary" className="text-[10px]">
                                                {l.flat ? 'Flat · full stay' : l.nightsText ? `Nights: ${l.nightsText}` : 'Nightly · full stay'}
                                            </Badge>
                                        </p>
                                    ))}
                                </div>
                            )}

                            {/* Grounds requests for this stall (Housing -> Grounds Maintenance). Its own
                                fulfillment item, separate from supplies. Read-only here: the office changes
                                the status in the Grounds Maintenance tab. */}
                            {groundsRequests.length > 0 && (
                                <div className="mb-3 rounded-md border bg-background/60 p-2.5">
                                    <p className="font-semibold text-foreground mb-1">Grounds Requests</p>
                                    <div className="space-y-1.5">
                                        {groundsRequests.map(g => (
                                            <div key={g.id} className={cn('flex flex-wrap items-center justify-between gap-2 rounded px-2 py-1.5',
                                                g.status === 'further_repairs' ? 'border border-red-600 bg-red-50 dark:bg-red-950/30' : 'bg-muted/40')}>
                                                <div className="min-w-0">
                                                    <p className="font-medium">{g.title}</p>
                                                    <p className="text-[11px] text-muted-foreground">
                                                        {g.location && `${g.location} · `}Requested {fmtDateTime(g.created_at)}
                                                        {g.reported_by && ` by ${g.reported_by}`}
                                                    </p>
                                                </div>
                                                <Badge variant="outline" className={cn('text-[10px] whitespace-nowrap',
                                                    g.status === 'further_repairs' && 'bg-red-600 text-white border-red-700',
                                                    g.status === 'done' && 'border-emerald-300 text-emerald-700')}>
                                                    {groundsStatusLabel(g.status)}
                                                </Badge>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Notes | Supply Fulfillment (middle) | Activity Log. Fulfillment has one row
                                per line item, each with its own stage, since a delivery can reach the
                                Shavings before the Hay. */}
                            <div className={cn('grid gap-3 items-start', r.supplies.length > 0 ? 'lg:grid-cols-[1fr_1.5fr_1fr]' : 'lg:grid-cols-2')}>
                                {/* Notes — its own Edit button, saves independently of the fields above. */}
                                <div className="rounded-md border bg-background/60 p-2.5">
                                    <div className="flex items-center gap-1.5 mb-1">
                                        <StickyNote className="h-3 w-3 text-muted-foreground" />
                                        <p className="font-semibold text-foreground">Notes</p>
                                        {!isEditingNotes && (
                                            <button
                                                type="button"
                                                onClick={startEditNotes}
                                                className="ml-auto inline-flex items-center gap-1 text-muted-foreground hover:text-primary"
                                                title="Edit notes"
                                            >
                                                <Pencil className="h-3 w-3" /> Edit
                                            </button>
                                        )}
                                    </div>
                                    {isEditingNotes ? (
                                        <div className="space-y-1.5">
                                            <Textarea
                                                value={notesDraft}
                                                onChange={(e) => setNotesDraft(e.target.value)}
                                                placeholder="Anything the barn/facility should know — arrival plans, requests, etc."
                                                className="text-xs min-h-[60px]"
                                                autoFocus
                                            />
                                            <div className="flex items-center gap-1.5">
                                                <Button size="sm" className="h-7 text-xs" onClick={saveNotes}>
                                                    <Check className="h-3.5 w-3.5 mr-1" /> Save
                                                </Button>
                                                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={cancelEditNotes}>
                                                    <X className="h-3.5 w-3.5 mr-1" /> Cancel
                                                </Button>
                                            </div>
                                        </div>
                                    ) : (
                                        <p className={cn('whitespace-pre-wrap', !booking.notes && 'italic text-muted-foreground')}>
                                            {booking.notes || 'No notes'}
                                        </p>
                                    )}
                                </div>

                                {r.supplies.length > 0 && (
                                    <div className="rounded-md border bg-background/60 p-2.5">
                                        <p className="font-semibold text-foreground mb-1">Supply Fulfillment</p>
                                        {/* One box per order by this customer (same email): this booking's own
                                            pre-order plus any other pre-order / at-show orders, never merged. */}
                                        <div className="space-y-2">
                                            {fulfillmentOrders.map(o => (
                                                <SupplyFulfillmentBox
                                                    key={o.booking.id}
                                                    row={o}
                                                    isCurrent={o.booking.id === booking.id}
                                                    showTitle
                                                    showId={showId}
                                                    deliverySecret={deliverySecrets?.[o.booking.id]}
                                                />
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {/* Activity Log — bookings from before this existed still show a
                                    sensible first line, synthesized from when they were booked. */}
                                <div className="rounded-md border bg-background/60 p-2.5">
                                    <p className="font-semibold text-foreground mb-1 flex items-center gap-1.5">
                                        <History className="h-3 w-3 text-muted-foreground" /> Activity Log
                                        <span className="text-[10px] font-normal text-muted-foreground">({logEntries.length})</span>
                                    </p>
                                    {/* Newest 5 by default; the rest sit behind a button and scroll
                                        inside the box so a long history can't stretch the row. */}
                                    <ul className={cn('space-y-0.5', logExpanded && 'max-h-72 overflow-y-auto pr-1')}>
                                        {(logExpanded ? logEntries : logEntries.slice(0, LOG_PREVIEW_COUNT)).map((entry, i) => (
                                            <li key={i} className="flex items-baseline gap-2">
                                                <span className="text-[10px] text-muted-foreground shrink-0 w-[92px]">{fmtDateTime(entry.at)}</span>
                                                <span>{entry.message}</span>
                                            </li>
                                        ))}
                                    </ul>
                                    {logEntries.length > LOG_PREVIEW_COUNT && (
                                        <button
                                            type="button"
                                            onClick={() => setLogExpanded(v => !v)}
                                            className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                                        >
                                            {logExpanded
                                                ? <><ChevronDown className="h-3 w-3 rotate-180" /> Show less</>
                                                : <><ChevronDown className="h-3 w-3" /> Show all {logEntries.length} entries</>}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
    );

    const fullScreenOverlay = (
        <div className="fixed inset-0 z-50 bg-background flex flex-col" role="region" aria-label={`Order for ${r.name}`}>
            <div className="shrink-0 border-b"><div className="max-w-7xl mx-auto w-full px-4 py-3 flex flex-wrap items-center gap-3">
                <div className="min-w-0">
                    <p className="text-xs text-muted-foreground truncate">{showName}</p>
                    <p className="font-semibold truncate">Order — {r.name} <span className="font-mono text-xs text-muted-foreground">#{r.ref}</span></p>
                </div>
                <div className="flex-1" />
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
                    <input type="checkbox" checked={includeLog} onChange={(e) => setIncludeLog(e.target.checked)} />
                    Include activity log
                </label>
                <Button variant="outline" size="sm" className="h-8 text-xs" disabled={healthBusy || !onHealthPdf || countHealthPapers([r]) === 0}
                    title={countHealthPapers([r]) === 0 ? 'No health papers uploaded for this order yet' : "All health papers of this order's horses in one PDF"}
                    onClick={() => onHealthPdf?.('order')}>
                    {healthBusy ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <FileText className="h-3.5 w-3.5 mr-1" />}
                    Health docs PDF
                </Button>
                {farmOrderCount > 1 && (
                    <Button variant="outline" size="sm" className="h-8 text-xs" disabled={healthBusy || !onHealthPdf}
                        title={`Health papers of all ${farmOrderCount} orders for ${r.name}`}
                        onClick={() => onHealthPdf?.('farm')}>
                        Farm health docs ({farmOrderCount} orders)
                    </Button>
                )}
                <Button variant="outline" size="sm" className="h-8 text-xs"
                    onClick={() => printOrderPdf({ r, showName, docKinds, includeLog, logEntries, balanceDue })}>
                    <Printer className="h-3.5 w-3.5 mr-1" /> Print / PDF
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setFullOpen(false)} title="Close (Esc)" aria-label="Close full screen">
                    <X className="h-4 w-4" />
                </Button>
            </div></div>
            <div className="flex-1 overflow-y-auto">
                <div className="max-w-7xl mx-auto w-full px-4 pb-8">{renderDetail(true)}</div>
            </div>
        </div>
    );

    return (
        <React.Fragment>
            <tr className={cn('border-b last:border-0 hover:bg-muted/30', isOpen && 'bg-muted/20')}>
                <td className="px-3 py-2 font-medium">
                    <span className="inline-flex items-center gap-1.5">
                        <button
                            type="button"
                            onClick={onToggleExpand}
                            className="shrink-0 text-muted-foreground hover:text-primary"
                            title={isOpen ? 'Hide details' : 'Show details'}
                            aria-label={isOpen ? 'Hide details' : 'Show details'}
                        >
                            {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                        <button
                            type="button"
                            onClick={() => setFullOpen(true)}
                            className="inline-flex items-center gap-1 text-left hover:text-primary hover:underline"
                            title="Open this order full screen"
                        >
                            <span>{r.name}</span>
                            <Maximize2 className="h-3 w-3 shrink-0 text-muted-foreground/60" />
                        </button>
                    </span>
                    <div className="flex items-center gap-1.5 pl-5">
                        <span className="text-[10px] font-mono text-muted-foreground/70">#{r.ref}</span>
                        {r.booking.orderType === 'live-supply' && (
                            <Badge variant="outline" className="text-[9px] font-normal border-amber-400 text-amber-600">
                                At-show reorder
                            </Badge>
                        )}
                    </div>
                </td>
                <td className="px-3 py-2 text-muted-foreground">
                    {r.trainer || (r.trainerEmail || r.trainerPhone ? '' : '—')}
                    {(r.trainerEmail || r.trainerPhone) && (
                        <div className="text-[10px] text-muted-foreground/70 leading-tight">
                            {[r.trainerEmail, r.trainerPhone].filter(Boolean).join(' · ')}
                        </div>
                    )}
                </td>
                <td className="px-3 py-2 text-center tabular-nums">{r.stalls || '—'}</td>
                <td className="px-3 py-2">
                    {r.stalls > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap justify-center">
                            {r.assignedCount === 0 ? (
                                <Badge variant="outline" className="text-[10px] border-rose-400 text-rose-500">Unassigned</Badge>
                            ) : (
                                <>
                                    <AssignedChips numbers={r.stallNumbersArr} places={r.stallPlaces} color="bg-emerald-600" noun="Stalls" owner={r.name} />
                                    {partial && (
                                        <span className="text-[10px] text-amber-600 font-medium">• {r.stalls - r.assignedCount} left</span>
                                    )}
                                </>
                            )}
                        </div>
                    ) : <span className="text-muted-foreground flex justify-center">—</span>}
                </td>
                <td className="px-3 py-2">
                    {r.rv > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap justify-center">
                            {r.rvAssignedCount === 0 ? (
                                <Badge variant="outline" className="text-[10px] border-rose-400 text-rose-500">Unassigned</Badge>
                            ) : (
                                <AssignedChips numbers={r.rvSpotNumbersArr} places={r.rvPlaces} color="bg-violet-600" noun="RV" owner={r.name} />
                            )}
                        </div>
                    ) : <span className="text-muted-foreground flex justify-center">—</span>}
                </td>
                <td className="px-3 py-2">
                    {r.supplies.length > 0 ? (
                        <div className="flex items-center gap-1 flex-wrap">
                            {r.supplies.map((s, i) => (
                                <Badge key={i} variant="outline" className="text-[10px] font-normal whitespace-nowrap">
                                    {s.name} <span className="ml-1 font-semibold tabular-nums">×{s.qty}</span>
                                </Badge>
                            ))}
                        </div>
                    ) : <span className="text-muted-foreground">—</span>}
                </td>
                <td className="px-3 py-2 text-center">
                    <span className="tabular-nums font-medium">{r.horses || '—'}</span>
                    {r.horseNamesStr && (
                        <div className="text-[10px] text-muted-foreground mt-0.5 leading-tight">{r.horseNamesStr}</div>
                    )}
                </td>
                <td className="px-3 py-2 text-center"><HealthBadge health={r.health} /></td>
                <td className="px-3 py-2">
                    <Badge className={cn('text-[10px] capitalize', STATUS_STYLES[r.status] || '')}>
                        {r.status.replace('_', ' ')}
                    </Badge>
                </td>
                <td className="px-3 py-2">
                    <Badge className={cn('text-[10px] whitespace-nowrap', PAYMENT_STYLES[r.paymentStatus] || PAYMENT_STYLES.unpaid)}>
                        {PAYMENT_LABELS[r.paymentStatus] || r.paymentStatus}
                    </Badge>
                    {r.paymentStatus === 'check' && r.checkNumber && (
                        <div className="text-[10px] text-muted-foreground mt-0.5">Check #{r.checkNumber}</div>
                    )}
                </td>
                <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtMoney(r.amount)}</td>
                <td className={cn('px-3 py-2 text-right tabular-nums font-medium',
                    r.paidAmount > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-muted-foreground')}>
                    {fmtMoney(r.paidAmount)}
                </td>
                <td className="px-3 py-2 text-center">
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="h-7 w-7" title="Actions">
                                <MoreVertical className="h-4 w-4" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem onClick={() => onDownloadInvoice?.(booking)}>
                                <FileText className="h-3.5 w-3.5 mr-2" /> Download invoice
                            </DropdownMenuItem>
                            {balanceDue > 0 && booking.email && (
                                <DropdownMenuItem disabled={isEmailing} onClick={() => onEmailInvoice?.(booking)}>
                                    {isEmailing
                                        ? <Loader2 className="h-3.5 w-3.5 mr-2 animate-spin" />
                                        : <Mail className="h-3.5 w-3.5 mr-2" />}
                                    Email invoice
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onClick={startEdit}>
                                <Pencil className="h-3.5 w-3.5 mr-2" /> Edit booking
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                className="text-rose-600 focus:text-rose-600 focus:bg-rose-500/10"
                                onClick={() => setConfirmDelete(true)}
                            >
                                <Trash2 className="h-3.5 w-3.5 mr-2" /> Delete booking
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </td>
            </tr>
            <ConfirmationDialog
                isOpen={confirmDelete}
                onClose={() => setConfirmDelete(false)}
                onConfirm={confirmDeleteBooking}
                title="Delete this booking?"
                description={
                    `You're about to permanently delete the booking for `
                    + `"${booking.exhibitorName || 'this exhibitor'}"`
                    + (r.assignedCount ? ` — ${r.assignedCount} stall${r.assignedCount === 1 ? '' : 's'} assigned` : '')
                    + (booking.status ? ` (${booking.status.replace('_', ' ')})` : '')
                    + `. This can't be undone.`
                }
                confirmText={deleting ? 'Deleting…' : 'Delete booking'}
                cancelText="Keep booking"
            />
            <ConfirmationDialog
                isOpen={confirmUnpaidOnline}
                onClose={() => setConfirmUnpaidOnline(false)}
                onConfirm={commitSaveEdit}
                title="Erase this online payment?"
                description={
                    `"${booking.exhibitorName || 'This booking'}" shows ${r.paymentStatus === 'partial' ? 'a partial online payment of' : 'paid online,'} `
                    + `${fmtMoney(r.paidAmount)}. Setting it to Unpaid does NOT refund the exhibitor — `
                    + `it only erases this app's record that they paid. Are you sure?`
                }
                confirmText="Yes, set to Unpaid"
                cancelText="Keep payment record"
            />
            {isOpen && (
                <tr className="border-b bg-muted/30">
                    <td colSpan={13} className="px-4 py-3 text-xs">{renderDetail(false)}</td>
                </tr>
            )}
            {fullOpen && createPortal(fullScreenOverlay, document.body)}
        </React.Fragment>
    );
};

const MasterListPanel = ({
    bookings = [], barns = [], rvAreas = [], extraStallFees = [], showName = 'Show', showId, deliverySecrets = {},
    horseDocSecrets = {}, onEnsureHorseDocSecret, onRequestHorseDocs, onUpdateFields, requiredDocs,
    onUpdateField, onRecordPayment, onStatusChange, onRemove, onDownloadInvoice, onEmailInvoice, invoicingId, onLogActivity,
    addBookingSlot,
}) => {
    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [paymentFilter, setPaymentFilter] = useState('all'); // all | unpaid | check | paid
    const [assignFilter, setAssignFilter] = useState('all'); // all | assigned | partial | unassigned
    const [supplyFilter, setSupplyFilter] = useState('all'); // all | none | <SUPPLY_STAGES key>
    const [sort, setSort] = useState({ key: 'name', dir: 'asc' });
    // Grounds requests for this show; each one is listed under its stall in the row detail.
    // A missing table or no access just means no lines, never an error on the Master List.
    const [groundsRequests, setGroundsRequests] = useState([]);
    useEffect(() => {
        if (!showId) return undefined;
        let cancelled = false;
        (async () => {
            const { data, error } = await supabase.from('maintenance_requests')
                .select('id,title,location,status,created_at,reported_by,barn_name,stall_number,requester_email')
                .eq('show_id', showId).order('created_at', { ascending: false });
            if (!cancelled && !error) setGroundsRequests(data || []);
        })();
        return () => { cancelled = true; };
    }, [showId]);
    // Rows the user has expanded (independent — several can be open at once).
    const [expandedIds, setExpandedIds] = useState(() => new Set());
    const toggleExpanded = (id) => setExpandedIds(prev => {
        const next = new Set(prev);
        next.has(id) ? next.delete(id) : next.add(id);
        return next;
    });

    // RV areas store a spot COUNT (spotCount); materialize it into individual
    // numbered spots (R1, R2, …) the same way the Assign Stalls/RV board does,
    // so a booking's actual spot shows up here instead of just a request count.
    const rvWithSpots = useMemo(() => ensureAllRvSpots(rvAreas), [rvAreas]);

    // Which papers this show asks for (Fees tab → Required documents).
    const docKinds = useMemo(() => getRequiredKinds(requiredDocs), [requiredDocs]);
    const rows = useMemo(
        () => (bookings || []).filter(Boolean).map(b => buildRow(b, barns, extraStallFees, rvWithSpots, docKinds)),
        [bookings, barns, extraStallFees, rvWithSpots, docKinds]
    );

    // Every order with supplies, grouped by customer (email + exhibitor name), so
    // an open row shows a separate Supply Fulfillment box for each order THAT
    // customer made. Name is part of the key because one email (a trainer's) can
    // book for several exhibitors — their orders must never mix.
    // Cancelled orders are left out; no email = the booking stands alone.
    const supplyOrdersByEmail = useMemo(() => {
        const map = new Map();
        for (const row of rows) {
            const key = customerKey(row);
            if (!key || row.supplies.length === 0 || row.status === 'cancelled') continue;
            if (!map.has(key)) map.set(key, []);
            map.get(key).push(row);
        }
        for (const list of map.values()) {
            list.sort((a, b) => {
                const typeA = a.booking.orderType === 'live-supply' ? 1 : 0;
                const typeB = b.booking.orderType === 'live-supply' ? 1 : 0;
                return typeA - typeB || String(a.booking.createdAt || '').localeCompare(String(b.booking.createdAt || ''));
            });
        }
        return map;
    }, [rows]);

    const trainers = useMemo(() => {
        const set = new Set(rows.map(r => r.trainer).filter(Boolean));
        return [...set].sort((a, b) => a.localeCompare(b));
    }, [rows]);

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        let list = rows.filter(r => {
            if (q) {
                const hay = `${r.name} ${r.ref} ${r.trainer} ${r.trainerEmail} ${r.trainerPhone} ${r.stallNumbers} ${r.suppliesStr} ${r.supplyStatus} ${r.horseNamesStr} ${r.email} ${r.phone}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            if (statusFilter !== 'all' && r.status !== statusFilter) return false;
            if (paymentFilter !== 'all' && r.paymentStatus !== paymentFilter) return false;
            if (assignFilter !== 'all') {
                if (assignFilter === 'assigned' && !(r.stalls > 0 && r.assignedCount >= r.stalls)) return false;
                if (assignFilter === 'partial' && !(r.assignedCount > 0 && r.assignedCount < r.stalls)) return false;
                if (assignFilter === 'unassigned' && !(r.stalls > 0 && r.assignedCount === 0)) return false;
            }
            if (supplyFilter !== 'all') {
                if (supplyFilter === 'none' && r.supplyStageKey) return false;
                if (supplyFilter !== 'none' && r.supplyStageKey !== supplyFilter) return false;
            }
            return true;
        });
        const { key, dir } = sort;
        const mult = dir === 'asc' ? 1 : -1;
        list = [...list].sort((a, b) => {
            const av = a[key], bv = b[key];
            if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mult;
            return String(av).localeCompare(String(bv)) * mult;
        });
        return list;
    }, [rows, search, statusFilter, paymentFilter, assignFilter, supplyFilter, sort]);

    // "Request all unverified": everyone in the CURRENT filter who still has papers
    // missing and can be emailed. A confirm box shows the count before anything is sent.
    const { toast } = useToast();

    // Health papers merged into one PDF (Robert 2026-12-14): order / farm / the filtered list.
    const [healthBusy, setHealthBusy] = useState(false);
    const downloadHealthPdf = async (row, scope) => {
        const list = scope === 'show' ? filtered
            : scope === 'farm' ? rows.filter(x => x.name === row.name)
            : [row];
        if (healthBusy) return;
        setHealthBusy(true);
        const t = toast({ title: 'Building health documents PDF…', description: `${countHealthPapers(list)} paper(s)` });
        try {
            const { bytes, failed } = await buildHealthDocsPdf({
                rows: list, showName, showId, secrets: horseDocSecrets,
                onProgress: (d, total) => t.update?.({ title: 'Building health documents PDF…', description: `${d} of ${total} papers` }),
            });
            const { file } = exportStamp();
            const tag = scope === 'show' ? 'all' : String(row.name).replace(/[^\w-]+/g, '_');
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
            a.download = `${showName.replace(/[^\w-]+/g, '_')}_health_docs_${tag}_${file}.pdf`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 10000);
            t.update?.({ title: 'Health documents PDF ready', description: failed ? `${failed} file(s) could not be added — see the summary page.` : 'Downloaded.' });
        } catch (e) {
            t.update?.({ title: 'Could not build the PDF', description: e.message, variant: 'destructive' });
        } finally {
            setHealthBusy(false);
        }
    };
    const [confirmRequestAll, setConfirmRequestAll] = useState(false);
    const [requestingAll, setRequestingAll] = useState(false);
    const [bulkKind, setBulkKind] = useState('health');
    const trailerMissing = (r) => !(r.trailer?.licensePlate && r.trailer?.trailerType);
    const requestsByKind = useMemo(() => {
        const ok = (r) => !!r.email && r.status !== 'cancelled';
        const health = filtered.filter(isRequestable);
        const trailer = filtered.filter(r => ok(r) && trailerMissing(r));
        const both = filtered.filter(r => isRequestable(r) && trailerMissing(r));
        return { health, trailer, both };
    }, [filtered]);
    const requestables = requestsByKind[bulkKind];
    const anyRequestable = requestsByKind.health.length + requestsByKind.trailer.length > 0;
    const noEmailMissing = useMemo(
        () => filtered.filter(r => !r.email && r.status !== 'cancelled' && (r.health.state === 'missing' || r.health.state === 'partial')).length,
        [filtered]
    );
    const sendRequestAll = async () => {
        setConfirmRequestAll(false);
        setRequestingAll(true);
        try {
            const result = await onRequestHorseDocs(requestables.map(r => r.booking.id), bulkKind === 'health' ? undefined : bulkKind);
            const sentSome = (result?.sent || []).length > 0;
            toast({ title: sentSome ? 'Requests sent' : 'Nothing was sent', description: describeRequestResult(result), variant: sentSome ? undefined : 'destructive' });
        } catch (e) {
            toast({ title: 'Could not send the requests', description: e.message, variant: 'destructive' });
        } finally {
            setRequestingAll(false);
        }
    };

    const totals = useMemo(() => filtered.reduce((t, r) => ({
        stalls: t.stalls + r.stalls,
        assigned: t.assigned + r.assignedCount,
        extraStalls: t.extraStalls + Math.max(r.assignedCount - r.horses, 0),
        rv: t.rv + r.rv,
        rvAssigned: t.rvAssigned + r.rvAssignedCount,
        supplies: t.supplies + r.supplyCount,
        horses: t.horses + r.horses,
        amount: t.amount + r.amount,
        paidAmount: t.paidAmount + r.paidAmount,
        clubAmount: t.clubAmount + r.clubAmount,
        platformFee: t.platformFee + r.platformFee,
        checkCount: t.checkCount + (r.paymentStatus === 'check' ? 1 : 0),
        checkAmount: t.checkAmount + r.checkAmount,
        checkFee: t.checkFee + r.checkFee,
    }), {
        stalls: 0, assigned: 0, extraStalls: 0, rv: 0, rvAssigned: 0, supplies: 0, horses: 0,
        amount: 0, paidAmount: 0, clubAmount: 0, platformFee: 0,
        checkCount: 0, checkAmount: 0, checkFee: 0,
    }), [filtered]);

    // "Exhibitors" is distinct people, not bookings — the same person can have
    // more than one booking (an original reservation plus an at-show reorder).
    const exhibitorCount = useMemo(() => {
        const seen = new Set(filtered.map(r => (r.email || r.name || '').trim().toLowerCase()).filter(Boolean));
        return seen.size;
    }, [filtered]);

    // Supply totals broken out by item name (Shavings, Hay (Grass), …) — Robert's
    // mockup shows these at a glance without opening the Excel export.
    const supplyBreakdown = useMemo(() => {
        const byName = new Map();
        for (const r of filtered) {
            for (const s of r.supplies) {
                byName.set(s.name, (byName.get(s.name) || 0) + s.qty);
            }
        }
        return [...byName.entries()].sort((a, b) => b[1] - a[1]);
    }, [filtered]);

    const toggleSort = (key) => setSort(prev =>
        prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });

    const SortIcon = ({ colKey }) => {
        if (sort.key !== colKey) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
        return sort.dir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
    };

    // Real .xlsx (not a CSV pretending to be one) — reuses the same SheetJS library
    // already used for budget exports elsewhere. Robert's ask (2026-09-20 video):
    // "it would show who's paid, how much the club has made, or the individual...
    // should be seeing in their bank account" — so alongside the price owed, every
    // row gets what was ACTUALLY paid, and that split 95% club / 5% EquiPatterns.
    const exportExcel = () => {
        const { file } = exportStamp();
        const rowsOut = filtered.map(r => ({
            Reference: r.ref,
            'Order Type': r.kind,
            Exhibitor: r.name,
            Email: r.email,
            Phone: r.phone,
            'Trainer/Group': r.trainer,
            'Trainer Email': r.trainerEmail,
            'Trainer Phone': r.trainerPhone,
            Arrival: r.arrivalLabel,
            Departure: r.departureLabel,
            Stalls: r.stalls,
            Assigned: r.assignedCount,
            'Assigned Stalls': r.stallNumbers,
            RV: r.rv,
            'Assigned RV Spots': r.rvSpotNumbers,
            'Supplies': r.suppliesStr,
            'Supply Status': r.supplyStatus,
            Horses: r.horses,
            'Horse Names': r.horseNamesStr,
            Status: r.status,
            'Amount Owed': r.amount,
            'Amount Paid': r.paidAmount,
            'Club Gets (95%)': r.clubAmount,
            'Platform Fee (5%)': r.platformFee,
            Payment: PAYMENT_LABELS[r.paymentStatus] || r.paymentStatus,
            'Check #': r.checkNumber,
            'Check Amount': r.checkAmount,
            'Check Fee Owed (5%)': r.checkFee,
        }));
        rowsOut.push({
            Reference: '', 'Order Type': '', Exhibitor: 'TOTAL', Email: '', Phone: '',
            'Trainer/Group': '', 'Trainer Email': '', 'Trainer Phone': '', Arrival: '', Departure: '',
            Stalls: totals.stalls, Assigned: totals.assigned, 'Assigned Stalls': '', RV: totals.rv,
            'Assigned RV Spots': '', 'Supplies': '', 'Supply Status': '', Horses: totals.horses, 'Horse Names': '', Status: '',
            'Amount Owed': totals.amount, 'Amount Paid': totals.paidAmount,
            'Club Gets (95%)': totals.clubAmount, 'Platform Fee (5%)': totals.platformFee,
            Payment: '', 'Check #': '', 'Check Amount': totals.checkAmount, 'Check Fee Owed (5%)': totals.checkFee,
        });

        const ws = XLSX.utils.json_to_sheet(rowsOut);
        ws['!cols'] = [
            { wch: 10 }, { wch: 12 }, { wch: 20 }, { wch: 22 }, { wch: 14 },
            { wch: 18 }, { wch: 22 }, { wch: 14 }, { wch: 10 }, { wch: 10 },
            { wch: 7 }, { wch: 9 }, { wch: 16 }, { wch: 6 }, { wch: 16 },
            { wch: 24 }, { wch: 14 }, { wch: 7 }, { wch: 24 }, { wch: 10 },
            { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 },
            { wch: 14 }, { wch: 10 }, { wch: 12 }, { wch: 16 },
        ];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Master List');
        XLSX.writeFile(wb, `${showName.replace(/[^\w-]+/g, '_')}_master_list_${file}.xlsx`);
    };

    // Escape values before injecting into the print window's HTML.
    const esc = (v) => String(v ?? '').replace(/[&<>"]/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    const printList = () => {
        const { human } = exportStamp();
        const rowsHtml = filtered.map(r => {
            const assignedCell = r.stalls > 0
                ? `${r.assignedCount}/${r.stalls}${r.stallNumbers ? ` <span class="muted">(${esc(r.stallNumbers)})</span>` : ''}`
                : '—';
            const rvCell = r.rv > 0
                ? `${r.rvAssignedCount}/${r.rv}${r.rvSpotNumbers ? ` <span class="muted">(${esc(r.rvSpotNumbers)})</span>` : ''}`
                : '—';
            const contact = [r.email, r.phone].filter(Boolean).map(esc).join(' · ');
            const dates = (r.arrivalLabel || r.departureLabel)
                ? `${esc(r.arrivalLabel)} – ${esc(r.departureLabel)}` : '';
            return `
            <tr>
                <td class="check"></td>
                <td>
                    <strong>${esc(r.name)}</strong>
                    <span class="muted">#${esc(r.ref)}</span>
                    ${contact ? `<div class="muted">${contact}</div>` : ''}
                    ${r.trainer ? `<div class="muted">${esc(r.trainer)}${(() => { const tc = [r.trainerEmail, r.trainerPhone].filter(Boolean).map(esc).join(' · '); return tc ? ` — ${tc}` : ''; })()}</div>` : ''}
                    ${dates ? `<div class="muted">${dates}</div>` : ''}
                </td>
                <td class="c">${assignedCell}</td>
                <td class="c">${rvCell}</td>
                <td>${r.suppliesStr ? `${esc(r.suppliesStr)}${r.supplyStatus ? ` <span class="muted">(${esc(r.supplyStatus)})</span>` : ''}` : '—'}</td>
                <td>${r.horseNamesStr ? esc(r.horseNamesStr) : (r.horses ? `${r.horses} horse${r.horses !== 1 ? 's' : ''}` : '—')}</td>
                <td class="cap">${esc(r.status.replace('_', ' '))}</td>
                <td class="c">${esc(fmtMoney(r.amount))}</td>
            </tr>`;
        }).join('');
        const html = `<!doctype html><html><head><title>${esc(showName)} — Master List</title>
            <style>
                *{box-sizing:border-box}
                body{font-family:system-ui,Arial,sans-serif;padding:24px;color:#111}
                h1{font-size:18px;margin:0 0 4px}
                p.sub{color:#666;margin:0 0 16px;font-size:12px}
                table{border-collapse:collapse;width:100%;font-size:12px}
                th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;vertical-align:top}
                th{background:#f3f4f6;font-size:11px;text-transform:uppercase;letter-spacing:.03em}
                td.c,th.c{text-align:center}
                td.cap{text-transform:capitalize}
                td.check{width:26px;text-align:center}
                td.check::before{content:"";display:inline-block;width:13px;height:13px;border:1.5px solid #333;border-radius:2px}
                .muted{color:#666;font-size:11px;margin-top:2px}
                tbody tr:nth-child(even){background:#fafafa}
                @media print{body{padding:0}tbody tr{page-break-inside:avoid}}
                ${PRINT_BRAND_CSS}
            </style></head><body>
            ${wrapPrintBody(`
            <h1>${esc(showName)} — Stalls, RV &amp; Supplies Worklist</h1>
            <p class="sub">Generated ${esc(human)}</p>
            <p class="sub">${filtered.length} bookings · ${totals.stalls} stalls · ${totals.rv} RV · ${totals.supplies} supplies · ${totals.horses} horses · ${esc(fmtMoney(totals.amount))} total</p>
            <table><thead><tr>
                <th>✔</th><th>Exhibitor / Contact</th><th class="c">Stalls</th><th class="c">RV</th>
                <th>Supplies</th><th>Horses</th><th>Status</th><th class="c">Amount</th>
            </tr></thead><tbody>${rowsHtml}</tbody></table>
            `)}
            </body></html>`;
        const w = window.open('', '_blank');
        if (!w) return;
        w.document.write(html);
        w.document.close();
        w.focus();
        w.print();
    };

    return (
        <div className="space-y-3">
            {/* Summary bar — everything a producer needs at a glance without opening
                Excel. Reflects the current search/filters, same as the table below. */}
            {rows.length > 0 && (
                <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                        {[
                            { label: 'Total Bookings', value: filtered.length },
                            { label: 'Total Exhibitors', value: exhibitorCount },
                            { label: 'Total Horses', value: totals.horses },
                            {
                                label: 'Total Stalls',
                                value: totals.stalls,
                                sub: totals.extraStalls > 0 ? `+${totals.extraStalls} extra` : null,
                            },
                            {
                                label: 'RV Spots',
                                value: totals.rv,
                                sub: totals.rv > 0 ? `${totals.rvAssigned} assigned` : null,
                            },
                        ].map((stat) => (
                            <div key={stat.label} className="rounded-lg border bg-card px-3 py-2">
                                <p className="text-[11px] text-muted-foreground">{stat.label}</p>
                                <p className="text-lg font-semibold leading-tight">{stat.value}</p>
                                {stat.sub && <p className="text-[10px] text-muted-foreground">{stat.sub}</p>}
                            </div>
                        ))}
                    </div>

                    <div className="flex flex-wrap gap-2">
                        {supplyBreakdown.length > 0 && (
                            <div className="rounded-lg border bg-card px-3 py-2 flex-1 min-w-[220px]">
                                <p className="text-[11px] text-muted-foreground mb-1">Supplies</p>
                                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                                    {supplyBreakdown.map(([name, qty]) => (
                                        <span key={name}>{name}: <span className="font-semibold">{qty}</span></span>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div className="rounded-lg border bg-card px-3 py-2 flex-1 min-w-[280px]">
                            <p className="text-[11px] text-muted-foreground mb-1">Revenue Summary</p>
                            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                                <span>Total: <span className="font-semibold">{fmtMoney(totals.amount)}</span></span>
                                <span>Paid: <span className="font-semibold text-emerald-700 dark:text-emerald-400">{fmtMoney(totals.paidAmount)}</span></span>
                                <span>Balance Due: <span className="font-semibold text-amber-600">{fmtMoney(Math.max(0, totals.amount - totals.paidAmount))}</span></span>
                            </div>
                        </div>
                        <div className="rounded-lg border bg-card px-3 py-2">
                            <p className="text-[11px] text-muted-foreground">Show Receives (95%)</p>
                            <p className="text-lg font-semibold leading-tight text-emerald-700 dark:text-emerald-400">{fmtMoney(totals.clubAmount)}</p>
                        </div>
                        <div className="rounded-lg border bg-card px-3 py-2">
                            <p className="text-[11px] text-muted-foreground">Platform Fee (5%)</p>
                            <p className="text-lg font-semibold leading-tight">{fmtMoney(totals.platformFee)}</p>
                        </div>
                        {/* Checks never go through Stripe, so the 5% isn't taken automatically —
                            this is what EquiPatterns bills the show for at the end of the event. */}
                        <div className="rounded-lg border bg-card px-3 py-2 min-w-[220px]">
                            <p className="text-[11px] text-muted-foreground mb-1">Check Payments ({totals.checkCount})</p>
                            <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                                <span>Collected: <span className="font-semibold">{fmtMoney(totals.checkAmount)}</span></span>
                                <span>Fee owed by show (5%): <span className="font-semibold text-amber-600">{fmtMoney(totals.checkFee)}</span></span>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Toolbar */}
            <div className="flex items-center gap-2 flex-wrap">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" />
                    <Input value={search} onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search name, trainer, stall..." className="h-8 pl-8 text-sm" />
                </div>
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="h-8 w-[140px] text-xs"><SelectValue placeholder="Status" /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all" className="text-xs">All statuses</SelectItem>
                        <SelectItem value="pending" className="text-xs">Pending</SelectItem>
                        <SelectItem value="confirmed" className="text-xs">Confirmed</SelectItem>
                        <SelectItem value="cancelled" className="text-xs">Cancelled</SelectItem>
                        <SelectItem value="checked_in" className="text-xs">Checked in</SelectItem>
                        <SelectItem value="checked_out" className="text-xs">Checked out</SelectItem>
                    </SelectContent>
                </Select>
                <Select value={paymentFilter} onValueChange={setPaymentFilter}>
                    <SelectTrigger className="h-8 w-[140px] text-xs"><SelectValue placeholder="Payment" /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all" className="text-xs">All payments</SelectItem>
                        <SelectItem value="unpaid" className="text-xs">Unpaid</SelectItem>
                        <SelectItem value="check" className="text-xs">Paid by check</SelectItem>
                        <SelectItem value="paid" className="text-xs">Paid</SelectItem>
                    </SelectContent>
                </Select>
                <Select value={assignFilter} onValueChange={setAssignFilter}>
                    <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue placeholder="Assignment" /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all" className="text-xs">All assignment</SelectItem>
                        <SelectItem value="assigned" className="text-xs">Fully assigned</SelectItem>
                        <SelectItem value="partial" className="text-xs">Partly assigned</SelectItem>
                        <SelectItem value="unassigned" className="text-xs">Unassigned</SelectItem>
                    </SelectContent>
                </Select>
                <Select value={supplyFilter} onValueChange={setSupplyFilter}>
                    <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue placeholder="Supply status" /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all" className="text-xs">All supplies</SelectItem>
                        <SelectItem value="none" className="text-xs">No supplies</SelectItem>
                        {SUPPLY_STAGES.map(s => (
                            <SelectItem key={s.key} value={s.key} className="text-xs">{s.label}</SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <div className="flex-1" />
                {onRequestHorseDocs && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button variant="outline" size="sm" className="h-8 text-xs" disabled={!anyRequestable || requestingAll}
                                title="Email exhibitors who still have papers or trailer information missing">
                                {requestingAll ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Mail className="h-3.5 w-3.5 mr-1.5" />}
                                Request docs ▾
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                            {[['health', 'Request health documents'], ['trailer', 'Request trailer information'], ['both', 'Request all documents (health + trailer)']].map(([k, label]) => (
                                <DropdownMenuItem key={k} disabled={requestsByKind[k].length === 0}
                                    onSelect={() => { setBulkKind(k); setConfirmRequestAll(true); }}>
                                    {label} ({requestsByKind[k].length})
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={exportExcel} disabled={filtered.length === 0}>
                    <Download className="h-3.5 w-3.5 mr-1.5" /> Excel
                </Button>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => downloadHealthPdf(null, 'show')}
                    disabled={healthBusy || countHealthPapers(filtered) === 0}
                    title="All uploaded health papers of the bookings shown (respects the filters) in one PDF">
                    {healthBusy ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <FileText className="h-3.5 w-3.5 mr-1.5" />}
                    Health docs PDF
                </Button>
                <Button variant="outline" size="sm" className="h-8 text-xs" onClick={printList} disabled={filtered.length === 0}>
                    <Printer className="h-3.5 w-3.5 mr-1.5" /> Print
                </Button>
                {addBookingSlot}
            </div>

            <ConfirmationDialog
                isOpen={confirmRequestAll}
                onClose={() => setConfirmRequestAll(false)}
                onConfirm={sendRequestAll}
                title={`Email ${requestables.length} ${requestables.length === 1 ? 'exhibitor' : 'exhibitors'}?`}
                description={
                    (bulkKind === 'trailer' ? 'Each one gets an email with a private link to enter their trailer plate and type. '
                        : bulkKind === 'both' ? 'Each one gets one email asking for all documents: the missing health papers and the trailer information. '
                        : 'Each one gets an email with a private link to upload a Health Certificate and a Coggins for their horses. ')
                    + `Only exhibitors who still have this missing are included (${requestables.length} in the current list)`
                    + (noEmailMissing > 0 ? `; ${noEmailMissing} more cannot be emailed because they have no email on file.` : '.')
                }
                confirmText="Send emails"
                cancelText="Cancel"
            />

            {rows.length === 0 ? (
                <Card>
                    <CardContent className="py-12 text-center">
                        <ClipboardList className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
                        <p className="text-muted-foreground">No bookings yet. They appear here as soon as exhibitors book, or click "Add Booking" above to enter one yourself.</p>
                    </CardContent>
                </Card>
            ) : (
                <div className="rounded-lg border overflow-auto max-h-[75vh]">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="border-b">
                                {COLUMNS.map(col => (
                                    <th key={col.key}
                                        className={cn('sticky top-0 z-10 bg-muted px-3 py-2 font-medium select-none cursor-pointer shadow-[0_1px_0_0_hsl(var(--border))]',
                                            col.align === 'center' ? 'text-center' : col.align === 'right' ? 'text-right' : 'text-left')}
                                        onClick={() => toggleSort(col.key)}>
                                        <span className={cn('inline-flex items-center gap-1',
                                            col.align === 'center' ? 'justify-center' : col.align === 'right' && 'justify-end')}>
                                            {col.label} <SortIcon colKey={col.key} />
                                        </span>
                                    </th>
                                ))}
                                <th className="sticky top-0 z-10 bg-muted px-3 py-2 font-medium text-center shadow-[0_1px_0_0_hsl(var(--border))]">Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map(r => (
                                <MasterListRow
                                    key={r.booking.id}
                                    r={r}
                                    isOpen={expandedIds.has(r.booking.id)}
                                    onToggleExpand={() => toggleExpanded(r.booking.id)}
                                    showName={showName}
                                    onHealthPdf={(scope) => downloadHealthPdf(r, scope)}
                                    healthBusy={healthBusy}
                                    farmOrderCount={rows.filter(x => x.name === r.name).length}
                                    supplyOrders={supplyOrdersByEmail.get(customerKey(r)) || []}
                                    groundsRequests={groundsRequests.filter(g => g.status !== 'cancelled' && requestMatchesRow(g, r.stallPlaces, r.booking?.email))}
                                    showId={showId}
                                    deliverySecrets={deliverySecrets}
                                    horseDocSecrets={horseDocSecrets}
                                    onEnsureHorseDocSecret={onEnsureHorseDocSecret}
                                    onRequestHorseDocs={onRequestHorseDocs}
                                    onUpdateFields={onUpdateFields}
                                    docKinds={docKinds}
                                    onUpdateField={onUpdateField}
                                    onRecordPayment={onRecordPayment}
                                    onStatusChange={onStatusChange}
                                    onRemove={onRemove}
                                    onDownloadInvoice={onDownloadInvoice}
                                    onEmailInvoice={onEmailInvoice}
                                    invoicingId={invoicingId}
                                    onLogActivity={onLogActivity}
                                />
                            ))}
                        </tbody>
                        {filtered.length > 0 && (
                            <tfoot>
                                <tr className="border-t bg-muted/30 font-medium">
                                    <td className="px-3 py-2" colSpan={2}>{filtered.length} bookings</td>
                                    <td className="px-3 py-2 text-center tabular-nums">{totals.stalls}</td>
                                    <td className="px-3 py-2 text-center tabular-nums">{totals.assigned}</td>
                                    <td className="px-3 py-2 text-center tabular-nums">{totals.rv}</td>
                                    <td className="px-3 py-2 tabular-nums">{totals.supplies ? `${totals.supplies} items` : ''}</td>
                                    <td className="px-3 py-2 text-center tabular-nums">{totals.horses}</td>
                                    <td className="px-3 py-2" />
                                    <td className="px-3 py-2" />
                                    <td className="px-3 py-2" />
                                    <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(totals.amount)}</td>
                                    <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(totals.paidAmount)}</td>
                                    <td className="px-3 py-2" />
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            )}

            {rows.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] text-muted-foreground px-1">
                    <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">Status:</span>
                        {Object.entries(STATUS_STYLES).map(([key, style]) => (
                            <Badge key={key} className={cn('text-[10px] capitalize', style)}>{key.replace('_', ' ')}</Badge>
                        ))}
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">Payment:</span>
                        {['unpaid', 'check', 'paid'].map(k => (
                            <Badge key={k} className={cn('text-[10px]', PAYMENT_STYLES[k])}>{PAYMENT_LABELS[k]}</Badge>
                        ))}
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">Supply:</span>
                        {SUPPLY_STAGES.map(s => (
                            <Badge key={s.key} className={cn(s.color, 'text-white text-[10px]')}>{s.label}</Badge>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

export default MasterListPanel;
