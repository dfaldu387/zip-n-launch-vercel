import React from 'react';
import { AlertCircle, Copy, ExternalLink, Link as LinkIcon, ScanLine } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';

// The public booking link, shown in Stalling & Grounds Manager and on the
// Event & Public Branding page.
const BookingLinkCard = ({ show }) => {
    const { toast } = useToast();
    const stalling = show?.project_data?.stallingService || {};
    const inventoryCount =
        (stalling.barns?.length || 0) +
        (stalling.rvAreas?.length || 0) +
        (stalling.supportSpaces?.length || 0) +
        (stalling.supplies?.length || 0);
    const publicUrl = `${window.location.origin}/show/${show.id}/book`;
    const showPageUrl = `${window.location.origin}/show/${show.id}`;

    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(publicUrl);
            toast({ title: 'Link copied!', description: 'Share this URL with your exhibitors.' });
        } catch {
            toast({ title: 'Copy failed', description: 'Please copy the link manually.', variant: 'destructive' });
        }
    };

    if (inventoryCount === 0) {
        return (
            <Card className="mb-6 border-dashed">
                <CardContent className="py-4 text-sm text-muted-foreground flex items-center gap-2">
                    <AlertCircle className="h-4 w-4" />
                    Add barns, RV areas, or supplies in Stalling &amp; Grounds Manager — then your exhibitors can reserve online.
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="mb-6 border-2 border-primary/30 bg-primary/5">
            <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                    <LinkIcon className="h-4 w-4 text-primary" /> Public Booking Link
                </CardTitle>
                <CardDescription className="text-xs">
                    Share this URL on your website, social media, or email so exhibitors can book online and pay with Stripe.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
                <div className="flex items-center gap-2">
                    <Input readOnly value={publicUrl} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
                    <Button type="button" variant="default" size="sm" onClick={copyLink}>
                        <Copy className="h-3.5 w-3.5 mr-1" /> Copy
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => window.open(publicUrl, '_blank')}>
                        <ExternalLink className="h-3.5 w-3.5 mr-1" /> Open
                    </Button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground border-t pt-3">
                    <div className="flex items-center gap-2 min-w-0">
                        <span>Show details page:</span>
                        <a href={showPageUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-mono break-all">
                            {showPageUrl}
                        </a>
                    </div>
                    <a
                        href={`/horse-show-manager/check-in/${show.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 transition text-xs font-semibold flex-shrink-0"
                        title="Open check-in kiosk in new tab (great for tablets at the show entrance)"
                    >
                        <ScanLine className="h-3.5 w-3.5" /> Open Check-In Kiosk
                    </a>
                </div>
            </CardContent>
        </Card>
    );
};

export default BookingLinkCard;
