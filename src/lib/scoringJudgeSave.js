import { supabase } from '@/lib/supabaseClient';
import { buildShowScoringRows, loadScoredKeys } from '@/hooks/useShowScoringClasses';
import { loadJudgeLinks, refreshJudgeSheets } from '@/lib/scoringJudgeLinks';

/**
 * Save a change to who judges what. The show and the saved scores are read again first, so nothing
 * newer is lost or hidden. change(projectData) returns the new project_data. onSaved gets the new
 * show and scored keys as soon as they are stored.
 * @returns {{ linksUpdated: boolean }} judges who already have a link get their new class list.
 */
export const saveJudgeChoices = async ({ show, book, change, onSaved }) => {
  const [{ data: latest, error: readError }, scored] = await Promise.all([
    supabase.from('projects').select('project_data').eq('id', show.id).single(),
    loadScoredKeys(show.id),
  ]);
  if (readError) throw readError;
  if (!scored) throw new Error('Could not check saved scores.');
  const project_data = change(latest.project_data || {});
  const { data: saved, error } = await supabase.from('projects').update({ project_data }).eq('id', show.id).select('id');
  if (error) throw error;
  if (!saved?.length) throw new Error('You do not have permission to change this show.');
  const next = { ...show, project_data };
  onSaved(next, scored);
  try {
    await refreshJudgeSheets(show.id, buildShowScoringRows(next, book, scored), await loadJudgeLinks(show.id), book);
    return { linksUpdated: true };
  } catch (linkError) {
    console.error('Could not update judge links:', linkError);
    return { linksUpdated: false };
  }
};
