// Judging Configuration, step 1: how many judges each class needs. Step 2 (who) is separate.
// scoringJudgeDefault = { count, countMode: 'same' | 'unique', mode (who): 'same' | 'unique', judges, tiebreaker }
// scoringJudgeCounts  = { classKey: number }, used when countMode is 'unique'.

export const MAX_JUDGES = 26;

export const cleanCount = (value) => Math.min(MAX_JUDGES, Math.max(0, Math.floor(Number(value) || 0)));

/** 0 = no number set for this class. */
export const judgeNeed = (showData, classKey) => {
    const setup = showData?.scoringJudgeDefault;
    if (setup?.countMode === 'unique') return showData.scoringJudgeCounts?.[classKey] || 0;
    return setup?.count || 0;
};

/** { classKey: judges the class has now }, from the portal rows (one per class and judge). */
export const judgesByClass = (rows) => rows.reduce((out, r) => {
    out[r.classKey] = (out[r.classKey] || 0) + (r.judgeName && !r.isSilenced ? 1 : 0);
    return out;
}, {});

/** { total: classes, ready: classes whose judges are chosen, in the number set in step 1 } */
export const assignmentProgress = (showData, rows) => {
    const have = Object.entries(judgesByClass(rows));
    const ready = have.filter(([key, n]) => n > 0 && !needText(n, judgeNeed(showData, key))).length;
    return { total: have.length, ready };
};

const plural = (n) => `judge${n === 1 ? '' : 's'}`;

/** What is wrong with a class's judges, or '' when the number is right (or none is set). */
export const needText = (have, need) => {
    if (!need || have === need) return '';
    if (have < need) return `Choose ${need - have}${have ? ' more' : ''} ${plural(need - have)}`;
    return `${need} ${plural(need)} needed, ${have} listed`;
};

/** Step 1 "Save Number of Judges": the who-part is kept, cut to the new number. */
export const saveNumber = (data, { count, countMode }) => {
    const setup = data.scoringJudgeDefault || {};
    const n = cleanCount(count);
    // Different numbers per class cannot share one set of judges.
    const mode = countMode === 'unique' ? 'unique' : setup.mode || 'unique';
    const judges = mode === 'same' ? (setup.judges || []).slice(0, n) : [];
    const tiebreaker = judges.length > 1 && judges.includes(setup.tiebreaker) ? setup.tiebreaker : '';
    return { ...data, scoringJudgeDefault: { count: n, countMode, mode, judges, tiebreaker } };
};

/** "Set Judges per Class": one number on the ticked classes. */
export const assignCounts = (data, classKeys, count) => {
    const counts = { ...(data.scoringJudgeCounts || {}) };
    const n = cleanCount(count);
    classKeys.forEach((key) => { if (n) counts[key] = n; else delete counts[key]; });
    return { ...saveNumber(data, { count: data.scoringJudgeDefault?.count || 0, countMode: 'unique' }), scoringJudgeCounts: counts };
};

/** Step 2 "Save Judging Assignments": the number-part is kept. */
export const saveWho = (data, { mode, judges, tiebreaker }) => {
    const setup = data.scoringJudgeDefault || {};
    const same = mode === 'same';
    return {
        ...data,
        scoringJudgeDefault: {
            count: setup.count || 0,
            countMode: setup.countMode || 'same',
            mode,
            judges: same ? judges : [],
            tiebreaker: same && judges.length > 1 && judges.includes(tiebreaker) ? tiebreaker : '',
        },
    };
};
