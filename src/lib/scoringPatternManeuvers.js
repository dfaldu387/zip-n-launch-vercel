// Scoring Portal (D4): the maneuvers of a class come from the pattern chosen for its group.
//
//   score-sheet row (discipline + class + Go)
//     -> the pattern group in the book that holds that class
//     -> the pattern chosen for that group (patternSelections)
//     -> its steps in tbl_maneuvers
//
// Anything we cannot resolve (no pattern chosen, judge-assigned, custom upload, original
// "op:" pattern) returns null, and the sheet keeps its sample list with a note.
import { extractDivisionName } from '@/lib/scoringClasses';
import { getPatternSelectionForAssoc } from '@/lib/patternSelectionHelpers';
import { patternSelectionStatus, selectionPatternRef, toLibraryPatternId } from '@/lib/patternEntryStatus';

const norm = (v) => String(v || '').trim().toLowerCase();

const patternIdOf = (selection) => {
  if (selection == null) return null;
  if (typeof selection === 'number' || typeof selection === 'string') return selection;
  if (typeof selection === 'object') return selection.patternId ?? selection.pattern_id ?? selection.id ?? null;
  return null;
};

/** The saved selection of the group that holds this score-sheet row, or null. */
const findSelectionForRow = (bookData, row) => {
  const disciplines = bookData?.disciplines || [];
  if (!row?.divisionName || disciplines.length === 0) return null;

  // Division ids repeat across disciplines, so the discipline id comes first.
  let dIdx = disciplines.findIndex((d) => row.disciplineId != null && d.id === row.disciplineId);
  if (dIdx === -1) dIdx = disciplines.findIndex((d) => norm(d.name) === norm(row.disciplineName));
  if (dIdx === -1) return null;
  const discipline = disciplines[dIdx];
  const all = bookData?.patternSelections || {};
  const selections = all[discipline.id] ?? all[dIdx];
  if (!selections) return null;

  const wantName = norm(row.divisionName);
  const wantAssoc = norm(row.associationId);
  const groups = discipline.patternGroups || [];
  for (let gIdx = 0; gIdx < groups.length; gIdx += 1) {
    const group = groups[gIdx];
    const holdsClass = (group.divisions || []).some((div) => {
      if (norm(extractDivisionName(div)) !== wantName) return false;
      if (typeof div === 'object' && div) {
        const divAssoc = norm(div.assocId || div.association_id || div.association);
        if (wantAssoc && divAssoc && divAssoc !== wantAssoc) return false;
        if (row.goNumber && div.goNumber && div.goNumber !== row.goNumber) return false;
      }
      return true;
    });
    if (!holdsClass) continue;
    const assoc = row.associationId || null;
    const selection = getPatternSelectionForAssoc(selections, group.id, assoc)
      ?? getPatternSelectionForAssoc(selections, gIdx, assoc)
      ?? getPatternSelectionForAssoc(selections, String(gIdx), assoc);
    const id = patternIdOf(selection);
    if (selection != null && (typeof selection === 'object' || (id !== null && id !== ''))) return selection;
  }
  return null;
};

/** The pattern id chosen for the group that holds this score-sheet row, or null. */
export const findPatternIdForRow = (bookData, row) => {
  const id = patternIdOf(findSelectionForRow(bookData, row));
  return id === '' ? null : id;
};

/** True when the class runs a custom pattern (requested, or uploaded as a file). */
export const isCustomPatternRow = (bookData, row) => (
  ['uploaded', 'custom_awaiting'].includes(patternSelectionStatus(findSelectionForRow(bookData, row)))
);

/**
 * What the judge can look at for this class's pattern:
 * { kind: 'image' | 'pdf' | 'none', url, note }. Uploaded file first, then the library
 * image (tbl_pattern_media, then tbl_patterns), then an "op:" original pattern's preview.
 */
export const patternPreviewForRow = async (supabase, bookData, row) => {
  const selection = findSelectionForRow(bookData, row);
  const fileUrl = selection?.uploadedFileUrl;
  if (fileUrl) {
    return { kind: /\.pdf(\?|#|$)/i.test(fileUrl) ? 'pdf' : 'image', url: fileUrl };
  }
  const ref = selectionPatternRef(selection);
  if (String(ref ?? '').startsWith('op:')) {
    const { data } = await supabase.from('patterns').select('preview_image_url').eq('id', String(ref).slice(3)).maybeSingle();
    if (data?.preview_image_url) return { kind: 'image', url: data.preview_image_url };
    return { kind: 'none', note: 'This pattern has no preview image.' };
  }
  const id = toLibraryPatternId(ref);
  if (id !== null) {
    const { data: media } = await supabase.from('tbl_pattern_media').select('image_url').eq('pattern_id', id).limit(5);
    const hit = (media || []).find((m) => m.image_url);
    if (hit) return { kind: 'image', url: hit.image_url };
    const { data: pat } = await supabase.from('tbl_patterns').select('image_url, url').eq('id', id).maybeSingle();
    const url = pat?.image_url || pat?.url;
    if (url) return { kind: 'image', url };
    return { kind: 'none', note: 'This pattern has no preview image.' };
  }
  if (selection?.type === 'customRequest') return { kind: 'none', note: 'Custom pattern: the file has not been uploaded yet.' };
  if (selection?.type === 'judgeAssigned') return { kind: 'none', note: 'The judge has not chosen the pattern yet.' };
  return { kind: 'none', note: 'No pattern is linked to this class.' };
};

/**
 * The step wording of a pattern, in order, or null when there is none to show.
 * Only numeric (library) patterns have steps; "op:" original patterns do not.
 */
export const fetchPatternManeuvers = async (supabase, patternId) => {
  const id = Number(patternId);
  if (patternId === null || patternId === undefined || patternId === '' || !Number.isFinite(id)) return null;
  const { data, error } = await supabase.from('tbl_maneuvers').select('step_no, instruction').eq('pattern_id', id).order('step_no');
  if (error || !Array.isArray(data)) return null;
  const steps = data.map((m) => String(m.instruction || '').trim()).filter(Boolean);
  return steps.length > 0 ? steps : null;
};

/** Both steps in one call: the maneuvers for a score-sheet row, or null. */
export const maneuversForRow = async (supabase, bookData, row) => {
  const patternId = findPatternIdForRow(bookData, row);
  if (patternId === null) return null;
  return fetchPatternManeuvers(supabase, patternId);
};
