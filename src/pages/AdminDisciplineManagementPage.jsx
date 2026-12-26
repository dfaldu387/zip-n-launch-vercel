import React, { useState, useEffect, useCallback } from 'react';
import { Helmet } from 'react-helmet-async';
import { motion } from 'framer-motion';
import { BookCopy, Loader2, PlusCircle, Edit, Trash2, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import Navigation from '@/components/Navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { supabase } from '@/lib/supabaseClient';
import { Checkbox } from '@/components/ui/checkbox';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import AdminBackButton from '@/components/admin/AdminBackButton';
import { DeleteReferenceDialog } from '@/components/admin/DeleteReferenceDialog';
import { logDelete } from '@/lib/auditLog';

// One "type" instead of Category + Pattern Type. Each type sets the same three fields the app already reads.
const DISCIPLINE_TYPES = {
    custom:     { label: 'Pattern & Score Sheet (Custom pattern)',   category: 'pattern_and_scoresheet', pattern_type: 'custom',          group: null },
    rulebook:   { label: 'Pattern & Score Sheet (Rulebook pattern)', category: 'pattern_and_scoresheet', pattern_type: 'rulebook',        group: null },
    scoresheet: { label: 'Score Sheet Only',                          category: 'scoresheet_only',        pattern_type: 'scoresheet_only', group: null },
    timed:      { label: 'Timed Class (no score sheet)',              category: 'none',                   pattern_type: 'none',            group: 'timed' },
    additional: { label: 'Additional Performance Class (no score sheet)', category: 'none',               pattern_type: 'none',            group: 'additional' },
};
const GROUP_FOR_TYPE = { custom: 'custom_patterns', rulebook: 'rulebook_patterns', scoresheet: 'scoresheet_only' };

const getDisciplineType = (d) => {
    if (!d) return '';
    if (d.discipline_group === 'timed') return 'timed';
    if (d.discipline_group === 'additional') return 'additional';
    if (d.pattern_type === 'custom') return 'custom';
    if (d.pattern_type === 'rulebook') return 'rulebook';
    if (['scoresheet_only', 'scoresheet', 'none'].includes(d.pattern_type) || (d.category || '').toLowerCase().includes('scoresheet') || (d.category || '').toLowerCase().includes('score sheet')) return 'scoresheet';
    return d.name || d.category || d.pattern_type ? 'other' : '';
};
const typeLabel = (d) => { const t = getDisciplineType(d); return DISCIPLINE_TYPES[t]?.label.replace(/ \(.*\)$/, '') || (t === 'other' ? `Other (${d.category || d.pattern_type})` : '—'); };

const emptyDiscipline = { name: '', category: '', pattern_type: '', discipline_group: null, open_divisions: false, sort_order: 0, association_id: null, sub_association_type: null, is_live: true };

const Help = ({ children }) => <p className="text-xs text-muted-foreground">{children}</p>;

const DisciplineForm = ({ discipline, onSave, onCancel, isSaving, associations }) => {
    const [formData, setFormData] = useState(emptyDiscipline);

    useEffect(() => {
        setFormData(discipline || emptyDiscipline);
    }, [discipline]);

    const handleChange = (field, value) => setFormData(prev => ({ ...prev, [field]: value }));
    const handleSubmit = (e) => { e.preventDefault(); onSave(formData); };

    const currentType = getDisciplineType(formData);
    const handleTypeChange = (type) => {
        const t = DISCIPLINE_TYPES[type];
        if (!t) return;
        // A class that already used the group scheme keeps using it
        const group = t.group || (formData.discipline_group ? GROUP_FOR_TYPE[type] : null);
        setFormData(prev => ({ ...prev, category: t.category, pattern_type: t.pattern_type, discipline_group: group }));
    };

    const assoc = associations.find(a => a.id === formData.association_id);
    const subTypes = assoc?.sub_association_info?.types || [];

    return (
        <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="name">Discipline Name</Label><Input id="name" value={formData.name} onChange={e => handleChange('name', e.target.value)} required /></div>
            <div className="space-y-2">
                <Label>Type</Label>
                <Select onValueChange={handleTypeChange} value={DISCIPLINE_TYPES[currentType] ? currentType : undefined}>
                    <SelectTrigger><SelectValue placeholder={currentType === 'other' ? `Other (${formData.category || formData.pattern_type}) - pick a type to change` : 'Select type'} /></SelectTrigger>
                    <SelectContent>{Object.entries(DISCIPLINE_TYPES).map(([k, t]) => <SelectItem key={k} value={k}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
                <Help>Timed and Additional classes have no score sheet, but can still be used in the Scoring Portal. They are offered in the Show Builder.</Help>
            </div>
            <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                    <Label htmlFor="association_id">Associated With</Label>
                    <Select onValueChange={value => setFormData(prev => ({ ...prev, association_id: value === '__none__' ? null : value, sub_association_type: null }))} value={formData.association_id || '__none__'}>
                        <SelectTrigger><SelectValue placeholder="Select association" /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="__none__">None</SelectItem>
                            {associations.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </div>
                <div className="space-y-2">
                    <Label htmlFor="sub_association_type">Sub-Type</Label>
                    {subTypes.length > 0 ? (
                        <Select onValueChange={value => handleChange('sub_association_type', value === '__none__' ? null : value)} value={formData.sub_association_type || '__none__'}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="__none__">None (all sub-types)</SelectItem>
                                {subTypes.map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                                {formData.sub_association_type && !subTypes.some(t => t.id === formData.sub_association_type) && <SelectItem value={formData.sub_association_type}>{formData.sub_association_type} (old value)</SelectItem>}
                            </SelectContent>
                        </Select>
                    ) : (
                        <Input id="sub_association_type" value={formData.sub_association_type || ''} onChange={e => handleChange('sub_association_type', e.target.value || null)} placeholder={assoc ? 'This association has no sub-types' : 'Pick an association first'} />
                    )}
                    <Help>{subTypes.length > 0 ? `Choose which ${assoc?.sub_association_info?.label || 'sub-type'} this class belongs to.` : 'Only used by associations with sub-types (like AHA, PHBA, PtHA) or 4-H cities.'}</Help>
                </div>
            </div>
            <div className="space-y-2">
                <Label htmlFor="sort_order">Sort Order</Label>
                <Input id="sort_order" type="number" value={formData.sort_order} onChange={e => handleChange('sort_order', parseInt(e.target.value, 10) || 0)} />
                <Help>The position of this class in its list on the class-picking screens. Smaller number shows higher. Same number: alphabetical.</Help>
            </div>
            <div className="flex items-center justify-between rounded-md border p-3">
                <div><Label htmlFor="is_live">Live</Label><Help>Off = hidden when people pick classes. Shows already saved keep their copy.</Help></div>
                <Switch id="is_live" checked={formData.is_live !== false} onCheckedChange={c => handleChange('is_live', c)} />
            </div>
            <div className="space-y-1">
                <div className="flex items-center space-x-2"><Checkbox id="open_divisions" checked={!!formData.open_divisions} onCheckedChange={checked => handleChange('open_divisions', checked)} /><Label htmlFor="open_divisions">Has Open Divisions</Label></div>
                <Help>Note only. The class screens do not use this yet. Open / Amateur / Youth come from the association's Divisions.</Help>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={onCancel}>Cancel</Button><Button type="submit" disabled={isSaving}>{isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Save</Button></DialogFooter>
        </form>
    );
};

const AdminDisciplineManagementPage = () => {
    const { toast } = useToast();
    const [disciplines, setDisciplines] = useState([]);
    const [associations, setAssociations] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [editingDiscipline, setEditingDiscipline] = useState(null);
    const [isSaving, setIsSaving] = useState(false);
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const [deletingDiscipline, setDeletingDiscipline] = useState(null);
    const [page, setPage] = useState(0);
    const [count, setCount] = useState(0);
    // 'all' = every association, 'none' = disciplines with no association.
    const [associationFilter, setAssociationFilter] = useState('all');
    const [typeFilter, setTypeFilter] = useState('all');
    const [liveFilter, setLiveFilter] = useState('all');
    const RPP = 10;

    const fetchData = useCallback(async () => {
        setIsLoading(true);
        const from = page * RPP;
        const to = from + RPP - 1;

        let query = supabase.from('disciplines').select('*', { count: 'exact' });
        if (searchTerm) { query = query.ilike('name', `%${searchTerm}%`); }
        if (associationFilter === 'none') { query = query.is('association_id', null); }
        else if (associationFilter !== 'all') { query = query.eq('association_id', associationFilter); }
        if (typeFilter === 'custom') query = query.eq('pattern_type', 'custom');
        else if (typeFilter === 'rulebook') query = query.eq('pattern_type', 'rulebook');
        else if (typeFilter === 'scoresheet') query = query.or('pattern_type.in.(scoresheet_only,scoresheet),and(pattern_type.eq.none,discipline_group.is.null),discipline_group.eq.scoresheet_only');
        else if (typeFilter === 'timed') query = query.eq('discipline_group', 'timed');
        else if (typeFilter === 'additional') query = query.eq('discipline_group', 'additional');
        if (liveFilter === 'live') query = query.neq('is_live', false);
        else if (liveFilter === 'off') query = query.eq('is_live', false);
        query = query.order('sort_order').order('name').range(from, to);

        const { data, error, count } = await query;
        if (error) { toast({ title: 'Error fetching disciplines', description: error.message, variant: 'destructive' }); }
        else { setDisciplines(data); setCount(count); }

        const { data: associationsData, error: associationsError } = await supabase.from('associations').select('*').order('name');
        if (associationsError) { toast({ title: 'Error fetching associations', description: associationsError.message, variant: 'destructive' }); }
        else { setAssociations(associationsData); }

        setIsLoading(false);
    }, [toast, page, searchTerm, associationFilter, typeFilter, liveFilter]);

    useEffect(() => { fetchData(); }, [fetchData]);

    const handleSave = async (formData) => {
        setIsSaving(true);
        const { id, associations, ...upsertData } = formData;
        const { error } = await supabase.from('disciplines').upsert({ id, ...upsertData });

        if (error) { toast({ title: 'Error saving discipline', description: error.message, variant: 'destructive' }); }
        else { toast({ title: `Discipline ${id ? 'updated' : 'created'}!` }); setIsDialogOpen(false); setEditingDiscipline(null); fetchData(); }

        setIsSaving(false);
    };

    // The confirmation now lists what the discipline is used by first — shows keep
    // their copy of the id inside project_data, so nothing here can fail loudly.
    const handleDelete = async () => {
        const discipline = deletingDiscipline;
        if (!discipline) return;
        setDeletingDiscipline(null);
        const { error } = await supabase.from('disciplines').delete().match({ id: discipline.id });
        if (error) { toast({ title: 'Error deleting discipline', description: error.message, variant: 'destructive' }); }
        else {
            logDelete('discipline', discipline.id, { name: discipline.name, association_id: discipline.association_id });
            toast({ title: 'Discipline deleted!' });
            fetchData();
        }
    };

    // Quick Live switch in the list: saves right away
    const handleQuickLive = async (d, value) => {
        setDisciplines(prev => prev.map(x => x.id === d.id ? { ...x, is_live: value } : x));
        const { error } = await supabase.from('disciplines').update({ is_live: value }).eq('id', d.id);
        if (error) {
            setDisciplines(prev => prev.map(x => x.id === d.id ? { ...x, is_live: !value } : x));
            toast({ title: 'Could not save', description: error.message, variant: 'destructive' });
        }
    };

    const openForm = (discipline = null) => { 
        setEditingDiscipline(discipline); 
        setIsDialogOpen(true); 
    };
    const totalPages = Math.ceil(count / RPP);

    return (
        <>
            <Helmet><title>Discipline Management - Admin</title></Helmet>
            <div className="min-h-screen bg-background">
                <Navigation />
                <main className="container mx-auto px-4 py-6">
                    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
                        <div className="flex items-center justify-between mb-4">
                            <AdminBackButton />
                            <div className="text-center flex-1">
                                <h1 className="text-2xl md:text-3xl font-bold">Discipline Management</h1>
                                <p className="text-sm text-muted-foreground">Manage disciplines and their associations.</p>
                            </div>
                            <Button onClick={() => openForm()}><PlusCircle className="mr-2 h-4 w-4" /> Add Discipline</Button>
                        </div>

                        <Card>
                            <CardHeader>
                                <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center">
                                    <CardTitle>All Disciplines ({count})</CardTitle>
                                    <Select value={associationFilter} onValueChange={v => { setAssociationFilter(v); setPage(0); }}>
                                        <SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="All associations" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">All associations</SelectItem>
                                            <SelectItem value="none">No association</SelectItem>
                                            {associations.map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                    <Select value={typeFilter} onValueChange={v => { setTypeFilter(v); setPage(0); }}>
                                        <SelectTrigger className="w-full sm:w-52"><SelectValue placeholder="All types" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">All types</SelectItem>
                                            {Object.entries(DISCIPLINE_TYPES).map(([k, t]) => <SelectItem key={k} value={k}>{t.label.replace(/ \(.*\)$/, '')}{k === 'custom' ? ' (Custom)' : k === 'rulebook' ? ' (Rulebook)' : ''}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                    <Select value={liveFilter} onValueChange={v => { setLiveFilter(v); setPage(0); }}>
                                        <SelectTrigger className="w-full sm:w-36"><SelectValue placeholder="Live status" /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">Live + Not live</SelectItem>
                                            <SelectItem value="live">Live only</SelectItem>
                                            <SelectItem value="off">Not live only</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <div className="relative w-full sm:max-w-sm">
                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                        <Input placeholder="Search disciplines..." className="pl-9" value={searchTerm} onChange={e => { setSearchTerm(e.target.value); setPage(0); }} />
                                    </div>
                                </div>
                            </CardHeader>
                            <CardContent>
                                {isLoading ? <div className="flex justify-center py-20"><Loader2 className="h-12 w-12 animate-spin text-primary" /></div> : (
                                    <div className="overflow-x-auto">
                                        <Table>
                                            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Type</TableHead><TableHead>Live</TableHead><TableHead>Association</TableHead><TableHead>Sub-Type</TableHead><TableHead>Open Divisions</TableHead><TableHead>Sort</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
                                            <TableBody>
                                                {disciplines.map(d => (
                                                    <TableRow key={d.id}>
                                                        <TableCell className="font-medium">{d.name}</TableCell>
                                                        <TableCell className="whitespace-nowrap">{typeLabel(d)}</TableCell>
                                                        <TableCell><Switch checked={d.is_live !== false} onCheckedChange={c => handleQuickLive(d, c)} /></TableCell>
                                                        <TableCell>
                                                            {d.association_id ? <Badge variant="secondary">{associations.find(a => a.id === d.association_id)?.name || d.association_id}</Badge> : 'None'}
                                                        </TableCell>
                                                        <TableCell>{associations.find(a => a.id === d.association_id)?.sub_association_info?.types?.find(t => t.id === d.sub_association_type)?.name || d.sub_association_type || 'N/A'}</TableCell>
                                                        <TableCell>{d.open_divisions ? <Badge variant="secondary">Yes</Badge> : <span className="text-muted-foreground">No</span>}</TableCell>
                                                        <TableCell>{d.sort_order}</TableCell>
                                                        <TableCell className="text-right">
                                                            <Button variant="ghost" size="icon" onClick={() => openForm(d)}><Edit className="h-4 w-4" /></Button>
                                                            <Button variant="ghost" size="icon" className="text-destructive" onClick={() => setDeletingDiscipline(d)}><Trash2 className="h-4 w-4" /></Button>
                                                        </TableCell>
                                                    </TableRow>
                                                ))}
                                            </TableBody>
                                        </Table>
                                    </div>
                                )}
                                {disciplines.length === 0 && !isLoading && <div className="text-center py-10 text-muted-foreground">No disciplines found.</div>}
                            </CardContent>
                            <div className="flex items-center justify-end space-x-2 p-4 border-t">
                                <span className="text-sm text-muted-foreground">Page {page + 1} of {totalPages}</span>
                                <Button variant="outline" size="sm" onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}><ChevronLeft className="h-4 w-4" /></Button>
                                <Button variant="outline" size="sm" onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1}><ChevronRight className="h-4 w-4" /></Button>
                            </div>
                        </Card>
                    </motion.div>
                </main>
            </div>

            <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
                <DialogContent className="sm:max-w-[520px] max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{editingDiscipline?.id ? 'Edit' : 'Create'} Discipline</DialogTitle><DialogDescription>Fill in the discipline details.</DialogDescription></DialogHeader>
                    <DisciplineForm 
                        discipline={editingDiscipline} 
                        onSave={handleSave} 
                        onCancel={() => setIsDialogOpen(false)} 
                        isSaving={isSaving} 
                        associations={associations} 
                    />
                </DialogContent>
            </Dialog>

            <DeleteReferenceDialog
                isOpen={!!deletingDiscipline}
                onClose={() => setDeletingDiscipline(null)}
                onConfirm={handleDelete}
                kind="discipline"
                typeLabel="discipline"
                id={deletingDiscipline?.id}
                name={deletingDiscipline?.name}
            />
        </>
    );
};

export default AdminDisciplineManagementPage;