import React, { useMemo, useState } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Globe2, Loader2 } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import {
    COMMON_TIME_ZONES, allTimeZones, resolveShowTimeZone, formatInZone, isValidTimeZone,
} from '@/lib/showTimeZone';

// Show time zone (Robert 12-16): the time zone the show happens in. Every time in emails, the
// staff pages and the calendar is written in it, so a request made at 3:42 PM at the show reads
// 3:42 PM for everyone, wherever they are. Saved at project_data.showTimeZone.
// `value` is the saved zone (may be empty for a show that never set one); `onSave(zone)` writes it.
const ShowTimeZoneCard = ({ value, onSave }) => {
    const { toast } = useToast();
    const [saving, setSaving] = useState(false);
    const isSet = isValidTimeZone(value);
    const current = resolveShowTimeZone({ showTimeZone: value });
    const commonIds = useMemo(() => new Set(COMMON_TIME_ZONES.map(z => z.id)), []);
    const others = useMemo(() => allTimeZones().filter(z => !commonIds.has(z)), [commonIds]);

    const change = async (zone) => {
        if (!zone || zone === value) return;
        setSaving(true);
        try {
            await onSave(zone);
            toast({ title: 'Show time zone saved', description: `Times now follow ${zone.replace(/_/g, ' ')}.` });
        } catch (error) {
            toast({ title: 'Could not save', description: error.message, variant: 'destructive' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Card className="border-l-4 border-l-teal-500">
            <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-lg">
                    <Globe2 className="h-5 w-5 text-teal-600" /> Show time zone
                    {saving && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
                </CardTitle>
                <CardDescription>
                    The time zone where the show is held. Times in emails, staff pages and the calendar use it,
                    so everyone reads the same clock.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
                <select
                    value={isSet ? value : ''}
                    disabled={saving}
                    onChange={(e) => change(e.target.value)}
                    className="h-9 w-full max-w-md rounded-md border bg-background px-3 text-sm"
                    aria-label="Show time zone"
                >
                    {!isSet && <option value="" disabled>Choose the show's time zone…</option>}
                    <optgroup label="Common">
                        {COMMON_TIME_ZONES.map(z => <option key={z.id} value={z.id}>{z.label}</option>)}
                    </optgroup>
                    {others.length > 0 && (
                        <optgroup label="All other time zones">
                            {others.map(z => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
                        </optgroup>
                    )}
                </select>
                <p className="text-xs text-muted-foreground">
                    {isSet
                        ? <>Right now at the show it is <span className="font-medium text-foreground">{formatInZone(new Date().toISOString(), current)}</span>.</>
                        : <>Not chosen yet. Until you pick one, times follow each person's own device clock
                            (now: <span className="font-medium text-foreground">{formatInZone(new Date().toISOString(), current)}</span>).</>}
                </p>
            </CardContent>
        </Card>
    );
};

export default ShowTimeZoneCard;
