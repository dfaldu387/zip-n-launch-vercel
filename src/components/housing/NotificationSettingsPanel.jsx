import React, { useState, useEffect, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Bell, Plus, Trash2, Loader2, Check, Link2, UserPlus } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import {
    buildPeople, makePerson, peopleToContacts, pickKey, isValidEmail, buildNotifyUrl,
} from '@/lib/notificationContacts';

// Notification Settings (Robert 2026-12-14): add the PERSON, then tick what they get.
// A person with several ticks gets ONE email and ONE private link.
// `onSave(flatContacts)` writes project_data.notificationContacts (+ secrets, in the page).

const PRE_FIXED = [
    { key: pickKey('pre', 'stalls'), label: 'Stalls' },
    { key: pickKey('pre', 'rv'), label: 'RV' },
];
const AT_FIXED = [
    { key: pickKey('at', 'grounds'), label: 'Grounds' },
];

const PersonCard = ({ person, supplyRows, link, onChange, onRemove, onCopy }) => {
    const [confirming, setConfirming] = useState(false);
    const emailBad = person.email.trim() !== '' && !isValidEmail(person.email);
    const toggle = (key) => onChange({
        picks: person.picks.includes(key) ? person.picks.filter(k => k !== key) : [...person.picks, key],
    });
    const needsLink = person.picks.some(k => k.includes('|supply|') || k.includes('|grounds|'));

    const Group = ({ title, phase, fixed }) => (
        <div>
            <p className="text-[11px] font-semibold uppercase text-muted-foreground mb-1.5">{title}</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
                {[...fixed, ...supplyRows.map(s => ({ key: pickKey(phase, 'supply', s.id), label: s.name }))].map(opt => (
                    <label key={opt.key} className="flex items-center gap-2 text-sm cursor-pointer">
                        <Checkbox checked={person.picks.includes(opt.key)} onCheckedChange={() => toggle(opt.key)} />
                        {opt.label}
                    </label>
                ))}
            </div>
        </div>
    );

    return (
        <div className="rounded-lg border p-3 space-y-3 bg-card">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.2fr_1fr_auto] gap-2 items-center">
                <Input value={person.name} placeholder="Name" onChange={(e) => onChange({ name: e.target.value })} />
                <Input value={person.email} placeholder="Email" type="email"
                    className={emailBad ? 'border-red-400' : ''}
                    onChange={(e) => onChange({ email: e.target.value })} />
                <Input value={person.phone} placeholder="Phone (optional)" onChange={(e) => onChange({ phone: e.target.value })} />
                {confirming ? (
                    <span className="flex items-center gap-1.5 text-[11px]">
                        <span className="text-red-700 font-medium">Remove?</span>
                        <Button type="button" size="sm" variant="destructive" className="h-7 px-2" onClick={onRemove}>Yes</Button>
                        <Button type="button" size="sm" variant="outline" className="h-7 px-2" onClick={() => setConfirming(false)}>No</Button>
                    </span>
                ) : (
                    <Button type="button" variant="ghost" size="icon" onClick={() => setConfirming(true)} aria-label="Remove contact">
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                )}
            </div>
            <Input value={person.relationship} placeholder="Relationship to the show (optional), e.g. Barn manager"
                onChange={(e) => onChange({ relationship: e.target.value })} />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <Group title="Pre-show" phase="pre" fixed={PRE_FIXED} />
                <Group title="At-show" phase="at" fixed={AT_FIXED} />
            </div>
            <p className="text-[11px] text-muted-foreground">
                {person.picks.length === 0
                    ? 'Tick at least one. This person gets one email with everything ticked.'
                    : 'One email is sent to this person with everything ticked.'}
            </p>

            {needsLink && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t">
                    {link ? (
                        <>
                            <Button type="button" variant="outline" size="sm" onClick={() => onCopy(link)}>
                                <Link2 className="h-3.5 w-3.5 mr-1" /> Copy private link
                            </Button>
                            <span className="text-[11px] text-muted-foreground">No password needed. Anyone with this link can update this person's items.</span>
                        </>
                    ) : (
                        <span className="text-[11px] text-muted-foreground">The private link appears after you click Save contacts.</span>
                    )}
                </div>
            )}
        </div>
    );
};

const NotificationSettingsPanel = ({ saved, secrets, showId, supplies = [], onSave }) => {
    const { toast } = useToast();
    const [people, setPeople] = useState(() => buildPeople(saved, secrets));
    const [isSaving, setIsSaving] = useState(false);

    // If the saved list changes from outside (another tab), refresh, but only when nothing here
    // has been edited yet.
    const snapshot = (list) => JSON.stringify(list.map(p => ({ ...p, ids: undefined, picks: [...p.picks].sort() })));
    const savedPeople = useMemo(() => buildPeople(saved, secrets), [saved, secrets]);
    const savedJson = useMemo(() => snapshot(savedPeople), [savedPeople]);
    const [baseJson, setBaseJson] = useState(savedJson);
    const dirty = snapshot(people) !== baseJson;
    useEffect(() => {
        if (!dirty && savedJson !== baseJson) {
            setPeople(savedPeople);
            setBaseJson(savedJson);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedJson]);

    const supplyRows = useMemo(
        () => (supplies || []).filter(s => s && s.id && s.name).map(s => ({ id: s.id, name: s.name })),
        [supplies],
    );

    // Boxes along the top: how many people get each thing, and a quick "Add contact".
    const boxes = useMemo(() => ([
        { id: 'stalls', label: 'Stalls', picks: [pickKey('pre', 'stalls')] },
        { id: 'rv', label: 'RV', picks: [pickKey('pre', 'rv')] },
        { id: 'grounds', label: 'Grounds', picks: [pickKey('at', 'grounds')] },
        ...supplyRows.map(s => ({ id: `s-${s.id}`, label: s.name, picks: [pickKey('pre', 'supply', s.id), pickKey('at', 'supply', s.id)] })),
    ]), [supplyRows]);

    const linkFor = (p) => (
        secrets?.[p.pid] && savedPeople.some(sp => sp.pid === p.pid)
            ? buildNotifyUrl({ origin: window.location.origin, showId, contactId: p.pid, secret: secrets[p.pid] })
            : ''
    );
    const copyLink = async (url) => {
        try {
            await navigator.clipboard.writeText(url);
            toast({ title: 'Link copied', description: 'Paste it into a message to this person.' });
        } catch {
            toast({ title: 'Could not copy', description: url, variant: 'destructive' });
        }
    };

    const addPerson = (picks = []) => setPeople(list => [...list, makePerson(picks)]);
    const change = (pid, patch) => setPeople(list => list.map(p => (p.pid === pid ? { ...p, ...patch } : p)));
    const remove = (pid) => setPeople(list => list.filter(p => p.pid !== pid));

    const handleSave = async () => {
        const { kept, problems } = peopleToContacts(people);
        if (problems.length > 0) {
            const noEmail = problems.filter(x => x.why === 'email').length;
            const noPick = problems.filter(x => x.why === 'picks').length;
            toast({
                title: 'Please check the contacts',
                description: [
                    noEmail ? `${noEmail} ${noEmail === 1 ? 'has' : 'have'} a missing or invalid email.` : '',
                    noPick ? `${noPick} ${noPick === 1 ? 'has' : 'have'} nothing ticked.` : '',
                ].filter(Boolean).join(' '),
                variant: 'destructive',
            });
            return;
        }
        setIsSaving(true);
        try {
            await onSave(kept);
            const nextPeople = buildPeople(kept, { ...(secrets || {}), ...Object.fromEntries(kept.map(c => [c.personId, 'x'])) });
            setPeople(nextPeople);
            setBaseJson(snapshot(nextPeople));
            toast({ title: 'Notification settings saved', description: `${nextPeople.length} ${nextPeople.length === 1 ? 'person' : 'people'} saved.` });
        } catch (error) {
            toast({ title: 'Could not save', description: error.message, variant: 'destructive' });
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="space-y-4">
            <Card className="border-l-4 border-l-blue-500">
                <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-lg">
                        <Bell className="h-5 w-5 text-blue-600" /> Notification Settings
                    </CardTitle>
                    <CardDescription>
                        Choose who gets email notifications. Stall, RV and supply contacts get reference emails when
                        purchases are made. No pricing or payment details are ever sent to these contacts.
                    </CardDescription>
                </CardHeader>
            </Card>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {boxes.map(b => {
                    const count = people.filter(p => b.picks.some(k => p.picks.includes(k))).length;
                    return (
                        <div key={b.id} className="rounded-xl border p-3 flex flex-col gap-2">
                            <p className="text-sm font-semibold truncate" title={b.label}>{b.label}</p>
                            <p className="text-xs text-muted-foreground">{count} {count === 1 ? 'contact' : 'contacts'}</p>
                            <Button type="button" variant="outline" size="sm" className="mt-auto" onClick={() => addPerson(b.picks)}>
                                <Plus className="h-3.5 w-3.5 mr-1" /> Add contact
                            </Button>
                        </div>
                    );
                })}
            </div>

            <Card>
                <CardHeader className="pb-2 flex flex-row items-center justify-between gap-3">
                    <CardTitle className="text-base">People ({people.length})</CardTitle>
                    <Button type="button" variant="outline" size="sm" onClick={() => addPerson([])}>
                        <UserPlus className="h-3.5 w-3.5 mr-1" /> Add contact
                    </Button>
                </CardHeader>
                <CardContent className="space-y-3">
                    {people.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                            No one yet. Click Add contact, fill in the name, email and phone, then tick what they get.
                        </p>
                    ) : people.map(p => (
                        <PersonCard key={p.pid} person={p} supplyRows={supplyRows} link={linkFor(p)}
                            onChange={(patch) => change(p.pid, patch)}
                            onRemove={() => remove(p.pid)} onCopy={copyLink} />
                    ))}
                    {supplyRows.length === 0 && (
                        <p className="text-xs text-muted-foreground">Add supply items under Inventory to choose them here.</p>
                    )}
                </CardContent>
            </Card>

            <div className="flex items-center justify-end gap-3">
                {dirty && <span className="text-xs text-amber-600">Unsaved changes</span>}
                {!dirty && <span className="text-xs text-emerald-600 flex items-center gap-1"><Check className="h-3.5 w-3.5" /> Saved</span>}
                <Button onClick={handleSave} disabled={isSaving || !dirty}>
                    {isSaving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                    Save contacts
                </Button>
            </div>
        </div>
    );
};

export default NotificationSettingsPanel;
