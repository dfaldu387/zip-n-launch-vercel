// Custom pattern classes have no stored steps, so the sheet's columns are the numbers
// 1-12. Each number can carry the judge's own wording, or be hidden when the pattern
// is shorter. Scores are saved by column position: change only before scoring starts.
export const CUSTOM_MANEUVER_COUNT = 12;

export const readCustomConfig = (raw) => ({
  labels: Array.from({ length: CUSTOM_MANEUVER_COUNT }, (_, i) => String(raw?.labels?.[i] ?? '')),
  off: Array.isArray(raw?.off) ? raw.off.map(Number).filter((n) => n >= 1 && n <= CUSTOM_MANEUVER_COUNT) : [],
});

/** Column headings: "4" or "4. Walk to cone". A number keeps its value when others are hidden. */
export const customColumns = (raw) => {
  const { labels, off } = readCustomConfig(raw);
  return labels
    .map((label, i) => ({ n: i + 1, label: label.trim() }))
    .filter(({ n }) => !off.includes(n))
    .map(({ n, label }) => (label ? `${n}. ${label}` : String(n)));
};

/** True once a horse has a maneuver score or a penalty. */
export const hasScoring = (entries) => (entries || []).some((e) => (
  (e.maneuver_scores || []).some((v) => v !== null && v !== '' && v !== undefined)
  || (e.penalties || []).length > 0
));
