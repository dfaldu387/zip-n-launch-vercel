// Loads everything one class needs and turns it into one sheet per judge.
// Used by the admin class score sheet, and when posting a class to the public Results page.
import { supabase } from '@/lib/supabaseClient';
import { maneuversForRow, isCustomPatternRow } from '@/lib/scoringPatternManeuvers';
import { customColumns } from '@/lib/customManeuvers';
import { SAMPLE_MANEUVERS, DEFAULT_RULES } from '@/lib/scoringSheetInfo';
import { SHEET_TYPES } from '@/lib/scoringSheetTypes';
import { LIVE_SAMPLE_MANEUVERS } from '@/lib/scoringLive';
import { buildClassSheetRows } from '@/lib/classSheetRows';
import { isManualResult } from '@/lib/manualResults';

// Same lookup the score sheet page uses: the show's discipline id first, then association + name.
const loadRules = async (sheet) => {
  const ids = [];
  if (sheet.disciplineId !== null && sheet.disciplineId !== undefined) ids.push(String(sheet.disciplineId));
  if (sheet.associationId && sheet.disciplineName) {
    const { data: assoc } = await supabase.from('associations').select('id').ilike('abbreviation', sheet.associationId).limit(1);
    if (assoc?.[0]) {
      const { data: discs } = await supabase.from('disciplines').select('id')
        .eq('association_id', assoc[0].id).ilike('name', sheet.disciplineName.trim());
      (discs || []).forEach((d) => { if (!ids.includes(String(d.id))) ids.push(String(d.id)); });
    }
  }
  if (ids.length === 0) return null;
  const { data } = await supabase.from('scoring_rules').select('*').in('discipline_id', ids);
  return ids.map((id) => (data || []).find((r) => String(r.discipline_id) === id)).find(Boolean) || null;
};

/** judges = the class's rows (one per judge). Throws if the saved results cannot be read. */
export const loadClassData = async (showId, judges, book) => {
  const keys = judges.map((j) => j.key);
  const id = String(showId);
  const [rules, results, entries, sets, steps, customSets] = await Promise.all([
    loadRules(judges[0]),
    supabase.from('scoring_class_results').select('sheet_key, results, completed_at').eq('show_id', id).in('sheet_key', keys),
    supabase.from('scoring_entries').select('*').eq('show_id', id).in('sheet_key', keys),
    supabase.from('scoring_class_settings').select('sheet_key, maneuver_off').eq('show_id', id).in('sheet_key', keys),
    // Real pattern steps for this class (D4); null keeps the sample list.
    book?.project_data ? maneuversForRow(supabase, book.project_data, judges[0]) : Promise.resolve(null),
    // Read on its own, so other classes still load if the column is not there yet.
    supabase.from('scoring_class_settings').select('sheet_key, custom_maneuvers').eq('show_id', id).in('sheet_key', keys),
  ]);
  const failed = results.error || entries.error;
  if (failed) throw failed;
  return { rules, res: results.data || [], ents: entries.data || [], sets: sets.data || [], steps, custom: customSets.data || [] };
};

export const sheetForJudge = (data, book, judge) => {
  const rules = data.rules || DEFAULT_RULES;
  const sheetType = SHEET_TYPES[data.rules?.sheet_type] ? data.rules.sheet_type : 'general';
  const finalOn = !!(rules.final_maneuver?.enabled && rules.final_maneuver?.label);
  const names = Array.isArray(rules.maneuver_names) ? rules.maneuver_names.filter(Boolean) : [];
  const classOff = data.sets.find((s) => s.sheet_key === judge.key)?.maneuver_off;
  const offList = Array.isArray(classOff) ? classOff : (Array.isArray(rules.maneuver_off) ? rules.maneuver_off : []);
  const off = new Set(offList.map((x) => String(x).toLowerCase()));
  const typed = names.filter((n) => !off.has(String(n).toLowerCase()));
  let maneuvers = [];
  const isCustom = sheetType === 'general' && !!book?.project_data && isCustomPatternRow(book.project_data, judge);
  if (sheetType === 'general') {
    const base = isCustom
      ? customColumns(data.custom.find((s) => s.sheet_key === judge.key)?.custom_maneuvers)
      : (data.steps || SAMPLE_MANEUVERS);
    maneuvers = finalOn ? [...base, rules.final_maneuver.label] : base;
  } else if (sheetType === 'scores') {
    const base = typed.length ? typed : LIVE_SAMPLE_MANEUVERS;
    maneuvers = finalOn ? [...base, rules.final_maneuver.label] : base;
  }
  const done = data.res.find((r) => r.sheet_key === judge.key);
  const ents = data.ents.filter((e) => e.sheet_key === judge.key);
  // Typed from paper: there are no maneuver scores, so no empty maneuver columns.
  const manual = isManualResult(done);
  if (manual) maneuvers = [];
  const built = done ? buildClassSheetRows(done.results, ents, rules.starting_score, maneuvers.length) : [];
  const lines = manual ? built.map((l) => ({ ...l, manual: true })) : built;
  // Notes-only classes have no scores, so the Penalty and Total columns would stay empty.
  const showTotals = lines.some((l) => l.scores || (l.total !== null && l.total !== undefined));
  return {
    maneuvers,
    // Custom columns carry their own numbers; the Final Maneuver is always a name.
    ownNumbers: isCustom,
    showTotals,
    done,
    lines,
  };
};
