// Judge sets: a named group of judges (A, B, C) with its tiebreaker, put on many classes at once.
// Applying a set writes the same per-class picks as "Judges per class", so a class can still be
// changed by hand afterwards.

export const saveJudgeSet = (data, set) => {
    const sets = data.scoringJudgeSets || [];
    const clean = { ...set, tiebreaker: set.judges.length > 1 && set.judges.includes(set.tiebreaker) ? set.tiebreaker : '' };
    return {
        ...data,
        scoringJudgeSets: sets.some((s) => s.id === set.id) ? sets.map((s) => (s.id === set.id ? clean : s)) : [...sets, clean],
    };
};

export const removeJudgeSet = (data, id) => ({
    ...data,
    scoringJudgeSets: (data.scoringJudgeSets || []).filter((s) => s.id !== id),
});

export const applyJudgeSet = (data, set, classKeys) => {
    const scoringJudges = { ...(data.scoringJudges || {}) };
    const scoringTiebreakers = { ...(data.scoringTiebreakers || {}) };
    classKeys.forEach((key) => {
        scoringJudges[key] = [...set.judges];
        if (set.judges.length > 1 && set.judges.includes(set.tiebreaker)) scoringTiebreakers[key] = set.tiebreaker;
        else delete scoringTiebreakers[key];
    });
    return { ...data, scoringJudges, scoringTiebreakers };
};

/** One line per class of the portal rows, with the judges it has now. */
export const classList = (rows) => {
    const map = new Map();
    rows.forEach((r) => {
        if (!map.has(r.classKey)) map.set(r.classKey, { ...r, judges: [] });
        if (r.judgeName) map.get(r.classKey).judges.push(r.judgeName);
    });
    return [...map.values()];
};

export const classLabel = (c) => [c.classNumber && `#${c.classNumber}`, c.associationId, c.disciplineName, c.subLabel, c.divisionName, c.goNumber && `Go ${c.goNumber}`]
    .filter(Boolean).join(' · ');
