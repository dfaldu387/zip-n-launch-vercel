import React, { useState } from 'react';
import { Eye, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { db as supabase } from '@/lib/scoringDb';
import { patternPreviewForRow } from '@/lib/scoringPatternManeuvers';

/** "Preview pattern" button: opens the pattern linked to this class so the judge can check it. */
const ScoringPatternPreview = ({ sheet, bookData, readyPreview = null }) => {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState(null);

  const show = async () => {
    setOpen(true);
    setLoading(true);
    setPreview(null);
    try {
      setPreview(readyPreview || await patternPreviewForRow(supabase, bookData, sheet));
    } catch (err) {
      setPreview({ kind: 'none', note: `Could not load the pattern: ${err.message}` });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button size="sm" variant="outline" className="mt-3" onClick={show} disabled={!bookData && !readyPreview}>
        <Eye className="mr-1.5 h-4 w-4" />Preview pattern
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{sheet.disciplineName} · {sheet.divisionName}</DialogTitle>
            <DialogDescription>The pattern linked to this class.</DialogDescription>
          </DialogHeader>
          {loading ? (
            <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : preview?.kind === 'image' ? (
            <img src={preview.url} alt="Pattern" className="max-h-[70vh] w-full object-contain" />
          ) : preview?.kind === 'pdf' ? (
            <iframe src={preview.url} title="Pattern" className="h-[70vh] w-full rounded border" />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">{preview?.note || 'No pattern is linked to this class.'}</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
};

export default ScoringPatternPreview;
