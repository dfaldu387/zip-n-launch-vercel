// The class list on a judge's private page: search, status filter and pages.
export const PAGE_SIZE = 8;

export const STATUS_FILTERS = [['', 'All'], ['notstarted', 'Not started'], ['inprogress', 'In progress'], ['completed', 'Completed']];

export const judgeStatus = (s) => (s.completed ? 'completed' : s.horses > 0 ? 'inprogress' : 'notstarted');

/** Every typed word must be found; a number alone also matches the class number exactly. */
export const filterJudgeClasses = (sheets, { search = '', status = '', date = '' }, formatDate = (d) => d) => {
  const words = String(search).trim().toLowerCase().split(/\s+/).filter(Boolean);
  return sheets.filter((s) => {
    if (status && judgeStatus(s) !== status) return false;
    if (date && s.date !== date) return false;
    if (words.length === 1 && /^\d+$/.test(words[0])) return String(s.classNumber ?? '') === words[0];
    const text = [s.classNumber, s.disciplineName, s.divisionName, s.associationId, s.date ? formatDate(s.date) : '', s.goNumber ? `go ${s.goNumber}` : '']
      .join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
};

export const pageOf = (list, wanted, size = PAGE_SIZE) => {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const page = Math.min(pages, Math.max(1, wanted || 1));
  return { items: list.slice((page - 1) * size, page * size), page, pages };
};
