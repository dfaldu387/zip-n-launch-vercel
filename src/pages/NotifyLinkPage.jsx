import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2, Wrench, MapPin, Camera, AlertTriangle, CheckCircle2, Lock, RefreshCw } from 'lucide-react';

import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { supabase } from '@/lib/supabaseClient';
import { parseNotifyToken } from '@/lib/notificationContacts';
import { statusLabel, nextAction, canNeedFurtherRepairs, isOpenStatus } from '@/lib/maintenanceRequests';
import { shrinkPhoto, newPhotoName } from '@/lib/shrinkPhoto';
import NotifySupplyView from '@/components/notify/NotifySupplyView';

// The private page a grounds contact opens from Notification Settings (Robert 2026-12-11, P3).
// No password: the link itself is the credential (see 20261214120000_grounds_staff_link.sql).
// Shows the show's grounds requests with one-tap buttons, a note box and a photo button.
// It never shows the customer's name, email or phone.

const STATUS_STYLE = {
    new: 'bg-rose-50 text-rose-700 border-rose-300',
    acknowledged: 'bg-amber-50 text-amber-700 border-amber-300',
    out_for_repair: 'bg-sky-50 text-sky-700 border-sky-300',
    further_repairs: 'bg-red-600 text-white border-red-600',
    done: 'bg-emerald-50 text-emerald-700 border-emerald-300',
};

const fmt = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};

const RequestCard = ({ req, link, onChanged }) => {
    const { toast } = useToast();
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const [photoBusy, setPhotoBusy] = useState(false);
    const next = nextAction(req.status);
    const open = isOpenStatus(req.status);

    const args = { p_show_id: link.showId, p_contact_id: link.contactId, p_secret: link.secret };

    const setStatus = async (to) => {
        if (busy) return;
        setBusy(true);
        try {
            const { data, error } = await supabase.rpc('set_notify_grounds_status', {
                ...args, p_request_id: req.id, p_to: to, p_note: note,
            });
            if (error) throw error;
            setNote('');
            // Tell the customer (repaired / more work needed). A mail problem must not undo the tap.
            if (data?.changed && (to === 'done' || to === 'further_repairs')) {
                try {
                    await supabase.functions.invoke('send-grounds-request-email', {
                        body: {
                            requestId: req.id, kind: to === 'done' ? 'repaired' : 'further_repairs',
                            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                            notify: { showId: link.showId, contactId: link.contactId, secret: link.secret },
                        },
                    });
                } catch (mailErr) { console.error('Grounds email failed:', mailErr); }
            }
            toast({ title: statusLabel(to), description: 'Saved.' });
            onChanged();
        } catch (err) {
            toast({ title: 'Could not save', description: err.message || 'Please try again.', variant: 'destructive' });
            onChanged();
        } finally {
            setBusy(false);
        }
    };

    const addNote = async () => {
        if (!note.trim() || busy) return;
        setBusy(true);
        try {
            const { error } = await supabase.rpc('add_notify_grounds_note', { ...args, p_request_id: req.id, p_text: note });
            if (error) throw error;
            setNote('');
            toast({ title: 'Note saved' });
            onChanged();
        } catch (err) {
            toast({ title: 'Could not save the note', description: err.message, variant: 'destructive' });
        } finally {
            setBusy(false);
        }
    };

    const addPhoto = async (file) => {
        if (!file || photoBusy) return;
        setPhotoBusy(true);
        try {
            const blob = await shrinkPhoto(file);
            const name = newPhotoName();
            const path = `${link.showId}/${req.id}/${link.secret}/${name}`;
            const { error: upErr } = await supabase.storage.from('grounds-photos').upload(path, blob, { contentType: 'image/jpeg' });
            if (upErr) throw upErr;
            const { error } = await supabase.rpc('add_grounds_photo', {
                p_show_id: link.showId, p_request_id: req.id, p_credential: link.secret, p_file: name,
            });
            if (error) throw error;
            toast({ title: 'Photo saved' });
            onChanged();
        } catch (err) {
            toast({ title: 'Could not save the photo', description: err.message || 'Please try again.', variant: 'destructive' });
        } finally {
            setPhotoBusy(false);
        }
    };

    const stamps = [
        ['Reported', req.createdAt], ['Received', req.acknowledgedAt], ['Out for repair', req.outForRepairAt],
        ['Further repairs', req.furtherAt], ['Repaired', req.doneAt],
    ].filter(([, v]) => v);

    return (
        <Card className={cn(req.status === 'further_repairs' && 'border-red-400 bg-red-50/40')}>
            <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                        <p className="font-semibold leading-snug break-words">{req.title}</p>
                        {req.location && (
                            <p className="text-sm text-muted-foreground flex items-center gap-1 mt-0.5">
                                <MapPin className="h-3.5 w-3.5 shrink-0" /> {req.location}
                            </p>
                        )}
                    </div>
                    <Badge variant="outline" className={cn('shrink-0', STATUS_STYLE[req.status])}>
                        {req.status === 'further_repairs' ? 'Further repairs' : statusLabel(req.status)}
                    </Badge>
                </div>

                {req.priority === 'urgent' && <Badge className="bg-red-600 text-white">Urgent</Badge>}
                {req.details && <p className="text-sm whitespace-pre-wrap break-words">{req.details}</p>}

                <p className="text-[11px] text-muted-foreground">
                    {stamps.map(([l, v]) => `${l} ${fmt(v)}`).join(' · ')}
                </p>

                {(req.notes || []).length > 0 && (
                    <div className="space-y-1 rounded-md bg-muted/50 p-2">
                        {req.notes.map((n, i) => (
                            <p key={i} className="text-xs">
                                <span className="text-muted-foreground">{fmt(n.at)} · {n.by || 'Staff'}: </span>{n.text}
                            </p>
                        ))}
                    </div>
                )}

                {open || req.status === 'done' ? (
                    <div className="space-y-2">
                        <Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2}
                            placeholder="Add a note (optional)" className="text-sm" />
                        <div className="flex flex-wrap gap-2">
                            {next && (
                                <Button disabled={busy} onClick={() => setStatus(next.to)} className="flex-1 min-w-[140px] h-11">
                                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : next.label}
                                </Button>
                            )}
                            {canNeedFurtherRepairs(req.status) && (
                                <Button disabled={busy} variant="outline" onClick={() => setStatus('further_repairs')}
                                    className="flex-1 min-w-[140px] h-11 border-red-400 text-red-700 hover:bg-red-50">
                                    <AlertTriangle className="h-4 w-4 mr-1.5" /> Further repairs necessary
                                </Button>
                            )}
                            {note.trim() && (
                                <Button disabled={busy} variant="secondary" onClick={addNote} className="h-11">Save note only</Button>
                            )}
                            <label className={cn(
                                'inline-flex h-11 items-center gap-2 rounded-md border px-3 text-sm cursor-pointer',
                                (photoBusy || req.photoCount >= 8) && 'opacity-50 pointer-events-none')}>
                                {photoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                                {req.photoCount > 0 ? `Photo (${req.photoCount})` : 'Photo'}
                                <input type="file" accept="image/*" capture="environment" className="hidden"
                                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; addPhoto(f); }} />
                            </label>
                        </div>
                    </div>
                ) : null}
            </CardContent>
        </Card>
    );
};

const GroundsView = ({ link }) => {
    const [state, setState] = useState({ loading: true, error: '', data: null });
    const [filter, setFilter] = useState('open');

    const load = useCallback(async () => {
        if (!link) { setState({ loading: false, error: 'This link is not valid.', data: null }); return; }
        const { data, error } = await supabase.rpc('get_notify_grounds', {
            p_show_id: link.showId, p_contact_id: link.contactId, p_secret: link.secret,
        });
        if (error) {
            console.error('get_notify_grounds failed:', error);
            setState({ loading: false, error: 'This link is not valid, or it is no longer active.', detail: error.message || '', data: null });
        }
        else setState({ loading: false, error: '', data });
    }, [link]);

    useEffect(() => { load(); }, [load]);

    const requests = state.data?.requests || [];
    const shown = requests.filter(r => filter === 'open' ? isOpenStatus(r.status) : true);

    return (
        <>
            <Helmet><title>Grounds requests</title><meta name="robots" content="noindex" /></Helmet>
            <div className="min-h-screen bg-muted/30">
                <div className="mx-auto max-w-2xl px-4 py-6 space-y-4">
                    <div className="flex items-center gap-2">
                        <Wrench className="h-5 w-5 text-primary" />
                        <div className="min-w-0">
                            <h1 className="text-lg font-bold leading-tight">Grounds requests</h1>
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
                                Hi {state.data.contactName || 'there'}. Tap a button when you start, and when the work is done. Everything is time-stamped.
                            </p>
                            <div className="flex gap-2">
                                {[['open', 'Open'], ['all', 'All']].map(([k, label]) => (
                                    <Button key={k} size="sm" variant={filter === k ? 'default' : 'outline'} onClick={() => setFilter(k)}>
                                        {label} ({k === 'open' ? requests.filter(r => isOpenStatus(r.status)).length : requests.length})
                                    </Button>
                                ))}
                            </div>
                            {shown.length === 0 ? (
                                <Card><CardContent className="py-10 text-center space-y-2">
                                    <CheckCircle2 className="h-7 w-7 mx-auto text-emerald-600" />
                                    <p className="font-medium">No open requests right now.</p>
                                </CardContent></Card>
                            ) : (
                                <div className="space-y-3">
                                    {shown.map(r => <RequestCard key={r.id} req={r} link={link} onChanged={load} />)}
                                </div>
                            )}
                        </>
                    )}
                </div>
            </div>
        </>
    );
};

// One private link per person. A person may look after supplies (Hay, Shavings...), grounds
// requests, or both (then two tabs). The link itself is checked again, on the server, by every
// function the page calls.
const NotifyLinkPage = () => {
    const { token } = useParams();
    const link = useMemo(() => parseNotifyToken(token), [token]);
    const [info, setInfo] = useState(link ? null : { hasSupply: false, hasGrounds: true });
    const [tab, setTab] = useState(null);

    useEffect(() => {
        if (!link) return undefined;
        let cancelled = false;
        (async () => {
            const { data, error } = await supabase.rpc('notify_link_info', {
                p_show_id: link.showId, p_contact_id: link.contactId, p_secret: link.secret,
            });
            if (cancelled) return;
            if (error || !data) {
                // Not deployed yet, or a wrong link: fall back to the old single-purpose check.
                const { data: supplyName } = await supabase.rpc('notify_supply_contact', {
                    p_show_id: link.showId, p_contact_id: link.contactId, p_secret: link.secret,
                });
                if (!cancelled) setInfo(supplyName ? { hasSupply: true, hasGrounds: false } : { hasSupply: false, hasGrounds: true });
                return;
            }
            setInfo({ hasSupply: !!data.hasSupply, hasGrounds: !!data.hasGrounds });
        })();
        return () => { cancelled = true; };
    }, [link]);

    if (!info) {
        return <div className="flex min-h-screen justify-center pt-24"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
    }
    const both = info.hasSupply && info.hasGrounds;
    const active = tab || (info.hasSupply ? 'supply' : 'grounds');
    return (
        <>
            {both && (
                <div className="bg-background border-b">
                    <div className="mx-auto max-w-2xl px-4 py-2 flex gap-2">
                        {[['supply', 'Supply orders'], ['grounds', 'Grounds requests']].map(([k, label]) => (
                            <Button key={k} size="sm" variant={active === k ? 'default' : 'outline'} onClick={() => setTab(k)}>{label}</Button>
                        ))}
                    </div>
                </div>
            )}
            {active === 'supply' ? <NotifySupplyView link={link} /> : <GroundsView link={link} />}
        </>
    );
};

export default NotifyLinkPage;
