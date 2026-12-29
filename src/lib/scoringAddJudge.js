import { isWizardReadOnly } from '@/lib/moduleStatusService';

// Scoring Portal "Add judge": the judge is saved in the show's Officials & Staff list (the one
// Employee Budgeting and Show Structure read), with no pay details filled in.

/**
 * Only a locked budget stops "Add judge". A locked show does not: judges still change on show day.
 */
export const isAddJudgeLocked = (projectData) =>
    isWizardReadOnly({ moduleStatuses: projectData?.moduleStatuses }, 'budgeting');

/** Association choices for a new judge. A show without associations uses the General group. */
export const judgeAssocOptions = (projectData) => {
    const ids = Object.keys(projectData?.associations || {}).filter((id) => projectData.associations[id]);
    return ids.length > 0 ? ids : ['default'];
};

/**
 * @returns {{ data: object }} a copy of projectData with the judge in showDetails.officials.
 * A judge already listed there (same name, any capitals) is marked, not added again.
 */
export const addJudgeToShow = (projectData, { name, email, phone, assoc }, id) => {
    const details = projectData?.showDetails || {};
    const officials = details.officials || {};
    const group = officials[assoc] || {};
    const judges = group.JUDGE || [];
    const wanted = name.trim().toLowerCase();
    const contact = { email: (email || '').trim(), phone: (phone || '').trim() };
    const found = judges.some((j) => (j.name || '').trim().toLowerCase() === wanted);

    const nextJudges = found
        ? judges.map((j) => ((j.name || '').trim().toLowerCase() === wanted
            ? { ...j, email: contact.email || j.email || '', phone: contact.phone || j.phone || '', addedInScoring: true }
            : j))
        : [...judges, { id, association_id: assoc, role_id: 'JUDGE', name: name.trim(), ...contact, addedInScoring: true }];

    return {
        data: {
            ...projectData,
            showDetails: { ...details, officials: { ...officials, [assoc]: { ...group, JUDGE: nextJudges } } },
        },
    };
};
