import React, { useCallback, useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Loader2, Package, MapPin, CheckCircle2, Lock, RefreshCw } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabaseClient';

// The private page a SUPPLY contact (Hay, Shavings...) opens from Notification Settings
// (Robert 2026-12-11, P4). No password: the link is the credential
// (see 20261215120000_supply_staff_link.sql). It lists the orders for this contact's item only
// and offers one big next-step button. It never shows prices, payments, or the customer's
// email or phone.

const STATUS_LABEL = { new: 'New', received: 'Received', out_for_delivery: 'Out for delivery', delivered: 'Delivered' };
const STATUS_STYLE = {
    new: 'bg-rose-50 text-rose-700 border-rose-300',
    received: 'bg-amber-50 text-amber-700 border-amber-300',
    out_for_delivery: 'bg-sky-50 text-sky-700 border-sky-300',
    delivered: 'bg-emerald-50 text-emerald-700 border-emerald-300',
};
const NEXT = {
    new: { to: 'received', label: 'Received' },
    received: { to: 'out_for_delivery', label: 'Out for delivery' },
    out_for_delivery: { to: 'delivered', label: 'Delivered' },
};
const STAMPS = [['new', 'Ordered'], ['received', 'Received'], ['out_for_delivery', 'Out for delivery'], ['delivered', 'Delivered']];

const fmt = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

const OrderCard = ({ order, link, onChanged, onDelivered }) => {
    const { toast } = useToast();
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const next = NEXT[order.status];

    const save = async (to) => {
        if (busy) return;
        setBusy(true);
        try {
            const { data, error } = await supabase.rpc('set_notify_supply_status', {
                p_show_id: link.showId, p_contact_id: link.contactId, p_secret: link.secret,
                p_booking_id: order.bookingId, p_ref_id: order.refId,
                p_status: to || null, p_note: note,
            });
            if (error) throw error;
            setNote('');
            // The customer is told when it is delivered. A mail problem must not undo the tap.
            if (to === 'delivered' && data?.changed && onDelivered) await onDelivered(order);
            toast({ title: to ? STATUS_LABEL[to] : 'Note saved', description: to ? 'Saved.' : undefined });
            onChanged();
        } catch (err) {
            toast({ title: 'Could not save', description: err.message || 'Please try again.', variant: 'destructive' });
            onChanged();
        } finally {
            setBusy(false);
        }
    };

    const place = [order.barn, order.stalls ? `Stall ${order.stalls}` : ''].filter(Boolean).join(' · ');
    const stamps = STAMPS.map(([k, label]) => [label, k === 'new' ? order.createdAt : order.stamps?.[k]]).filter(([, v]) => v);

    return (
        <Card>
            <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="font-semibold leading-snug break-words">
                            {order.item}{order.qty ? ` × ${order.qty}` : ''}{order.unit && order.unit !== 'unit' ? ` ${order.unit}` : ''}
                        </p>
                        <p className="text-sm break-words">
                            {order.customer}{order.stableWith && order.stableWith !== order.customer ? ` (${order.stableWith})` : ''}
                        </p>
                        {place ? (
                            <p className="text-sm text-muted-foreground flex items-center gap-1 mt-0.5">
                                <MapPin className="h-3.5 w-3.5 shrink-0" /> {place}
                            </p>
                        ) : order.atShow ? (
                            <p className="text-sm text-muted-foreground mt-0.5">At-show order</p>
                        ) : null}
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                        <Badge variant="outline" className={STATUS_STYLE[order.status] || STATUS_STYLE.new}>
                            {STATUS_LABEL[order.status] || 'New'}
                        </Badge>
                        <span className="text-[11px] text-muted-foreground">#{order.orderRef}</span>
                    </div>
                </div>

                <p className="text-[11px] text-muted-foreground">{stamps.map(([l, v]) => `${l} ${fmt(v)}`).join(' · ')}</p>

                {(order.notes || []).length > 0 && (
                    <div className="space-y-1 rounded-md bg-muted/50 p-2">
                        {order.notes.map((n, i) => (
                            <p key={i} className="text-xs">
                                <span className="text-muted-foreground">{fmt(n.at)} · {n.by || 'Staff'}: </span>{n.text}
                            </p>
                        ))}
                    </div>
                )}

                <div className="space-y-2">
                    <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2}
                        placeholder="Add a note (optional)" className="text-sm" />
                    <div className="flex flex-wrap gap-2">
                        {next && (
                            <Button disabled={busy} onClick={() => save(next.to)} className="flex-1 min-w-[140px] h-11">
                                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : next.label}
                            </Button>
                        )}
                        {note.trim() && (
                            <Button disabled={busy} variant="secondary" onClick={() => save(null)} className={cn('h-11', !next && 'flex-1')}>
                                Save note only
                            </Button>
                        )}
                    </div>
                </div>
            </CardContent>
        </Card>
    );
};

const NotifySupplyView = ({ link }) => {
    const [state, setState] = useState({ loading: true, error: '', data: null });
    const [filter, setFilter] = useState('open');

    const load = useCallback(async () => {
        const { data, error } = await supabase.rpc('get_notify_supply', {
            p_show_id: link.showId, p_contact_id: link.contactId, p_secret: link.secret,
        });
        if (error) {
            console.error('get_notify_supply failed:', error);
            setState({ loading: false, error: 'This link is not valid, or it is no longer active.', detail: error.message || '', data: null });
        } else setState({ loading: false, error: '', data });
    }, [link]);

    useEffect(() => { load(); }, [load]);

    // Tell the customer their order was delivered. The server re-checks the private link and
    // only reports lines already saved as Delivered, so this cannot email anyone else.
    const tellCustomer = useCallback(async (order) => {
        try {
            const { error } = await supabase.functions.invoke('send-supply-order-email', {
                body: {
                    kind: 'delivered',
                    bookingId: order.bookingId,
                    itemRefIds: [order.refId],
                    notify: { showId: link.showId, contactId: link.contactId, secret: link.secret },
                },
            });
            if (error) console.error('Delivered email failed:', error);
        } catch (mailErr) { console.error('Delivered email failed:', mailErr); }
    }, [link]);

    const orders = state.data?.orders || [];
    const isOpen = (o) => o.status !== 'delivered';
    const shown = orders.filter(o => filter === 'open' ? isOpen(o) : true);
    const title = state.data?.supplyName ? `${state.data.supplyName} orders` : 'Supply orders';

    return (
        <>
            <Helmet><title>{title}</title><meta name="robots" content="noindex" /></Helmet>
            <div className="min-h-screen bg-muted/30">
                <div className="mx-auto max-w-2xl px-4 py-6 space-y-4">
                    <div className="flex items-center gap-2">
                        <Package className="h-5 w-5 text-primary" />
                        <div className="min-w-0">
                            <h1 className="text-lg font-bold leading-tight">{title}</h1>
                            {state.data?.showName && <p className="text-sm text-muted-foreground">{state.data.showName}</p>}
                        </div>
                        <Button variant="ghost" size="icon" className="ml-auto" onClick={load} aria-label="Refresh">
                            <RefreshCw className="h-4 w-4" />
                        </Button>
                    </div>

                    {state.loading ? (
                        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
                    ) : state.error ? (
                        <Card><CardContent className="py-10 text-center space-y-2">
                            <Lock className="h-6 w-6 mx-auto text-muted-foreground" />
                            <p className="font-medium">{state.error}</p>
                            <p className="text-sm text-muted-foreground">Ask the show office to send you the link again.</p>
                            {state.detail && <p className="text-[11px] text-muted-foreground break-words">({state.detail})</p>}
                        </CardContent></Card>
                    ) : (
                        <>
                            <p className="text-sm text-muted-foreground">
                                Hi {state.data.contactName || 'there'}. Tap a button when you receive an order, when it goes out, and when it is delivered. Everything is time-stamped.
                            </p>
                            <div className="flex gap-2">
                                {[['open', 'Open'], ['all', 'All']].map(([k, label]) => (
                                    <Button key={k} size="sm" variant={filter === k ? 'default' : 'outline'} onClick={() => setFilter(k)}>
                                        {label} ({k === 'open' ? orders.filter(isOpen).length : orders.length})
                                    </Button>
                                ))}
                            </div>
                            {shown.length === 0 ? (
                                <Card><CardContent className="py-10 text-center space-y-2">
                                    <CheckCircle2 className="h-7 w-7 mx-auto text-emerald-600" />
                                    <p className="font-medium">No open orders right now.</p>
                                </CardContent></Card>
                            ) : (
                                <div className="space-y-3">
                                    {shown.map(o => (
                                        <OrderCard key={`${o.bookingId}:${o.refId}`} order={o} link={link} onChanged={load} onDelivered={tellCustomer} />
                                    ))}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </>
    );
};

export default NotifySupplyView;
