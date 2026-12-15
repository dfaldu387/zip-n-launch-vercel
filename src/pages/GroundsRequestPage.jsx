import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Loader2, Wrench, ArrowLeft, CheckCircle2, Lock, Camera } from 'lucide-react';

import Navigation from '@/components/Navigation';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { shrinkPhoto, newPhotoName } from '@/lib/shrinkPhoto';

// "Report a grounds problem" (Robert 2026-12-11). A customer tells the show office about a
// problem at their stall. It only works while the office has switched Grounds requests on and
// today is between move-in and move-out - the database checks that too, so a saved link cannot
// be used outside the show. The request lands in Housing -> Grounds Maintenance and under the
// stall in the Master List.

const isValidEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim());

const GroundsRequestPage = () => {
    const { showId } = useParams();
    const { toast } = useToast();
    const [loading, setLoading] = useState(true);
    const [open, setOpen] = useState(false);
    const [barns, setBarns] = useState([]);
    const [sending, setSending] = useState(false);
    const [done, setDone] = useState(null);
    const [photo, setPhoto] = useState(null);
    const [form, setForm] = useState({ title: '', details: '', barn: '', stall: '', name: '', email: '', phone: '' });

    useEffect(() => {
        let cancelled = false;
        (async () => {
            try {
                const { data: isOpen } = await supabase.rpc('grounds_requests_open', { p_id: showId });
                if (cancelled) return;
                setOpen(isOpen === true);
                // Barn names for the dropdown (only when the stalling chart is published).
                const { data: chart } = await supabase.rpc('get_public_stalling_chart', { p_show_id: showId });
                if (!cancelled) setBarns((chart?.barns || []).map((b) => b.name).filter(Boolean));
            } catch { /* keep the text box */ } finally {
                if (!cancelled) setLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [showId]);

    const set = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));
    const canSend = useMemo(
        () => form.title.trim() && form.name.trim() && isValidEmail(form.email) && (form.stall.trim() || form.barn.trim()),
        [form],
    );

    const submit = async () => {
        if (!canSend) {
            toast({ title: 'Please complete the form', description: 'Tell us what is wrong, where, and your name and email.', variant: 'destructive' });
            return;
        }
        setSending(true);
        try {
            const { data, error } = await supabase.rpc('submit_grounds_request', {
                p_show_id: showId,
                p_title: form.title,
                p_details: form.details,
                p_barn: form.barn,
                p_stall: form.stall,
                p_name: form.name,
                p_email: form.email,
                p_phone: form.phone,
            });
            if (error) throw error;
            // The request is saved; a mail problem must not look like a failed request.
            try { await supabase.functions.invoke('send-grounds-request-email', { body: { requestId: data, kind: 'received', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } }); }
            catch (mailErr) { console.error('Grounds request email failed:', mailErr); }
            // Tell the show's At-show grounds contacts (Notification Settings). Never blocks the request.
            try { await supabase.functions.invoke('send-contact-notice', { body: { kind: 'grounds_request', requestId: data, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } }); }
            catch (noticeErr) { console.error('Contact notice failed:', noticeErr); }
            // Optional photo. The request is already saved, so a photo problem is only a note.
            let photoSaved = null;
            if (photo) {
                try {
                    const blob = await shrinkPhoto(photo);
                    const name = newPhotoName();
                    const { error: upErr } = await supabase.storage.from('grounds-photos')
                        .upload(`${showId}/${data}/customer/${name}`, blob, { contentType: 'image/jpeg' });
                    if (upErr) throw upErr;
                    const { error: recErr } = await supabase.rpc('add_grounds_photo', {
                        p_show_id: showId, p_request_id: data, p_credential: 'customer', p_file: name,
                    });
                    if (recErr) throw recErr;
                    photoSaved = true;
                } catch (photoErr) {
                    console.error('Grounds photo failed:', photoErr);
                    photoSaved = false;
                }
            }
            setDone({ id: data, email: form.email.trim(), photoSaved });
        } catch (err) {
            toast({ title: 'Could not send the request', description: err.message || 'Please try again.', variant: 'destructive' });
        } finally {
            setSending(false);
        }
    };

    return (
        <>
            <Helmet><title>Report a grounds problem</title></Helmet>
            <Navigation />
            <div className="container mx-auto max-w-2xl px-4 py-8 space-y-4">
                <Button asChild variant="ghost" size="sm" className="gap-1.5">
                    <Link to={`/event-detail/${showId}`}><ArrowLeft className="h-4 w-4" /> Back to event</Link>
                </Button>

                {loading ? (
                    <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
                ) : !open ? (
                    <Card><CardContent className="py-10 text-center space-y-2">
                        <Lock className="h-6 w-6 mx-auto text-muted-foreground" />
                        <p className="font-medium">Grounds requests are not open right now.</p>
                        <p className="text-sm text-muted-foreground">They are available during the show, from move-in to move-out.</p>
                    </CardContent></Card>
                ) : done ? (
                    <Card><CardContent className="py-10 text-center space-y-2">
                        <CheckCircle2 className="h-8 w-8 mx-auto text-emerald-600" />
                        <p className="text-lg font-semibold">Request sent</p>
                        <p className="text-sm text-muted-foreground">The show office has your request. We will email <strong>{done.email}</strong> when it is received and again when it is repaired.</p>
                        {done.photoSaved === false && <p className="text-xs text-amber-700">Your photo could not be uploaded, but your request was sent.</p>}
                        <Button asChild variant="outline" className="mt-2"><Link to={`/event-detail/${showId}`}>Back to event</Link></Button>
                    </CardContent></Card>
                ) : (
                    <Card>
                        <CardHeader>
                            <CardTitle className="flex items-center gap-2"><Wrench className="h-5 w-5" /> Report a grounds problem</CardTitle>
                            <CardDescription>Something broken or not working at your stall? Tell the show office.</CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4">
                            <div className="space-y-1">
                                <Label htmlFor="gr-title">What is the problem? *</Label>
                                <Input id="gr-title" maxLength={160} value={form.title} onChange={set('title')} placeholder="e.g., Water tap is broken" />
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                    <Label htmlFor="gr-barn">Barn / area</Label>
                                    {barns.length > 0 ? (
                                        <select id="gr-barn" value={form.barn} onChange={set('barn')} className="h-10 w-full rounded-md border bg-background px-3 text-sm">
                                            <option value="">Choose…</option>
                                            {barns.map((b) => <option key={b} value={b}>{b}</option>)}
                                        </select>
                                    ) : (
                                        <Input id="gr-barn" maxLength={80} value={form.barn} onChange={set('barn')} placeholder="e.g., Barn B" />
                                    )}
                                </div>
                                <div className="space-y-1">
                                    <Label htmlFor="gr-stall">Stall number</Label>
                                    <Input id="gr-stall" maxLength={20} value={form.stall} onChange={set('stall')} placeholder="e.g., 24" />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="gr-details">More details</Label>
                                <Textarea id="gr-details" rows={3} maxLength={2000} value={form.details} onChange={set('details')} />
                            </div>
                            <div className="space-y-1">
                                <Label>Photo <span className="text-muted-foreground font-normal">(optional)</span></Label>
                                <label className="inline-flex h-10 items-center gap-2 rounded-md border px-3 text-sm cursor-pointer">
                                    <Camera className="h-4 w-4" />
                                    {photo ? 'Change photo' : 'Add a photo'}
                                    <input type="file" accept="image/*" className="hidden"
                                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setPhoto(f); }} />
                                </label>
                                {photo && <p className="text-xs text-emerald-700">{photo.name} will be sent with your request.</p>}
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="space-y-1">
                                    <Label htmlFor="gr-name">Your name *</Label>
                                    <Input id="gr-name" maxLength={120} value={form.name} onChange={set('name')} />
                                </div>
                                <div className="space-y-1">
                                    <Label htmlFor="gr-phone">Phone</Label>
                                    <Input id="gr-phone" type="tel" maxLength={40} value={form.phone} onChange={set('phone')} />
                                </div>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="gr-email">Email *</Label>
                                <Input id="gr-email" type="email" maxLength={120} value={form.email} onChange={set('email')} />
                                {form.email.trim() && !isValidEmail(form.email)
                                    ? <p className="text-xs text-destructive">Please enter a valid email address.</p>
                                    : <p className="text-xs text-muted-foreground">We email you when it is received and when it is repaired.</p>}
                            </div>
                            <Button type="button" className="w-full" disabled={sending || !canSend} onClick={submit}>
                                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send request'}
                            </Button>
                        </CardContent>
                    </Card>
                )}
            </div>
        </>
    );
};

export default GroundsRequestPage;
