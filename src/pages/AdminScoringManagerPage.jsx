import React, { useState, useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import { Loader2, ChevronDown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Navigation from '@/components/Navigation';
import AdminBackButton from '@/components/admin/AdminBackButton';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import ScoringRulesEditor from '@/components/admin/ScoringRulesEditor';
import DisciplineSearchSelect from '@/components/admin/DisciplineSearchSelect';
import { SHEET_TYPES } from '@/lib/scoringSheetTypes';
import { supabase } from '@/lib/supabaseClient';

// Scoring Manager: per-discipline starting score, penalties and maneuver scores.
// The Scoring Portal reads these rules (table: scoring_rules, one row per discipline).
const AdminScoringManagerPage = () => {
    const { toast } = useToast();
    const [associations, setAssociations] = useState([]);
    const [disciplines, setDisciplines] = useState([]);
    const [associationId, setAssociationId] = useState('');
    const [disciplineId, setDisciplineId] = useState('');
    const [loadingDisciplines, setLoadingDisciplines] = useState(false);
    const [loadingRules, setLoadingRules] = useState(false);
    // null = nothing picked yet, { exists: false } = picked but no rules saved yet.
    const [rules, setRules] = useState(null);

    useEffect(() => {
        supabase.from('associations').select('id, name').order('name').then(({ data, error }) => {
            if (error) toast({ title: 'Error loading associations', description: error.message, variant: 'destructive' });
            else setAssociations(data || []);
        });
    }, [toast]);

    // Picking another association clears the discipline and its rules.
    useEffect(() => {
        setDisciplineId('');
        setRules(null);
        setDisciplines([]);
        if (!associationId) return;
        let cancelled = false;
        setLoadingDisciplines(true);
        supabase.from('disciplines').select('id, name, sub_association_type').eq('association_id', associationId).order('name')
            .then(({ data, error }) => {
                if (cancelled) return;
                if (error) toast({ title: 'Error loading disciplines', description: error.message, variant: 'destructive' });
                else setDisciplines(data || []);
                setLoadingDisciplines(false);
            });
        return () => { cancelled = true; };
    }, [associationId, toast]);

    // Load the saved rules for the picked discipline (none yet is normal).
    useEffect(() => {
        setRules(null);
        if (!disciplineId) return;
        let cancelled = false;
        setLoadingRules(true);
        supabase.from('scoring_rules').select('*').eq('discipline_id', String(disciplineId)).maybeSingle()
            .then(({ data, error }) => {
                if (cancelled) return;
                if (error) toast({ title: 'Error loading scoring rules', description: error.message, variant: 'destructive' });
                else setRules(data ? { exists: true, ...data } : { exists: false, starting_score: 70, penalties: [], maneuver_scores: [] });
                setLoadingRules(false);
            });
        return () => { cancelled = true; };
    }, [disciplineId, toast]);

    // Which disciplines already have a score sheet saved: type + date, keyed by discipline id.
    const [linked, setLinked] = useState({});
    useEffect(() => {
        let cancelled = false;
        supabase.from('scoring_rules').select('discipline_id, sheet_type, updated_at').then(({ data }) => {
            if (cancelled || !data) return;
            setLinked(Object.fromEntries(data.map(r => [String(r.discipline_id), r])));
        });
        return () => { cancelled = true; };
    }, [rules?.updated_at, rules?.exists, rules?.sheet_type]);
    const savedDate = r => (r?.updated_at ? new Date(r.updated_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '');
    const linkedDisciplines = disciplines.filter(d => linked[String(d.id)]);
    // Fold / show the "Live in the Scoring Portal" list. The choice is remembered on this computer.
    const [liveFolded, setLiveFolded] = useState(() => localStorage.getItem('scoringManagerLiveFolded') === '1');
    const toggleLive = () => setLiveFolded(f => { localStorage.setItem('scoringManagerLiveFolded', f ? '0' : '1'); return !f; });

    const discipline = disciplines.find(d => String(d.id) === String(disciplineId));
    const disciplineLabel = d => (d.sub_association_type ? `${d.name} (${d.sub_association_type})` : d.name);

    return (
        <>
            <Helmet><title>Scoring Manager - Admin</title></Helmet>
            <div className="min-h-screen bg-background">
                <Navigation />
                <main className="max-w-7xl mx-auto px-4 py-6">
                    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
                        <div className="flex items-center justify-between mb-4">
                            <AdminBackButton />
                            <div className="text-center flex-1">
                                <h1 className="text-2xl md:text-3xl font-bold">Scoring Manager</h1>
                                <p className="text-sm text-muted-foreground">Set the starting score, penalties and maneuver scores for each discipline.</p>
                            </div>
                            <div className="w-[88px]" />
                        </div>

                        <Card className="mb-4">
                            <CardHeader><CardTitle>Choose an association and discipline</CardTitle></CardHeader>
                            <CardContent className="grid gap-4 sm:grid-cols-2">
                                <div className="space-y-1.5">
                                    <Label>Association</Label>
                                    <Select value={associationId} onValueChange={setAssociationId}>
                                        <SelectTrigger><SelectValue placeholder="Pick an association" /></SelectTrigger>
                                        <SelectContent>
                                            {associations.map(a => <SelectItem key={a.id} value={String(a.id)}>{a.name}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="space-y-1.5">
                                    <Label>Discipline</Label>
                                    <DisciplineSearchSelect
                                        value={disciplineId}
                                        onChange={setDisciplineId}
                                        disabled={!associationId || loadingDisciplines}
                                        options={disciplines.map(d => {
                                            const l = linked[String(d.id)];
                                            return {
                                                value: String(d.id),
                                                label: disciplineLabel(d),
                                                badge: l ? (SHEET_TYPES[l.sheet_type] || SHEET_TYPES.general).label : undefined,
                                                note: l ? savedDate(l) && `Saved ${savedDate(l)}` : undefined,
                                            };
                                        })}
                                        placeholder={!associationId ? 'Pick an association first' : loadingDisciplines ? 'Loading...' : disciplines.length === 0 ? 'No disciplines' : 'Pick a discipline'}
                                    />
                                </div>
                            </CardContent>
                        </Card>

                        {associationId && !loadingDisciplines && (
                            <Card className="mb-4">
                                <CardHeader>
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <CardTitle>Live in the Scoring Portal ({linkedDisciplines.length} of {disciplines.length})</CardTitle>
                                            <p className="mt-1.5 text-sm text-muted-foreground">Disciplines of this association that have a score sheet. Click one to open it.</p>
                                        </div>
                                        <Button type="button" variant="ghost" size="icon" onClick={toggleLive}
                                            aria-expanded={!liveFolded} aria-label={liveFolded ? 'Show the list' : 'Fold the list'}
                                            title={liveFolded ? 'Show the list' : 'Fold the list'}>
                                            <ChevronDown className={`h-5 w-5 transition-transform ${liveFolded ? '' : 'rotate-180'}`} />
                                        </Button>
                                    </div>
                                </CardHeader>
                                {!liveFolded && <CardContent>
                                    {linkedDisciplines.length === 0 ? (
                                        <p className="text-sm text-muted-foreground">No disciplines saved yet.</p>
                                    ) : (
                                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                            {linkedDisciplines.map(d => {
                                                const l = linked[String(d.id)];
                                                return (
                                                    <button key={d.id} type="button" onClick={() => setDisciplineId(String(d.id))}
                                                        className="flex flex-col items-start gap-1 rounded-md border p-2 text-left text-sm hover:bg-muted/50">
                                                        <span className="font-medium">{disciplineLabel(d)}</span>
                                                        <span className="flex flex-wrap items-center gap-1.5">
                                                            <Badge variant="outline" className="text-[10px] px-1.5 py-0 bg-blue-50 text-blue-700 border-blue-300">
                                                                {(SHEET_TYPES[l.sheet_type] || SHEET_TYPES.general).label}
                                                            </Badge>
                                                            {savedDate(l) && <span className="text-[10px] text-muted-foreground">Saved {savedDate(l)}</span>}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    )}
                                </CardContent>}
                            </Card>
                        )}

                        {disciplineId && (
                            <Card>
                                <CardHeader>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <CardTitle>{discipline ? disciplineLabel(discipline) : 'Scoring rules'}</CardTitle>
                                        {rules && (rules.exists
                                            ? <Badge variant="secondary">Rules saved</Badge>
                                            : <Badge variant="outline">No rules yet</Badge>)}
                                        {rules?.exists && <Badge>{(SHEET_TYPES[rules.sheet_type] || SHEET_TYPES.general).label}</Badge>}
                                    </div>
                                </CardHeader>
                                <CardContent>
                                    {loadingRules || !rules ? (
                                        <div className="flex justify-center py-10"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>
                                    ) : (
                                        <ScoringRulesEditor
                                            disciplineId={disciplineId}
                                            associationId={associationId}
                                            rules={rules}
                                            onSaved={setRules}
                                        />
                                    )}
                                </CardContent>
                            </Card>
                        )}
                    </motion.div>
                </main>
            </div>
        </>
    );
};

export default AdminScoringManagerPage;
