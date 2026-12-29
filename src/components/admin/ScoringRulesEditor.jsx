import React, { useState, useEffect, useMemo } from 'react';
import { Loader2, PlusCircle, Trash2, X, Save, Copy, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { SHEET_TYPES, DEFAULT_SHEET_TYPE } from '@/lib/scoringSheetTypes';
import { sortPenaltyRules } from '@/lib/scoringSheetInfo';

// 1.5 -> "1½", -0.5 -> "-½", 0.25 -> "¼". Anything else stays a plain number.
const FRACTIONS = { 0.25: '¼', 0.5: '½', 0.75: '¾' };
export const formatScore = (n) => {
    const num = Number(n);
    if (!Number.isFinite(num)) return String(n);
    const abs = Math.abs(num);
    const whole = Math.floor(abs);
    const frac = Math.round((abs - whole) * 100) / 100;
    const sign = num < 0 ? '-' : '';
    if (frac === 0) return `${sign}${whole}`;
    if (FRACTIONS[frac]) return `${sign}${whole > 0 ? whole : ''}${FRACTIONS[frac]}`;
    return String(num);
};

const KIND_LABEL = { normal: 'Normal (subtract points)', zero: 'ZERO (total becomes 0)', dq: 'DQ (disqualified)' };
const PRESET_SCORES = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5];
const WIDE_PRESET_SCORES = [-3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3];

const newId = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(16).slice(2)}`);

// What gets compared to know whether there are unsaved changes.
const snapshot = (startingScore, penalties, scores, final, sheetType, labels = {}, names = []) =>
    JSON.stringify({ s: String(startingScore), p: penalties.map(p => [p.name, String(p.points), p.kind]), m: scores, f: [final.enabled, final.label, final.scores], t: sheetType, l: Object.keys(labels).sort().map(k => [k, labels[k]]), n: names.map(m => [m.name, m.on]) });

// Keep only labels for scores that exist and are not blank. Keys are the score as text ("1.5").
const cleanLabels = (labels, scores) => {
    const out = {};
    scores.forEach(s => { const t = String(labels?.[String(s)] ?? '').trim(); if (t) out[String(s)] = t; });
    return out;
};
const NAMED_PRESET = { scores: [-2, -1, 0, 1, 2], labels: { '2': 'Excellent', '1': 'Good', '0': 'Average', '-1': 'Below Average', '-2': 'Poor' } };

export { SHEET_TYPES };

const readNames = (list) => (Array.isArray(list) ? list.map(x => String(x || '').trim()).filter(Boolean) : []);
// Maneuvers as {name, on}. "off" ones are kept in the list but not judged (scoring_rules.maneuver_off).
const readManeuvers = (names, off) => {
    const offSet = new Set(readNames(off).map(x => x.toLowerCase()));
    return readNames(names).map(name => ({ name, on: !offSet.has(name.toLowerCase()) }));
};

const FINAL_PRESET_SCORES = [0, 1, 2, 3, 4, 5];
const EMPTY_FINAL = { enabled: false, label: '', scores: [] };
const readFinal = (f) => ({
    enabled: !!f?.enabled,
    label: f?.label || '',
    scores: [...(f?.scores || [])].map(Number).sort((a, b) => a - b),
});

// Pick a discipline that already has rules and hand them back. Nothing is saved here.
const CopyRulesDialog = ({ open, onOpenChange, currentDisciplineId, onPick }) => {
    const { toast } = useToast();
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(false);
    const [filter, setFilter] = useState('');

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        setLoading(true);
        setFilter('');
        (async () => {
            const { data: ruleRows, error } = await supabase.from('scoring_rules').select('*');
            if (error) { if (!cancelled) { toast({ title: 'Could not load rules', description: error.message, variant: 'destructive' }); setLoading(false); } return; }
            const others = (ruleRows || []).filter(r => String(r.discipline_id) !== String(currentDisciplineId));
            if (others.length === 0) { if (!cancelled) { setItems([]); setLoading(false); } return; }
            const [{ data: discs }, { data: assocs }] = await Promise.all([
                supabase.from('disciplines').select('id, name, sub_association_type').in('id', others.map(r => r.discipline_id)),
                supabase.from('associations').select('id, name'),
            ]);
            if (cancelled) return;
            const discById = new Map((discs || []).map(d => [String(d.id), d]));
            const assocById = new Map((assocs || []).map(a => [String(a.id), a.name]));
            setItems(others.map(r => {
                const d = discById.get(String(r.discipline_id));
                const assoc = assocById.get(String(r.association_id)) || '';
                const shortAssoc = assoc.split(' - ')[0];
                const name = d ? (d.sub_association_type ? `${d.name} (${d.sub_association_type})` : d.name) : 'Unknown discipline';
                return { rule: r, label: `${shortAssoc ? `${shortAssoc} · ` : ''}${name}` };
            }).sort((a, b) => a.label.localeCompare(b.label)));
            setLoading(false);
        })();
        return () => { cancelled = true; };
    }, [open, currentDisciplineId, toast]);

    const shown = items.filter(i => i.label.toLowerCase().includes(filter.trim().toLowerCase()));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Copy rules from another discipline</DialogTitle>
                    <DialogDescription>This fills in the form. Nothing is saved until you click Save.</DialogDescription>
                </DialogHeader>
                {loading ? (
                    <div className="flex justify-center py-10"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
                ) : items.length === 0 ? (
                    <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No other discipline has saved rules yet. Save rules for one discipline first.</p>
                ) : (
                    <div className="space-y-3">
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                            <Input className="pl-9" placeholder="Search..." value={filter} onChange={e => setFilter(e.target.value)} />
                        </div>
                        <div className="max-h-72 space-y-1 overflow-y-auto">
                            {shown.length === 0 && <p className="p-3 text-sm text-muted-foreground">Nothing matches.</p>}
                            {shown.map(({ rule, label }) => (
                                <button key={rule.id} type="button" onClick={() => onPick(rule)}
                                    className="flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left hover:bg-accent">
                                    <span className="font-medium">{label}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground">
                                        start {rule.starting_score} · {(rule.penalties || []).length} {(rule.penalties || []).length === 1 ? 'penalty' : 'penalties'} · {(rule.maneuver_scores || []).length} {(rule.maneuver_scores || []).length === 1 ? 'score' : 'scores'}
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
};

const ScoringRulesEditor = ({ disciplineId, associationId, rules, onSaved }) => {
    const { toast } = useToast();
    const [startingScore, setStartingScore] = useState('70');
    const [penalties, setPenalties] = useState([]);
    const [scores, setScores] = useState([]);
    const [newScore, setNewScore] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    const [savedSnapshot, setSavedSnapshot] = useState('');
    const [copyOpen, setCopyOpen] = useState(false);
    const [finalM, setFinalM] = useState(EMPTY_FINAL);
    const [newFinalScore, setNewFinalScore] = useState('');
    const [sheetType, setSheetType] = useState(DEFAULT_SHEET_TYPE);
    const [labels, setLabels] = useState({});
    const [maneuverNames, setManeuverNames] = useState([]);
    const [newManeuver, setNewManeuver] = useState('');
    const [warnClasses, setWarnClasses] = useState(0);
    const [savedManeuvers, setSavedManeuvers] = useState('[]');

    // Fill the form from another discipline's rules. Not saved until Save is clicked.
    const applyCopied = (source) => {
        setStartingScore(String(source.starting_score ?? 70));
        setPenalties(sortPenaltyRules(source.penalties).map(x => ({ id: newId(), name: x.name || '', points: x.points ?? '', kind: x.kind || 'normal' })));
        setScores([...(source.maneuver_scores || [])].map(Number).sort((a, b) => a - b));
        setLabels({ ...(source.score_labels || {}) });
        setManeuverNames(readManeuvers(source.maneuver_names, source.maneuver_off));
        setNewScore('');
        setFinalM(readFinal(source.final_maneuver));
        setNewFinalScore('');
        setCopyOpen(false);
        toast({ title: 'Rules copied into the form', description: 'Check them, then click Save.' });
    };

    // Reload the form whenever a different discipline (or a fresh save) comes in.
    useEffect(() => {
        const s = String(rules.starting_score ?? 70);
        const p = sortPenaltyRules(rules.penalties).map(x => ({ id: x.id || newId(), name: x.name || '', points: x.points ?? '', kind: x.kind || 'normal' }));
        const m = [...(rules.maneuver_scores || [])].map(Number).sort((a, b) => a - b);
        setStartingScore(s);
        setPenalties(p);
        setScores(m);
        const l = cleanLabels(rules.score_labels, m);
        setLabels(l);
        setNewScore('');
        const f = readFinal(rules.final_maneuver);
        setFinalM(f);
        setNewFinalScore('');
        const t = SHEET_TYPES[rules.sheet_type] ? rules.sheet_type : DEFAULT_SHEET_TYPE;
        setSheetType(t);
        const n = readManeuvers(rules.maneuver_names, rules.maneuver_off);
        setManeuverNames(n);
        setNewManeuver('');
        setSavedManeuvers(JSON.stringify(n.map(m => [m.name, m.on])));
        setSavedSnapshot(snapshot(s, p, m, f, t, l, n));
    }, [rules]);

    const isTime = sheetType === 'time';
    const hasOwnManeuvers = sheetType === 'notes' || sheetType === 'scores';

    const addManeuver = () => {
        const name = newManeuver.trim();
        if (!name) return;
        setManeuverNames(list => (list.some(x => x.name.toLowerCase() === name.toLowerCase()) ? list : [...list, { name, on: true }]));
        setNewManeuver('');
    };
    const moveManeuver = (i, dir) => setManeuverNames(list => {
        const j = i + dir;
        if (j < 0 || j >= list.length) return list;
        const next = [...list];
        [next[i], next[j]] = [next[j], next[i]];
        return next;
    });

    // Picking "by Time": start at 0.00. Penalty kinds are never changed here, so switching back
    // to another type loses nothing. The time screen only uses "normal" penalties (seconds).
    const pickSheetType = (key) => {
        setSheetType(key);
        if (key === 'time' && String(startingScore) === '70') setStartingScore('0');
    };

    const isDirty = useMemo(() => snapshot(startingScore, penalties, scores, finalM, sheetType, cleanLabels(labels, scores), maneuverNames) !== savedSnapshot, [startingScore, penalties, scores, finalM, sheetType, labels, maneuverNames, savedSnapshot]);

    const addFinalScore = (value) => {
        const n = Number(value);
        if (value === '' || !Number.isFinite(n)) return;
        setFinalM(f => (f.scores.includes(n) ? f : { ...f, scores: [...f.scores, n].sort((a, b) => a - b) }));
        setNewFinalScore('');
    };

    const updatePenalty = (id, patch) => setPenalties(list => list.map(p => (p.id === id ? { ...p, ...patch } : p)));
    const addPenalty = (kind = 'normal') => setPenalties(list => [...list, { id: newId(), name: kind === 'zero' ? 'ZERO' : kind === 'dq' ? 'DQ' : '', points: '', kind }]);

    const movePenalty = (i, dir) => setPenalties(list => {
        const j = i + dir;
        if (j < 0 || j >= list.length) return list;
        const next = [...list];
        [next[i], next[j]] = [next[j], next[i]];
        return next;
    });

    const addScore = (value) => {
        const n = Number(value);
        if (value === '' || !Number.isFinite(n)) return;
        setScores(list => (list.includes(n) ? list : [...list, n].sort((a, b) => a - b)));
        setNewScore('');
    };

    const handleSave = async (skipWarning = false) => {
        const start = Number(startingScore);
        if (startingScore === '' || !Number.isFinite(start)) {
            toast({ title: isTime ? 'Starting time needed' : 'Starting score needed', description: isTime ? 'Enter a number, normally 0.' : 'Enter a number, for example 70.', variant: 'destructive' });
            return;
        }
        for (const p of penalties) {
            if (!p.name.trim()) { toast({ title: 'A penalty has no name', description: 'Give every penalty a name or remove it.', variant: 'destructive' }); return; }
            if (p.kind === 'normal' && (p.points === '' || !Number.isFinite(Number(p.points)) || Number(p.points) < 0)) {
                toast({ title: `Points needed for "${p.name}"`, description: isTime ? 'Enter the seconds to add, for example 5.' : 'Enter the points to subtract, for example 1 or 0.5.', variant: 'destructive' });
                return;
            }
        }
        if (finalM.enabled && !isTime) {
            if (!finalM.label.trim()) { toast({ title: 'Final Maneuver needs a name', description: 'For example: Form & Effectiveness.', variant: 'destructive' }); return; }
            if (finalM.scores.length === 0) { toast({ title: 'Final Maneuver needs scores', description: 'Add the scores a judge can give, for example 0 to 5.', variant: 'destructive' }); return; }
        }
        const cleanPenalties = penalties.map(p => ({
            id: p.id,
            name: p.name.trim(),
            kind: p.kind,
            points: p.kind === 'normal' ? Number(p.points) : 0,
            ordered: true,
        }));

        // Scores and notes are saved by maneuver position. If horses are already scored in a class
        // of this discipline, changing the list can move their scores onto the wrong maneuver.
        if (!skipWarning && hasOwnManeuvers && JSON.stringify(maneuverNames.map(m => [m.name, m.on])) !== savedManeuvers) {
            try {
                const [{ data: disc }, { data: assoc }] = await Promise.all([
                    supabase.from('disciplines').select('name').eq('id', disciplineId).maybeSingle(),
                    associationId ? supabase.from('associations').select('abbreviation').eq('id', associationId).maybeSingle() : Promise.resolve({ data: null }),
                ]);
                if (disc?.name) {
                    const esc = (t) => String(t).replace(/[\\%_]/g, (c) => '\\' + c);
                    const { data: used } = await supabase.from('scoring_entries').select('sheet_key')
                        .like('sheet_key', `${esc(assoc?.abbreviation || '')}-${esc(disc.name.trim())}-%`).limit(500);
                    const classes = new Set((used || []).map(x => x.sheet_key)).size;
                    if (classes > 0) { setWarnClasses(classes); return; }
                }
            } catch (e) { /* the check is only a safety net; never block saving on it */ }
        }

        setIsSaving(true);
        const { data, error } = await supabase
            .from('scoring_rules')
            .upsert({
                discipline_id: String(disciplineId),
                association_id: associationId ? String(associationId) : null,
                sheet_type: sheetType,
                starting_score: start,
                penalties: cleanPenalties,
                maneuver_scores: scores,
                score_labels: cleanLabels(labels, scores),
                maneuver_names: readNames(maneuverNames.map(m => m.name)),
                maneuver_off: readNames(maneuverNames.filter(m => !m.on).map(m => m.name)),
                final_maneuver: finalM.enabled && !isTime ? { enabled: true, label: finalM.label.trim(), scores: finalM.scores } : null,
                updated_at: new Date().toISOString(),
            }, { onConflict: 'discipline_id' })
            .select()
            .single();
        setIsSaving(false);

        if (error) { toast({ title: 'Could not save', description: error.message, variant: 'destructive' }); return; }
        toast({ title: 'Scoring rules saved' });
        onSaved({ exists: true, ...data });
    };

    return (
        <div className="space-y-8">
            {/* Score sheet type */}
            <section className="space-y-2">
                <Label className="text-base font-semibold">Score sheet type</Label>
                <p className="text-sm text-muted-foreground">Which kind of score sheet does this class use?</p>
                <div className="grid gap-2 sm:grid-cols-2">
                    {Object.entries(SHEET_TYPES).map(([key, t]) => (
                        <button key={key} type="button" onClick={() => pickSheetType(key)}
                            className={`rounded-md border p-3 text-left transition-colors ${sheetType === key ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:bg-accent'}`}>
                            <span className="flex items-center gap-2 font-medium">
                                <span className={`h-4 w-4 rounded-full border ${sheetType === key ? 'border-primary bg-primary' : 'border-muted-foreground'}`} />
                                {t.label}
                            </span>
                            <span className="mt-1 block text-xs text-muted-foreground">{t.help}</span>
                        </button>
                    ))}
                </div>
                {sheetType === 'scores' && (
                    <p className="rounded-md border border-dashed bg-muted/40 p-3 text-sm text-muted-foreground">
                        The Scoring Portal opens the {SHEET_TYPES[sheetType].label} screen for this class. It uses the starting score, penalties and maneuver scores below.
                    </p>
                )}
                {sheetType === 'general' && (
                    <p className="rounded-md border border-dashed bg-muted/40 p-3 text-sm text-muted-foreground">
                        General Score Sheet classes take their maneuvers from the class pattern in the Pattern Book. Only the Live Scoring types use the maneuver list below.
                    </p>
                )}
                {sheetType === 'notes' && (
                    <p className="rounded-md border border-dashed bg-muted/40 p-3 text-sm text-muted-foreground">
                        The Scoring Portal opens the {SHEET_TYPES[sheetType].label} screen for this class. The score fields below are not used by this type.
                    </p>
                )}
                {isTime && (
                    <p className="rounded-md border border-dashed bg-muted/40 p-3 text-sm text-muted-foreground">
                        The Scoring Portal opens the {SHEET_TYPES[sheetType].label} screen for this class. Penalties add seconds to the time. There are no maneuver scores.
                    </p>
                )}
            </section>

            {/* Starting score */}
            <section className="space-y-2">
                <Label htmlFor="starting-score" className="text-base font-semibold">{isTime ? 'Starting time (seconds)' : 'Starting score'}</Label>
                <p className="text-sm text-muted-foreground">{isTime ? 'Added to every horse\'s time. Normally 0.00.' : 'Every horse starts the class with this score.'}</p>
                <Input id="starting-score" type="number" step="0.5" inputMode="decimal" className="w-32"
                    value={startingScore} onChange={e => setStartingScore(e.target.value)} />
            </section>

            {/* Penalties */}
            <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <h3 className="text-base font-semibold">Penalties</h3>
                        <p className="text-sm text-muted-foreground">
                            {isTime ? 'Each penalty adds seconds to the time, for example Barrel Knocked Down = 5 seconds. A horse with no time is marked "DQ / No time" on the score sheet.' : 'A horse can have several penalties. ZERO and DQ are special.'} Use the arrows to set the order the judge sees.
                        </p>
                    </div>
                    <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => addPenalty('normal')}><PlusCircle className="mr-1.5 h-4 w-4" />Add penalty</Button>
                        {!isTime && <Button variant="outline" size="sm" onClick={() => addPenalty('zero')}>+ ZERO</Button>}
                        {!isTime && <Button variant="outline" size="sm" onClick={() => addPenalty('dq')}>+ DQ</Button>}
                    </div>
                </div>

                {penalties.length === 0 ? (
                    <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No penalties yet.</p>
                ) : (
                    <div className="space-y-2">
                        <div className="hidden sm:grid grid-cols-[1fr_110px_230px_120px] gap-2 px-1 text-xs font-medium text-muted-foreground">
                            <span>Name</span><span>{isTime ? 'Seconds' : 'Points'}</span><span>Type</span><span />
                        </div>
                        {penalties.map((p, i) => (
                            <div key={p.id} className="grid grid-cols-1 sm:grid-cols-[1fr_110px_230px_120px] gap-2 items-center rounded-md border p-2 sm:border-0 sm:p-0">
                                <Input placeholder="Penalty name" value={p.name} onChange={e => updatePenalty(p.id, { name: e.target.value })} />
                                <Input type="number" step="0.5" min="0" inputMode="decimal" placeholder={p.kind === 'normal' ? (isTime ? 'e.g. 5' : 'e.g. 1') : '—'}
                                    disabled={p.kind !== 'normal'} value={p.kind === 'normal' ? p.points : ''}
                                    onChange={e => updatePenalty(p.id, { points: e.target.value })} />
                                <Select value={p.kind} onValueChange={v => updatePenalty(p.id, { kind: v })}>
                                    <SelectTrigger><SelectValue /></SelectTrigger>
                                    <SelectContent>
                                        {Object.entries(isTime ? { ...KIND_LABEL, normal: 'Normal (add seconds)' } : KIND_LABEL).map(([k, label]) => <SelectItem key={k} value={k}>{label}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                                <div className="flex items-center justify-end">
                                    <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => movePenalty(i, -1)} aria-label="Move up">&uarr;</Button>
                                    <Button variant="ghost" size="sm" disabled={i === penalties.length - 1} onClick={() => movePenalty(i, 1)} aria-label="Move down">&darr;</Button>
                                    <Button variant="ghost" size="icon" className="text-destructive" aria-label="Remove penalty"
                                        onClick={() => setPenalties(list => list.filter(x => x.id !== p.id))}><Trash2 className="h-4 w-4" /></Button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            {/* Maneuvers to judge: only for the live types, which have no pattern */}
            {hasOwnManeuvers && <section className="space-y-3">
                <div>
                    <h3 className="text-base font-semibold">Maneuvers to judge</h3>
                    <p className="text-sm text-muted-foreground">
                        These classes have no pattern, so type the maneuvers the judge will score or take notes on, in order. For example Walk Left, Jog Left, Walk Right. They appear on the score sheet. Use the switch to turn a maneuver off when a class does not need it (for example Lope in a Walk-Trot class).
                    </p>
                </div>
                {maneuverNames.length === 0 ? (
                    <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">No maneuvers yet.</p>
                ) : (
                    <div className="space-y-1.5">
                        {maneuverNames.map(({ name, on }, i) => (
                            <div key={i} className="flex items-center gap-2">
                                <span className="w-6 shrink-0 text-right text-sm text-muted-foreground">{i + 1}.</span>
                                <button type="button" role="switch" aria-checked={on} title={on ? 'On: the judge scores this maneuver. Click to turn off.' : 'Off: hidden from the judge. Click to turn on.'}
                                    onClick={() => setManeuverNames(list => list.map((x, k) => (k === i ? { ...x, on: !x.on } : x)))}
                                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'bg-primary' : 'bg-muted-foreground/30'}`}>
                                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[22px]' : 'left-0.5'}`} />
                                </button>
                                <Input className={on ? '' : 'text-muted-foreground line-through'} value={name} onChange={e => setManeuverNames(list => list.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
                                <Button variant="ghost" size="sm" disabled={i === 0} onClick={() => moveManeuver(i, -1)} aria-label="Move up">&uarr;</Button>
                                <Button variant="ghost" size="sm" disabled={i === maneuverNames.length - 1} onClick={() => moveManeuver(i, 1)} aria-label="Move down">&darr;</Button>
                                <Button variant="ghost" size="icon" className="text-destructive" aria-label={`Remove ${name}`}
                                    onClick={() => setManeuverNames(list => list.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></Button>
                            </div>
                        ))}
                    </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                    <Input placeholder="e.g. Walk Left" className="w-56" maxLength={40}
                        value={newManeuver} onChange={e => setNewManeuver(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addManeuver(); } }} />
                    <Button variant="outline" size="sm" onClick={addManeuver}><PlusCircle className="mr-1.5 h-4 w-4" />Add maneuver</Button>
                </div>
            </section>}

            {/* Maneuver scores (not used by "by Time") */}
            {!isTime && <section className="space-y-3">
                <div>
                    <h3 className="text-base font-semibold">Maneuver scores</h3>
                    <p className="text-sm text-muted-foreground">The scores a judge can give for one maneuver. Fractions are fine (0.5 shows as ½).</p>
                </div>
                <div className="flex flex-wrap gap-2">
                    {scores.length === 0 && <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground w-full">No maneuver scores yet.</p>}
                    {scores.map(s => (
                        <span key={s} className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-sm font-medium">
                            {s > 0 ? `+${formatScore(s)}` : formatScore(s)}
                            <button type="button" aria-label={`Remove ${s}`} className="rounded-full p-0.5 hover:bg-background"
                                onClick={() => setScores(list => list.filter(x => x !== s))}><X className="h-3.5 w-3.5" /></button>
                        </span>
                    ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Input type="number" step="0.5" inputMode="decimal" placeholder="e.g. 0.5" className="w-32"
                        value={newScore} onChange={e => setNewScore(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addScore(newScore); } }} />
                    <Button variant="outline" size="sm" onClick={() => addScore(newScore)}><PlusCircle className="mr-1.5 h-4 w-4" />Add score</Button>
                    <Button variant="ghost" size="sm" onClick={() => setScores(PRESET_SCORES)}>Use -1½ to +1½</Button>
                    <Button variant="ghost" size="sm" onClick={() => setScores(WIDE_PRESET_SCORES)}>Use -3 to +3</Button>
                    <Button variant="ghost" size="sm" onClick={() => { setScores(NAMED_PRESET.scores); setLabels({ ...NAMED_PRESET.labels }); }}>Use -2 to +2 with names</Button>
                    {scores.length > 0 && <Button variant="ghost" size="sm" onClick={() => { setScores([]); setLabels({}); }}>Clear</Button>}
                </div>
                {scores.length > 0 && (
                    <div className="space-y-2 rounded-md border p-3">
                        <p className="text-sm font-medium">Score names (optional)</p>
                        <p className="text-xs text-muted-foreground">Shown next to the score in the Live Scoring screen, for example Excellent, Good, Average.</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                            {[...scores].sort((a, b) => b - a).map(s => (
                                <div key={s} className="flex items-center gap-2">
                                    <span className={`w-12 shrink-0 text-right text-sm font-semibold ${s > 0 ? 'text-emerald-600' : s < 0 ? 'text-red-600' : ''}`}>{s > 0 ? `+${formatScore(s)}` : (formatScore(s) || 0)}</span>
                                    <Input value={labels[String(s)] || ''} placeholder="Name, e.g. Good" maxLength={24}
                                        onChange={e => setLabels(l => ({ ...l, [String(s)]: e.target.value }))} />
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </section>}

            {/* Final Maneuver (not used by "by Time") */}
            {!isTime && <section className="space-y-3">
                <div>
                    <h3 className="text-base font-semibold">Final Maneuver</h3>
                    <p className="text-sm text-muted-foreground">An extra last column on every score sheet, with its own scores (for example Form &amp; Effectiveness, 0 to 5).</p>
                </div>
                <label className="flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" className="h-4 w-4" checked={finalM.enabled}
                        onChange={e => setFinalM(f => ({ ...f, enabled: e.target.checked }))} />
                    This discipline has a Final Maneuver
                </label>
                {finalM.enabled && (
                    <div className="space-y-3 rounded-md border p-3">
                        <div className="space-y-1">
                            <Label htmlFor="final-label">Name shown on the sheet</Label>
                            <Input id="final-label" className="max-w-sm" placeholder="e.g. Form & Effectiveness"
                                value={finalM.label} onChange={e => setFinalM(f => ({ ...f, label: e.target.value }))} />
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {finalM.scores.length === 0 && <p className="w-full rounded-md border border-dashed p-3 text-sm text-muted-foreground">No scores yet.</p>}
                            {finalM.scores.map(s => (
                                <span key={s} className="inline-flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-sm font-medium">
                                    {formatScore(s)}
                                    <button type="button" aria-label={`Remove ${s}`} className="rounded-full p-0.5 hover:bg-background"
                                        onClick={() => setFinalM(f => ({ ...f, scores: f.scores.filter(x => x !== s) }))}><X className="h-3.5 w-3.5" /></button>
                                </span>
                            ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Input type="number" step="0.5" inputMode="decimal" placeholder="e.g. 3" className="w-32"
                                value={newFinalScore} onChange={e => setNewFinalScore(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addFinalScore(newFinalScore); } }} />
                            <Button variant="outline" size="sm" onClick={() => addFinalScore(newFinalScore)}><PlusCircle className="mr-1.5 h-4 w-4" />Add score</Button>
                            <Button variant="ghost" size="sm" onClick={() => setFinalM(f => ({ ...f, scores: FINAL_PRESET_SCORES }))}>Use 0 to 5</Button>
                            {finalM.scores.length > 0 && <Button variant="ghost" size="sm" onClick={() => setFinalM(f => ({ ...f, scores: [] }))}>Clear</Button>}
                        </div>
                    </div>
                )}
            </section>}

            {/* Save */}
            <div className="flex items-center gap-3 border-t pt-4">
                <Button onClick={() => handleSave()} disabled={isSaving || !isDirty}>
                    {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}Save
                </Button>
                <Button variant="outline" onClick={() => setCopyOpen(true)}><Copy className="mr-2 h-4 w-4" />Copy from another discipline</Button>
                {isDirty && <span className="text-sm text-amber-600">Unsaved changes</span>}
            </div>
            <Dialog open={warnClasses > 0} onOpenChange={(o) => { if (!o) setWarnClasses(0); }}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Horses are already in this discipline</DialogTitle>
                        <DialogDescription>
                            {warnClasses} {warnClasses === 1 ? 'class' : 'classes'} of this discipline already {warnClasses === 1 ? 'has' : 'have'} horses in the Scoring Portal.
                            Changing, removing, reordering or switching off maneuvers can move their existing scores and notes onto the wrong maneuver.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-2 pt-2">
                        <Button variant="outline" onClick={() => setWarnClasses(0)}>Cancel</Button>
                        <Button variant="destructive" onClick={() => { setWarnClasses(0); handleSave(true); }}>Save anyway</Button>
                    </div>
                </DialogContent>
            </Dialog>
            <CopyRulesDialog open={copyOpen} onOpenChange={setCopyOpen} currentDisciplineId={disciplineId} onPick={applyCopied} />
        </div>
    );
};

export default ScoringRulesEditor;
