// Scoring Portal, Step 2: one row per class + judge for a show.
//
// Every row later becomes one score sheet on a judge's iPad:
//   discipline + association + division (+ go) + judge + date
//
// This follows the same rules as the Score Sheets tab (generateScoresheets in
// PatternBookDialogContent.jsx) but has no screen filters and no PDF lookups, so the
// portal gets a stable list. If a rule changes in one place, change it in both.
import { isSilencedRow } from './scoringSilence';
import { resolveDivisionDates } from '@/lib/divisionDates';
import { parseDivisionId } from '@/lib/showBillUtils';
import { forEachPatternSelection, getForcedAssocForDivision } from '@/lib/patternSelectionHelpers';
import { subTypeClashes, subTypeParts } from '@/lib/scoringSubTypes';

// "Amateur - Amateur (19 & Over)" -> "Amateur (19 & Over)"
const simplifyDivisionName = (name) => {
    if (!name) return '';
    const idx = name.indexOf(' - ');
    if (idx === -1) return name;
    return name.slice(idx + 3).trim() || name;
};

export const extractDivisionName = (div) => {
    if (typeof div === 'string') return simplifyDivisionName(div);
    const name = div?.name || div?.divisionName || div?.division || div?.title || '';
    if (typeof name === 'string' && name.trim()) return simplifyDivisionName(name.trim());
    if (typeof div?.id === 'string') {
        const cleaned = div.id.replace(/^custom-/i, '').trim();
        if (cleaned) return simplifyDivisionName(cleaned);
    }
    return '';
};

const isValidAssocKey = (k) => {
    const s = String(k || '').trim();
    return !!s && !/^\d+$/.test(s);
};

const upper = (v) => String(v).toUpperCase();

/** Every association a discipline belongs to (a dual-affiliated show expands to all). */
export const getDisciplineAssocIds = (discipline, projectData) => {
    const projectAssocIds = Object.keys(projectData?.associations || {})
        .filter((k) => projectData.associations[k])
        .map(upper);
    const ids = new Set();
    if (isValidAssocKey(discipline.association_id)) ids.add(upper(discipline.association_id));
    [discipline.selectedAssociations, Array.isArray(discipline.associations) ? null : discipline.associations]
        .forEach((obj) => {
            if (obj && typeof obj === 'object') {
                Object.keys(obj).forEach((k) => { if (obj[k] && isValidAssocKey(k)) ids.add(upper(k)); });
            }
        });
    if (ids.size <= 1 && projectAssocIds.length > 1) projectAssocIds.forEach((a) => ids.add(a));
    return [...ids];
};

/** { ASSOC: Set<judge name> } plus the list of every judge in the show. */
export const collectJudges = (projectData) => {
    const all = new Set();
    const byAssoc = {};
    const add = (name, assoc) => {
        const n = typeof name === 'string' ? name.trim() : '';
        if (!n) return;
        all.add(n);
        if (assoc) {
            const key = upper(assoc);
            if (!byAssoc[key]) byAssoc[key] = new Set();
            byAssoc[key].add(n);
        }
    };

    Object.entries(projectData?.associationJudges || {}).forEach(([assoc, data]) => {
        (data?.judges || []).forEach((j) => add(j?.name, assoc));
    });
    Object.entries(projectData?.showDetails?.judges || {}).forEach(([assoc, list]) => {
        (list || []).forEach((j) => add(j?.name, assoc));
    });
    (projectData?.officials || []).forEach((o) => { if (o?.role === 'judge') add(o?.name); });
    Object.values(projectData?.groupJudges || {}).forEach((groups) => {
        if (Array.isArray(groups)) groups.forEach((j) => add(j));
        else if (groups && typeof groups === 'object') {
            Object.values(groups).forEach((val) => {
                if (Array.isArray(val)) val.forEach((j) => add(j));
                else add(val);
            });
        }
    });
    Object.values(projectData?.patternSelections || {}).forEach((sels) => {
        forEachPatternSelection(sels, (_g, _a, sel) => {
            if (sel?.type === 'judgeAssigned') add(sel?.judgeName);
        });
    });

    return { all: [...all], byAssoc };
};

/** Judges typed in Officials & Staff (Employee Budgeting, Show Structure): name and contact. */
export const listStaffJudges = (projectData) =>
    Object.entries(projectData?.showDetails?.officials || {}).flatMap(([assoc, roles]) =>
        (roles?.JUDGE || [])
            .filter((j) => j?.name?.trim())
            .map((j) => ({
                name: j.name.trim(),
                // "default" is the General group of a show without associations.
                assoc: assoc === 'default' ? null : upper(assoc),
                email: (j.email || '').trim(),
                phone: (j.phone || '').trim(),
                addedInScoring: j.addedInScoring === true,
            })));

const collectStaffJudges = (sources) => {
    const all = new Set();
    const byAssoc = {};
    sources.flatMap(listStaffJudges).forEach(({ name, assoc }) => {
        all.add(name);
        if (assoc) (byAssoc[assoc] = byAssoc[assoc] || new Set()).add(name);
    });
    return { all: [...all], byAssoc };
};

// Judges added with the Scoring Portal's "Add judge" button. They are meant to score, so they
// get sheets even when the show or book already names other judges.
const withAdded = (pool, sources) => ({
    ...pool,
    added: sources.flatMap(listStaffJudges).filter((j) => j.addedInScoring),
});

/**
 * The judges to build sheets for. A show or book that already names judges keeps them.
 * Only when it names none: the other one's judges (show <-> book), then Officials & Staff.
 */
const resolveJudges = (own, other) => {
    const mine = collectJudges(own);
    if (mine.all.length > 0) return { ...mine, borrowed: false };
    const theirs = collectJudges(other);
    if (theirs.all.length > 0) return { ...theirs, borrowed: true };
    return { ...collectStaffJudges([other, own]), borrowed: true };
};

/** Every judge named anywhere for the show: the choices when judges are picked for a class. */
export const knownJudges = (sources) => {
    const all = new Set();
    const byAssoc = {};
    sources.forEach((data) => {
        [collectJudges(data), collectStaffJudges([data])].forEach((found) => {
            found.all.forEach((n) => all.add(n));
            Object.entries(found.byAssoc).forEach(([assoc, set]) => {
                byAssoc[assoc] = byAssoc[assoc] || new Set();
                set.forEach((n) => byAssoc[assoc].add(n));
            });
        });
    });
    return { all: [...all], byAssoc };
};

/** The judges offered for a class of this association; every judge when none are mapped to it. */
export const judgeChoices = ({ all, byAssoc }, assoc) =>
    (assoc && byAssoc[assoc]?.size > 0 ? [...byAssoc[assoc]] : all);

/** Judges named for every class at once: the judge bar's "Same judges for all classes". */
const showJudges = (showData) => (showData?.scoringJudgeDefault?.mode === 'same' ? showData.scoringJudgeDefault.judges : null);

/**
 * The judges picked for one class (show.scoringJudges, else the show-wide judges, in A, B, C order). A judge who is no longer
 * named anywhere drops out; one who already has saved work on the class is never dropped.
 * null = nothing picked, so the class keeps the automatic list.
 */
const pickedJudges = (showData, known, classKey, scoredKeys) => {
    const chosen = (showData?.scoringJudges?.[classKey] || showJudges(showData) || []).filter((n) => known.all.includes(n));
    if (chosen.length === 0) return null;
    const worked = known.all.filter((n) => !chosen.includes(n) && scoredKeys?.has(classKey + n));
    // A class scored before any judge was named keeps that sheet too.
    return [...chosen, ...worked, ...(scoredKeys?.has(classKey) ? [''] : [])];
};

/** A class picked by hand has its own tiebreaker (or none); the others follow the show-wide one. */
export const tiebreakerOf = (showData, classKey) => {
    if (showData?.scoringJudges?.[classKey]) return showData.scoringTiebreakers?.[classKey] || '';
    return showJudges(showData) ? showData.scoringJudgeDefault.tiebreaker || '' : '';
};

/** Flags the row of each class's tiebreaker judge. */
export const markTiebreakers = (rows, showData) => rows.map((r) => {
    // A silenced judge is not counted at all, so they cannot break ties either.
    if (isSilencedRow(showData, r)) return { ...r, isSilenced: true };
    return r.judgeName && tiebreakerOf(showData, r.classKey) === r.judgeName ? { ...r, isTiebreaker: true } : r;
});

/**
 * Judge names for one class. `scoredKeys` = sheet keys that already hold saved work: a class
 * scored before any judge was named keeps its no-judge sheet, so those scores stay visible.
 */
const judgesFor = ({ all, byAssoc, borrowed, added }, assoc, blankKey, scoredKeys) => {
    const extra = added.filter((j) => !assoc || !j.assoc || j.assoc === assoc).map((j) => j.name);
    const keepBlank = borrowed && scoredKeys?.has(blankKey);
    const base = keepBlank ? [''] : (assoc && byAssoc[assoc]?.size > 0 ? [...byAssoc[assoc]] : all);
    const judges = [...new Set([...base, ...extra])];
    return judges.length > 0 ? judges : [''];
};

/**
 * @param {object} projectData  the pattern book / show project_data
 * @param {{ showData?: object, scoredKeys?: Set<string> }} [options]
 * @returns {Array<{ key, disciplineId, disciplineName, associationId, divisionName,
 *                   goNumber, judgeName, date }>}
 */
export function buildScoringClasses(projectData, { showData, scoredKeys } = {}) {
    const known = knownJudges([showData, projectData]);
    const clashes = subTypeClashes(projectData?.disciplines, showData?.disciplines);
    const disciplines = projectData?.disciplines || [];
    const patternSelections = projectData?.patternSelections || {};
    const pool = withAdded(resolveJudges(projectData, showData), [showData, projectData]);
    const rows = [];

    disciplines.forEach((discipline, dIdx) => {
        // Same rule as the Score Sheets tab: needs a score sheet or a chosen pattern.
        const hasExplicitScoresheet = discipline.scoresheet || discipline.pattern_type === 'scoresheet_only';
        const hasPatternSelections = !!(patternSelections[discipline.id] || patternSelections[dIdx]);
        if (!hasExplicitScoresheet && !hasPatternSelections) return;

        const disciplineName = (discipline.name || 'Unknown Discipline').trim();
        const { subType, keySuffix, subLabel } = subTypeParts(discipline, clashes);
        let assocIds = getDisciplineAssocIds(discipline, projectData);
        if (assocIds.length === 0) assocIds = [null];

        assocIds.forEach((associationId) => {
            const assocNorm = associationId ? upper(associationId) : null;

            // Divisions for THIS association, keyed by name + go (a two-go class is scored twice).
            const entries = new Map();
            (discipline.patternGroups || []).forEach((group) => {
                (group.divisions || []).forEach((div) => {
                    const name = extractDivisionName(div).trim();
                    if (!name) return;
                    const divAssoc = typeof div === 'object' && div
                        ? (div.assocId || div.association_id || div.association || '') : '';
                    if (assocNorm && divAssoc && upper(divAssoc) !== assocNorm) return;

                    const goNumber = (typeof div === 'object' && (div.goNumber === 1 || div.goNumber === 2))
                        ? div.goNumber : null;
                    const key = `${name}|${goNumber || 0}`;
                    if (!entries.has(key)) entries.set(key, { name, goNumber, dates: [] });
                    const entry = entries.get(key);
                    resolveDivisionDates(discipline, div).forEach((d) => {
                        if (!entry.dates.includes(d)) entry.dates.push(d);
                    });
                });
            });

            // Score-sheet-only classes (no patterns) cannot be grouped in Group Patterns, so they
            // have no patternGroups. Fall back to the divisions picked and dated in tabs 1-2.
            (discipline.divisionOrder || []).forEach((divId) => {
                const parsed = parseDivisionId(divId);
                const name = extractDivisionName(String(parsed.divisionName || divId).replace(/^custom-/i, '')).trim();
                if (!name) return;
                if (assocNorm && parsed.assocId && isValidAssocKey(parsed.assocId) && upper(parsed.assocId) !== assocNorm) return;
                if ([...entries.values()].some((e) => e.name === name)) return;
                const entry = { name, goNumber: null, dates: [] };
                resolveDivisionDates(discipline, { id: divId }).forEach((d) => { if (!entry.dates.includes(d)) entry.dates.push(d); });
                entries.set(`${name}|0`, entry);
            });

            // A class split into Go 1 / Go 2 must not also appear as a go-less third sheet.
            const goNames = new Set([...entries.values()].filter((e) => e.goNumber).map((e) => e.name));
            [...entries].forEach(([key, e]) => { if (!e.goNumber && goNames.has(e.name)) entries.delete(key); });

            entries.forEach((entry) => {
                const forced = getForcedAssocForDivision(entry.name);
                if (forced && assocNorm && forced !== assocNorm) return;
                const goSuffix = entry.goNumber ? `-go${entry.goNumber}` : '';
                const sheetBase = `${assocNorm || ''}-${disciplineName}-${entry.name}${goSuffix}-${keySuffix}`;
                // The judges picked for this class, else this association's judges.
                (pickedJudges(showData, known, sheetBase, scoredKeys)
                    || judgesFor(pool, assocNorm, sheetBase, scoredKeys)).forEach((judgeName) => {
                    rows.push({
                        key: `${sheetBase}${judgeName}`,
                        classKey: sheetBase,
                        disciplineId: discipline.id ?? null,
                        disciplineName,
                        associationId: assocNorm,
                        divisionName: entry.name,
                        subType,
                        subLabel,
                        goNumber: entry.goNumber,
                        judgeName,
                        date: entry.dates[0] || projectData?.startDate || null,
                    });
                });
            });
        });
    });

    return rows;
}

// Timed classes and Additional Performance classes have no pattern or score sheet, so the
// pattern book never lists them. They live in the SHOW (Schedule & Arena Setup), so read
// them from there: discipline_group 'timed' / 'additional', one row per division + judge.
export const EXTRA_CLASS_GROUPS = ['timed', 'additional'];

export function buildShowExtraScoringClasses(showData, { bookData, scoredKeys } = {}) {
    const disciplines = (showData?.disciplines || []).filter((d) => EXTRA_CLASS_GROUPS.includes(d.discipline_group));
    if (disciplines.length === 0) return [];
    const pool = withAdded(resolveJudges(showData, bookData), [showData, bookData]);
    const known = knownJudges([showData, bookData]);

    // Day each division was scheduled on (Schedule Layout), if it has been placed yet.
    const dayOf = {};
    (showData?.showBill?.days || []).forEach((day) => (day.arenas || []).forEach((arena) => (arena.items || []).forEach((item) => {
        if (item.type === 'classBox') (item.classes || []).forEach((id) => { if (!dayOf[id]) dayOf[id] = day.date; });
    })));

    const rows = [];
    const clashes = subTypeClashes(showData?.disciplines, bookData?.disciplines);
    disciplines.forEach((discipline) => {
        const disciplineName = (discipline.name || 'Unknown Discipline').trim();
        const { subType, keySuffix, subLabel } = subTypeParts(discipline, clashes);
        (discipline.divisionOrder || []).forEach((divisionId) => {
            const { assocId, divisionName } = parseDivisionId(divisionId);
            const name = extractDivisionName(String(divisionName || '').replace(/^custom-/i, '')) || disciplineName;
            const assocNorm = isValidAssocKey(assocId) ? upper(assocId) : (getDisciplineAssocIds(discipline, showData)[0] || null);
            // Go 1 keeps the key the class had before it got a second go, so its scores stay.
            const gos = discipline.divisionGos?.[divisionId];
            const fallbackDate = resolveDivisionDates(discipline, { id: divisionId })[0] || dayOf[divisionId] || showData?.startDate || null;
            const runs = gos?.hasGo2
                ? [
                    { goNumber: 1, goPart: '', date: gos.go1Date || fallbackDate },
                    { goNumber: 2, goPart: 'go2-', date: gos.go2Date || dayOf[`${discipline.id}::${divisionId}::go2`] || null },
                ]
                : [{ goNumber: null, goPart: '', date: fallbackDate }];
            runs.forEach(({ goNumber, goPart, date }) => {
                const sheetBase = `${assocNorm || ''}-${disciplineName}-${name}-${goPart}${keySuffix}`;
                (pickedJudges(showData, known, sheetBase, scoredKeys)
                    || judgesFor(pool, assocNorm, sheetBase, scoredKeys)).forEach((judgeName) => {
                    rows.push({
                        key: `${sheetBase}${judgeName}`,
                        classKey: sheetBase,
                        disciplineId: discipline.id ?? null,
                        disciplineName,
                        associationId: assocNorm,
                        divisionName: name,
                        subType,
                        subLabel,
                        goNumber,
                        judgeName,
                        date,
                        classGroup: discipline.discipline_group,
                    });
                });
            });
        });
    });
    return rows;
}
