// What a class group really has chosen for its pattern, for the Patterns list.
//
// A pattern number may only come from the saved selection. It must never be worked
// out from the class's position in the list: that opened an unrelated library
// pattern (Trail with nothing assigned downloaded another association's book).

/** Library (tbl_patterns) id held by a saved value, or null. "op:" and custom ids are not library ids. */
export const toLibraryPatternId = (value) => {
  if (typeof value === 'number') return value > 0 ? value : null;
  if (typeof value !== 'string' || /^(op:|custom)/i.test(value)) return null;
  if (/^\d+$/.test(value)) return Number(value) || null;
  // Older saves: string ids that carry a short number plus a long timestamp.
  const run = (value.match(/\d+/g) || []).find((m) => m.length <= 6);
  return run ? Number(run) || null : null;
};

/** The raw pattern reference inside a saved selection (number, string, or undefined). */
export const selectionPatternRef = (selection) => (
  selection && typeof selection === 'object'
    ? (selection.patternId ?? selection.pattern_id ?? selection.id)
    : selection
);

/** 'uploaded' | 'assigned' | 'custom_awaiting' | 'judge_awaiting' | 'not_assigned' */
export const patternSelectionStatus = (selection) => {
  if (selection?.uploadedFileUrl) return 'uploaded';
  const ref = selectionPatternRef(selection);
  if (String(ref ?? '').startsWith('op:') || toLibraryPatternId(ref) !== null) return 'assigned';
  if (selection?.type === 'customRequest') return 'custom_awaiting';
  if (selection?.type === 'judgeAssigned') return 'judge_awaiting';
  return 'not_assigned';
};

export const AWAITING_PATTERN_LABELS = {
  custom_awaiting: 'Custom Pattern - Awaiting Upload',
  judge_awaiting: 'Pattern to be Selected by Judge',
  not_assigned: 'Pattern Not Assigned',
};

export const isAwaitingPattern = (status) => Object.prototype.hasOwnProperty.call(AWAITING_PATTERN_LABELS, status);
