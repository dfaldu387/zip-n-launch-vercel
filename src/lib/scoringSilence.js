// A silenced judge stays on the class and keeps their scores, but is not counted: not in the
// placings between judges, the overall result, "judges done" or the public Results page.
// Saved on the show: scoringSilenced = { classKey: [judge names] }.

export const silencedNames = (showData, classKey) => showData?.scoringSilenced?.[classKey] || [];

export const isSilencedRow = (showData, row) => !!row.judgeName && silencedNames(showData, row.classKey).includes(row.judgeName);

/** Returns the new project_data. */
export const setSilenced = (data, classKey, judgeName, on) => {
  const others = silencedNames(data, classKey).filter((n) => n !== judgeName);
  const all = { ...(data.scoringSilenced || {}) };
  const names = on ? [...others, judgeName] : others;
  if (names.length) all[classKey] = names;
  else delete all[classKey];
  return { ...data, scoringSilenced: all };
};

/** The judges of one class, each with their letter position, so hiding one never renames the others. */
export const withSeats = (judges) => judges.map((j, seat) => ({ ...j, seat }));

/** The counted judges and their sheets (sheets run in the same order as judges). */
export const countedOnly = (judges, sheets) => ({
  judges: judges.filter((j) => !j.isSilenced),
  sheets: sheets.filter((_, i) => !judges[i]?.isSilenced),
});
