import React, { useState, useEffect, useMemo } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Bell, Plus, Trash2, Loader2, Check, Link2 } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import {
    PHASES, FIXED_ROWS, normalizeContacts, contactsForRow, makeContact, prepareForSave, isValidEmail,
    contactNeedsLink, buildNotifyUrl,
} from '@/lib/notificationContacts';

const ContactLine = ({ contact, onChange, onRemove, link, onCopy }) => {
    const emailBad = contact.email.trim() !== '' && !isValidEmail(contact.email);
    return (
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1.2fr_1fr_auto] gap-2 items-center">
            <Input value={contact.name} placeholder="Name"
                onChange={(e) => onChange({ name: e.target.value })} />
            <Input value={contact.email} placeholder="Email" type="email"
                className={emailBad ? 'border-red-400' : ''}
                onChange={(e) => onChange({ email: e.target.value })} />
            <Input value={contact.phone} placeholder="Phone (optional)"
                onChange={(e) => onChange({ phone: e.target.value })} />
            <Button type="button" variant="ghost" size="icon" onClick={onRemove} aria-label="Remove contact">
                <Trash2 className="h-4 w-4 text-muted-foreground" />
            </Button>
            {contactNeedsLink(contact) && (
                <div className="sm:col-span-4 flex items-center gap-2 -mt-1 pb-1">
                    {link ? (
                        <>
                            <Button type="button" variant="outline" size="sm" onClick={() => onCopy(link)}>
                                <Link2 className="h-3.5 w-3.5 mr-1" /> Copy private link
                            </Button>
                            <span className="text-[11px] text-muted-foreground">No password needed. Anyone with this link can update this contact's items.</span>
                        </>
                    ) : (
                        <span className="text-[11px] text-muted-foreground">The private link appears after you click Save contacts.</span>
                    )}
                </div>
            )}
        </div>
    );
};

const Row = ({ label, note, contacts, onAdd, onChange, onRemove, linkFor, onCopy }) => (
    <div className="py-3 border-b last:border-b-0">
        <div className="flex items-center justify-between gap-3 mb-2">
            <div className="min-w-0">
                <p className="text-sm font-semibold">{label}</p>
                {note && <p className="text-[11px] text-muted-foreground">{note}</p>}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onAdd}>
                <Plus className="h-3.5 w-3.5 mr-1" /> Add contact
            </Button>
        </div>
        {contacts.length === 0 ? (
            <p className="text-xs text-muted-foreground">No contact yet.</p>
        ) : (
            <div className="space-y-2">
                {contacts.map(c => (
                    <ContactLine key={c.id} contact={c}
                        onChange={(patch) => onChange(c.id, patch)}
                        onRemove={() => onRemove(c.id)}
                        link={linkFor(c)} onCopy={onCopy} />
                ))}
            </div>
        )}
    </div>
);

// Notification Settings: who gets which email, before the show and at the show.
// `onSave(nextList)` writes project_data.notificationContacts.
const NotificationSettingsPanel = ({ saved, secrets, showId, supplies = [], onSave }) => {
    const { toast } = useToast();
    const [draft, setDraft] = useState(() => normalizeContacts(saved));
    const [isSaving, setIsSaving] = useState(false);

    // If the saved list changes from outside (another tab), refresh — but only
    // when nothing here has been edited yet.
    const savedJson = JSON.stringify(normalizeContacts(saved));
    const [baseJson, setBaseJson] = useState(savedJson);
    const dirty = JSON.stringify(draft) !== baseJson;
    useEffect(() => {
        if (!dirty && savedJson !== baseJson) {
            setDraft(normalizeContacts(saved));
            setBaseJson(savedJson);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [savedJson]);

    const supplyRows = useMemo(
        () => (supplies || []).filter(s => s && s.id && s.name).map(s => ({
            kind: 'supply', supplyId: s.id, label: s.name, note: 'Gets this item\'s order emails',
        })),
        [supplies],
    );

    const rowsFor = (phase) => [...(FIXED_ROWS[phase] || []), ...supplyRows];

    // A link only exists for a contact that is already saved (it has its secret).
    const savedIds = useMemo(() => new Set(normalizeContacts(saved).map(c => c.id)), [saved]);
    const linkFor = (c) => (
        savedIds.has(c.id) && secrets?.[c.id]
            ? buildNotifyUrl({ origin: window.location.origin, showId, contactId: c.id, secret: secrets[c.id] })
            : ''
    );
    const copyLink = async (url) => {
        try {
            await navigator.clipboard.writeText(url);
            toast({ title: 'Link copied', description: 'Paste it into a message to this contact.' });
        } catch {
            toast({ title: 'Could not copy', description: url, variant: 'destructive' });
        }
    };

    const add = (phase, kind, supplyId) => setDraft(d => [...d, makeContact(phase, kind, supplyId)]);
    const change = (id, patch) => setDraft(d => d.map(c => (c.id === id ? { ...c, ...patch } : c)));
    const remove = (id) => setDraft(d => d.filter(c => c.id !== id));

    const handleSave = async () => {
        const { kept, problems } = prepareForSave(draft);
        if (problems.length > 0) {
            toast({
                title: 'Check the email addresses',
                description: `${problems.length} contact${problems.length === 1 ? ' has' : 's have'} an email that is missing or not valid.`,
                variant: 'destructive',
            });
            return;
        }
        setIsSaving(true);
        try {
            await onSave(kept);
            setDraft(kept);
            setBaseJson(JSON.stringify(kept));
            toast({ title: 'Notification settings saved', description: `${kept.length} contact${kept.length === 1 ? '' : 's'} saved.` });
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
                        Choose who gets which email. Stall and RV contacts get reference emails only.
                        No prices or payment details are ever sent to these contacts.
                    </CardDescription>
                </CardHeader>
            </Card>

            {PHASES.map(phase => (
                <Card key={phase.id}>
                    <CardHeader className="pb-1">
                        <CardTitle className="text-base flex items-center gap-2">
                            {phase.label}
                            <Badge variant="outline" className="text-[10px]">
                                {draft.filter(c => c.phase === phase.id).length} contact{draft.filter(c => c.phase === phase.id).length === 1 ? '' : 's'}
                            </Badge>
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {rowsFor(phase.id).map(row => (
                            <Row key={`${phase.id}-${row.kind}-${row.supplyId || ''}`}
                                label={row.label} note={row.note}
                                contacts={contactsForRow(draft, phase.id, row.kind, row.supplyId)}
                                onAdd={() => add(phase.id, row.kind, row.supplyId)}
                                onChange={change} onRemove={remove}
                                linkFor={linkFor} onCopy={copyLink} />
                        ))}
                        {phase.id === 'at' && supplyRows.length === 0 && (
                            <p className="text-xs text-muted-foreground pt-2">
                                Add supply items under Inventory to set a contact for each item.
                            </p>
                        )}
                    </CardContent>
                </Card>
            ))}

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
