import React, { useState, useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import Navigation from '@/components/Navigation';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2, FileText, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/shared/PageHeader';
import { LinkToExistingShow } from '@/components/shared/LinkToExistingShow';
import { ResultsDashboard } from '@/components/show-builder/results/ResultsDashboard';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { useToast } from '@/components/ui/use-toast';
import { stampModuleStatusOnSave, isWizardReadOnly } from '@/lib/moduleStatusService';
import { updateProjectData } from '@/lib/updateProjectData';
import { fetchAdminShowsAndBooks, canPostResults } from '@/lib/showAccess';
import NoResultsAccess from '@/components/results/NoResultsAccess';
import { ModuleLockGuard } from '@/components/shared/ModuleLockGuard';
import ResultsPublishCard from '@/components/results/ResultsPublishCard';

const ResultsManagementPage = () => {
    const { showId } = useParams();
    const navigate = useNavigate();
    const { user, isAdmin } = useAuth();
    const { toast } = useToast();
    const [shows, setShows] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [selectedShow, setSelectedShow] = useState(null);
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        const fetchShows = async () => {
            if (!user) { setIsLoading(false); return; }
            const { data, error } = await supabase
                .from('projects')
                .select('id, project_name, project_type, project_data, status, created_at, user_id, admins')
                .not('project_type', 'in', '("pattern_folder","pattern_hub","pattern_upload","contract")')
                .eq('user_id', user.id)
                .order('created_at', { ascending: false });
            let combined = data || [];
            // Shows I administer but do not own belong in the picker too.
            if (!error && !showId) {
                const { shows: adminShows } = await fetchAdminShowsAndBooks(supabase, user.id);
                combined = [...combined, ...adminShows.filter(a => !combined.some(s => s.id === a.id))];
            }
            if (!error && showId && !combined.some(s => s.id === showId)) {
                // Not one of my own shows — I may still be a Full/Section Admin on
                // it via Manage Access. RLS on `projects` allows owner OR admin.
                const { data: adminShow } = await supabase
                    .from('projects')
                    .select('id, project_name, project_type, project_data, status, created_at, user_id, admins')
                    .eq('id', showId)
                    .maybeSingle();
                if (adminShow) combined = [...combined, adminShow];
            }
            if (!error) {
                setShows(combined);
                if (showId) {
                    const match = combined.find(s => s.id === showId);
                    if (match) setSelectedShow(match);
                }
            }
            setIsLoading(false);
        };
        fetchShows();
    }, [user, showId]);

    const isReadOnly = isWizardReadOnly(selectedShow?.project_data, 'results');

    const handleSave = async (updatedProjectData) => {
        if (!selectedShow || isReadOnly) return false; // a locked section must never write back
        setIsSaving(true);
        try {
            // Only `results` is this page's; everything else comes from the newest copy.
            const dataWithStatus = await updateProjectData(supabase, selectedShow.id, (latest) => {
                if (isWizardReadOnly(latest, 'results')) throw new Error('Results Entry has been locked. Refresh the page.');
                return stampModuleStatusOnSave({ ...latest, results: updatedProjectData.results }, 'results');
            });
            setSelectedShow(prev => ({ ...prev, project_data: dataWithStatus }));
            setShows(prev => prev.map(s => s.id === selectedShow.id ? { ...s, project_data: dataWithStatus } : s));
            toast({ title: 'Results Saved', description: 'All results data has been saved successfully.' });
            return true;
        } catch (error) {
            toast({ title: 'Error saving', description: error.message, variant: 'destructive' });
            return false;
        } finally {
            setIsSaving(false);
        }
    };

    // Draft / Published switch for the public Results page. Writes only publicPage.resultsPublished
    // on the newest saved copy, so it also works while Results Entry itself is locked.
    const [isPublishing, setIsPublishing] = useState(false);
    const handlePublish = async (value) => {
        if (!selectedShow) return;
        setIsPublishing(true);
        try {
            const next = await updateProjectData(supabase, selectedShow.id, (latest) => ({
                ...latest,
                publicPage: { ...(latest.publicPage || {}), resultsPublished: value },
            }));
            setSelectedShow(prev => ({ ...prev, project_data: next }));
            setShows(prev => prev.map(s => s.id === selectedShow.id ? { ...s, project_data: next } : s));
            toast({
                title: value ? 'Results published' : 'Results set to Draft',
                description: value ? 'The Results page is open to the public. Classes appear once posted.' : 'The public Results page is closed.',
            });
        } catch (error) {
            toast({ title: 'Could not change the Results status', description: error.message, variant: 'destructive' });
        } finally {
            setIsPublishing(false);
        }
    };

    if (isLoading) {
        return (
            <div className="flex h-screen items-center justify-center">
                <Loader2 className="h-12 w-12 animate-spin text-primary" />
            </div>
        );
    }

    // Only the owner and admins post results.
    if (showId && selectedShow && !canPostResults(selectedShow, user, isAdmin)) return <NoResultsAccess />;

    return (
        <>
            <Helmet><title>Results Entry - Horse Show Manager</title></Helmet>
            <div className="min-h-screen bg-background">
                <Navigation />
                <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
                    <PageHeader
                        title="Results Entry"
                        backTo={showId ? `/horse-show-manager/show/${showId}` : '/horse-show-manager'}
                    />

                    {selectedShow && (
                        <div className="mb-6 flex flex-wrap gap-2">
                            <Button variant="outline" size="sm" onClick={() => navigate(`/horse-show-manager/patterns-scoresheets/${selectedShow.id}`)}>
                                <FileText className="h-4 w-4 mr-2" /> Patterns &amp; Scoresheets
                            </Button>
                            <Button variant="outline" size="sm" onClick={() => window.open(`/event-results/${selectedShow.id}`, '_blank')}>
                                <Trophy className="h-4 w-4 mr-2" /> View Results
                            </Button>
                        </div>
                    )}

                    {selectedShow && (
                        <ResultsPublishCard show={selectedShow} onPublish={handlePublish} busy={isPublishing} />
                    )}

                    {!showId && (
                        <div className="mb-6">
                            <LinkToExistingShow
                                existingProjects={shows}
                                linkedProjectId={selectedShow?.id || null}
                                onLink={(projectId) => {
                                    if (projectId === 'none') { setSelectedShow(null); return; }
                                    const show = shows.find(s => s.id === projectId);
                                    if (show) setSelectedShow(show);
                                }}
                                description="Link to an existing show to enter results."
                            />
                        </div>
                    )}

                    {selectedShow && (
                        <ModuleLockGuard isLocked={isReadOnly} moduleName="Results Entry">
                            <ResultsDashboard show={selectedShow} onSave={handleSave} isSaving={isSaving} />
                        </ModuleLockGuard>
                    )}
                </main>
            </div>
        </>
    );
};

export default ResultsManagementPage;
