import { compareSubTypes } from '@/lib/scoringSubTypes';

/**
 * Scoring Manager rules for a score sheet (one row per discipline). The show's discipline id is
 * tried first, then association + name, keeping to the sheet's sub-type: Half-Bred must not
 * pick up the Pure Bred rules. A judge's page knows the sub-type only from the sheet key.
 */
export const findScoringRules = async (client, sheet) => {
    const ids = [];
    if (sheet.disciplineId !== null && sheet.disciplineId !== undefined) ids.push(String(sheet.disciplineId));
    if (sheet.associationId && sheet.disciplineName) {
        const { data: assoc } = await client.from('associations').select('id').ilike('abbreviation', sheet.associationId).limit(1);
        if (assoc?.[0]) {
            const { data: discs } = await client.from('disciplines').select('id, sub_association_type')
                .eq('association_id', assoc[0].id).ilike('name', sheet.disciplineName.trim());
            pickDisciplines(discs || [], sheet.subType || String(sheet.key || '').match(/~([^~]+)~/)?.[1])
                .forEach((d) => { if (!ids.includes(String(d.id))) ids.push(String(d.id)); });
        }
    }
    if (ids.length === 0) return null;
    const { data } = await client.from('scoring_rules').select('*').in('discipline_id', ids);
    return ids.map((id) => (data || []).find((r) => String(r.discipline_id) === id)).find(Boolean) || null;
};

/** The library disciplines of one name that may give rules for this sub-type, best first. */
export const pickDisciplines = (discs, subType) => {
    const sorted = [...discs].sort((a, b) => compareSubTypes(a.sub_association_type, b.sub_association_type));
    if (!subType) return sorted;
    const same = sorted.filter((d) => d.sub_association_type === subType);
    return same.length > 0 ? same : sorted.filter((d) => !d.sub_association_type);
};
