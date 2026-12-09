import React, { useEffect, useState } from 'react';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Trophy, EyeOff, Copy, ExternalLink, Check } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils';
import { isShowPublished } from '@/lib/showPublishing';
import { loadAutoPost, saveAutoPost } from '@/lib/scoringPosting';

// The Results Draft / Published switch. It is separate from the Event page, Housing,
// Pattern Book and the stalling chart. Publishing opens the public Results page and the
// "View Results" button on the event page; a class still shows there only after it is
// posted (Auto-post when every judge is done, or Mark Final).
const ResultsPublishCard = ({ show, onPublish, busy }) => {
    const { toast } = useToast();
    const published = isShowPublished(show);
    const resultsUrl = `${window.location.origin}/event-results/${show.id}`;

    // Auto-post lives in the Scoring Portal too; this is the same setting.
    const [auto, setAuto] = useState({ ready: false, on: false });
    useEffect(() => {
        let cancelled = false;
        loadAutoPost(show.id).then((r) => { if (!cancelled) setAuto({ ready: r.ok, on: r.on }); });
        return () => { cancelled = true; };
    }, [show.id]);

    const toggleAuto = async (on) => {
        setAuto((a) => ({ ...a, on }));
        const { error } = await saveAutoPost(show.id, on);
        if (error) {
            setAuto((a) => ({ ...a, on: !on }));
            toast({ title: 'Could not save the Auto-post setting', description: error.message, variant: 'destructive' });
            return;
        }
        toast({ title: on ? 'Auto-post is on' : 'Auto-post is off' });
    };

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(resultsUrl);
            toast({ title: 'Link copied' });
        } catch {
            toast({ title: 'Could not copy', description: resultsUrl, variant: 'destructive' });
        }
    };

    const set = (value) => {
        if (busy || (value === published && show?.project_data?.publicPage?.resultsPublished === value)) return;
        onPublish(value);
    };

    return (
        <Card className={cn('mb-6 border-2', published ? 'border-emerald-300 dark:border-emerald-800' : 'border-amber-300 dark:border-amber-800')}>
            <CardHeader className="pb-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-base">
                            {published ? <Trophy className="h-4 w-4 text-emerald-600" /> : <EyeOff className="h-4 w-4 text-amber-600" />}
                            Results page status
                        </CardTitle>
                        <CardDescription className="text-xs mt-1.5 max-w-xl">
                            {published
                                ? 'The public Results page is open and the View Results button shows on the event page. A class appears there once it is posted.'
                                : 'The public Results page is closed. Only you can preview it. The View Results button is hidden on the event page.'}
                            {' '}This switch is separate from the Event page, Housing, Pattern Book and the stalling chart.
                        </CardDescription>
                    </div>
                    <div className="inline-flex rounded-md border overflow-hidden shrink-0" role="group" aria-label="Results page status">
                        <Button
                            type="button" size="sm" disabled={busy}
                            variant={!published ? 'default' : 'ghost'}
                            className={cn('rounded-none h-9 px-4', !published && 'bg-amber-500 hover:bg-amber-500 text-white')}
                            onClick={() => set(false)}
                        >
                            Draft
                        </Button>
                        <Button
                            type="button" size="sm" disabled={busy}
                            variant={published ? 'default' : 'ghost'}
                            className={cn('rounded-none h-9 px-4', published && 'bg-emerald-600 hover:bg-emerald-600 text-white')}
                            onClick={() => set(true)}
                        >
                            {published && <Check className="h-3.5 w-3.5 mr-1" />} Published
                        </Button>
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                    <code className={cn('flex-1 min-w-[220px] truncate rounded border bg-muted px-2 py-1.5 text-xs', !published && 'opacity-60')}>{resultsUrl}</code>
                    <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5" onClick={copy}>
                        <Copy className="h-3.5 w-3.5" /> Copy
                    </Button>
                    <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => window.open(resultsUrl, '_blank')}>
                        <ExternalLink className="h-3.5 w-3.5" /> {published ? 'Open' : 'Preview'}
                    </Button>
                </div>
                {auto.ready && (
                    <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                        <input type="checkbox" className="h-4 w-4" checked={auto.on} onChange={(e) => toggleAuto(e.target.checked)} />
                        <span className="font-medium">Auto-post classes when all judges are done</span>
                        <span className="text-xs text-muted-foreground">{auto.on ? 'Live results: each class posts by itself' : 'Off: a class posts when you press Mark Final'}</span>
                    </label>
                )}
            </CardContent>
        </Card>
    );
};

export default ResultsPublishCard;
