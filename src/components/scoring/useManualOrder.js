import { useCallback, useEffect, useState } from 'react';
import { db as supabase } from '@/lib/scoringDb';
import { useToast } from '@/components/ui/use-toast';

/**
 * The judge's hand-set order for tied exhibitors (scoring_class_settings.manual_order).
 * Loaded once, saved on every move. Only the manual_order column is written, so the
 * tiebreaker settings saved by the General sheet are left alone.
 */
export const useManualOrder = (showId, sheetKey) => {
  const { toast } = useToast();
  const [order, setOrder] = useState([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabase.from('scoring_class_settings')
        .select('manual_order').eq('show_id', showId).eq('sheet_key', sheetKey).maybeSingle();
      if (!cancelled) setOrder(Array.isArray(data?.manual_order) ? data.manual_order : []);
    })();
    return () => { cancelled = true; };
  }, [showId, sheetKey]);

  const save = useCallback(async (next) => {
    const before = order;
    setOrder(next);
    const { error } = await supabase.from('scoring_class_settings').upsert(
      { show_id: showId, sheet_key: sheetKey, manual_order: next, updated_at: new Date().toISOString() },
      { onConflict: 'show_id,sheet_key' },
    );
    if (error) {
      setOrder(before);
      toast({ title: 'Could not save the tie order', description: error.message, variant: 'destructive' });
    }
  }, [order, showId, sheetKey, toast]);

  return [order, save];
};
