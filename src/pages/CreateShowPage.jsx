import React from 'react';
import { Helmet } from 'react-helmet-async';
import { motion, AnimatePresence } from 'framer-motion';
import Navigation from '@/components/Navigation';
import { Card, CardContent, CardFooter, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useShowBuilder } from '@/hooks/useShowBuilder';
import ShowBuilderSteps from '@/components/show-builder/ShowBuilderSteps';
import { Step1_ShowAssociations } from '@/components/show-builder/Step1_ShowAssociations';
import { Step2_ClassesAndDivisions } from '@/components/pbb/Step2_ClassesAndDivisions';
import { ClassConfiguration } from '@/components/pbb/ClassConfiguration';
import GoNamingSelect from '@/components/show-builder/GoNamingSelect';
import { Step3_ArenasAndDates } from '@/components/show-builder/Step3_ArenasAndDates';
import { Step3_ConfigureDivisions } from '@/components/show-builder/Step3_ConfigureDivisions';
import { Step4_ShowDetails } from '@/components/show-builder/Step4_ShowDetails';
import { Step7_ScheduleLayout } from '@/components/show-builder/Step7_ScheduleLayout';
import { Step6_Preview } from '@/components/show-builder/Step6_Preview';
import { LinkToExistingShow } from '@/components/shared/LinkToExistingShow';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Save, Loader2, GitMerge, ListPlus, Settings2, Calendar, MapPin, LayoutGrid, Palette, ShieldCheck, Lock } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { UsageLimitGate } from '@/components/shared/UsageLimitGate';
import { isWizardReadOnly } from '@/lib/moduleStatusService';
import { useToast } from '@/components/ui/use-toast';

const CreateShowPage = () => {
    const { showId } = useParams();
    const { step: currentStep, setCurrentStep, nextStep, prevStep, formData, setFormData, completedSteps, setCompletedSteps, createOrUpdateShow, isLoading, disciplineLibrary, associationsData, divisionsData, existingProjects, resetDisciplines, refreshDisciplineLibrary } = useShowBuilder(showId);
    const isEditMode = !!showId;
    const { toast } = useToast();
    const navigate = useNavigate();

    // A locked or published show must open read-only — Robert's rule is that once a show
    // is finalized nobody can quietly change its associations, classes, or uploads.
    const isReadOnly = isWizardReadOnly(formData, 'editWizard');

    const handleSave = async () => {
        try {
            const project = await createOrUpdateShow(null, 'editWizard', 'draft');
            if (!project) return; // validation failed (name required, duplicate, etc.)
            if (!project.alreadyExisted) {
                toast({
                    title: 'Progress Saved',
                    description: 'Your show has been saved successfully.',
                });
            }
            if (!showId || showId !== project.id) {
                navigate(`/horse-show-manager/edit/${project.id}`, { replace: true });
            }
        } catch (error) {
             toast({
                title: 'Save Failed',
                description: 'Could not save show information. Please try again.',
                variant: 'destructive',
            });
        }
    };

    const handleNext = () => {
        setCompletedSteps(prev => new Set([...prev, currentStep]));
        nextStep();
    };

    const steps = [
        { id: 1, name: 'Event Setup', icon: GitMerge, component: Step1_ShowAssociations },
        { id: 2, name: 'Select Disciplines', icon: ListPlus, component: Step2_ClassesAndDivisions },
        { id: 3, name: 'Configure Classes', icon: Settings2, component: 'ClassConfiguration' },
        { id: 4, name: 'Show Details', icon: Calendar, component: Step4_ShowDetails },
        { id: 5, name: 'Arenas & Dates', icon: MapPin, component: Step3_ArenasAndDates },
        { id: 6, name: 'Organize Schedule', icon: LayoutGrid, component: Step3_ConfigureDivisions },
        { id: 7, name: 'Schedule Layout', icon: Palette, component: Step7_ScheduleLayout },
        { id: 8, name: 'Save & Manage', icon: ShieldCheck, component: Step6_Preview },
    ];

    const CurrentStepComponent = steps.find(s => s.id === currentStep)?.component;

    // Step 5 (Arenas & Dates) needs at least one named arena, otherwise Step 6
    // (Organize Schedule) has nowhere to place classes. Block "Next" until then.
    const hasNamedArena = (formData.arenas || []).some(a => (a.name || '').trim() !== '');
    const isNextDisabled = currentStep === 5 && !hasNamedArena;

    // A step only gets its check mark when "Next"/"Save" is pressed on it, so jumping
    // ahead with the step bar left Arenas & Dates gray even when it was filled in.
    // Treat step 5 as done whenever its own rule (a named arena) is met.
    const effectiveCompletedSteps = hasNamedArena && !completedSteps.has(5)
        ? new Set([...completedSteps, 5])
        : completedSteps;

    return (
        <UsageLimitGate toolName="Horse Show Manager" isEditing={isEditMode}>
            <Helmet>
                <title>Schedule & Arena Setup - Horse Show Manager</title>
                <meta name="description" content="Build your horse show schedule and details step-by-step." />
            </Helmet>
            <div className="min-h-screen bg-background">
                <Navigation />
                <main className="container mx-auto px-4 py-8">
                    <PageHeader
                        title="Schedule & Arena Setup"
                        subtitle={`Step ${currentStep} of ${steps.length} — ${steps[currentStep - 1]?.name}`}
                        backTo={showId ? `/horse-show-manager/show/${showId}` : '/horse-show-manager'}
                    />
                    
                    <div className="max-w-7xl mx-auto">
                        <ShowBuilderSteps
                            currentStep={currentStep}
                            completedSteps={effectiveCompletedSteps}
                            setCurrentStep={setCurrentStep}
                            steps={steps}
                            isEditMode={isEditMode}
                        />

                        {!isEditMode && currentStep === 1 && (
                            <LinkToExistingShow
                                existingProjects={existingProjects}
                                linkedProjectId={formData.linkedProjectId || null}
                                onLink={(projectId) => {
                                    if (projectId === 'none') {
                                        setFormData(prev => ({ ...prev, linkedProjectId: null }));
                                    } else {
                                        const project = existingProjects.find(p => p.id === projectId);
                                        const pd = project?.project_data || {};
                                        setFormData(prev => ({
                                            ...prev,
                                            linkedProjectId: projectId,
                                            showName: pd.showName || prev.showName,
                                            showNumber: pd.showNumber || prev.showNumber,
                                            associations: pd.associations || prev.associations,
                                            customAssociations: pd.customAssociations || prev.customAssociations,
                                            primaryAffiliates: pd.primaryAffiliates || prev.primaryAffiliates,
                                            subAssociationSelections: pd.subAssociationSelections || prev.subAssociationSelections,
                                            disciplines: pd.disciplines || prev.disciplines,
                                            startDate: pd.startDate || prev.startDate,
                                            endDate: pd.endDate || prev.endDate,
                                            venueAddress: pd.venueAddress || prev.venueAddress,
                                            venueName: pd.venueName || prev.venueName,
                                            arenas: pd.arenas || prev.arenas,
                                            officials: pd.officials || prev.officials,
                                            staff: pd.staff || prev.staff,
                                            showBill: pd.showBill || prev.showBill,
                                            layoutSettings: pd.layoutSettings || prev.layoutSettings,
                                            goNaming: pd.goNaming || prev.goNaming,
                                        }));
                                        // Silent link — no popup
                                    }
                                }}
                                onDuplicated={(newProject) => {
                                    navigate(`/horse-show-manager/edit/${newProject.id}`, { replace: true });
                                }}
                                description="Link to an existing show to auto-fill details, or duplicate a previous show."
                            />
                        )}

                        {isReadOnly && (
                            <div className="mt-8 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
                                <Lock className="h-4 w-4 flex-shrink-0" />
                                <span>This show is locked. Every step is read-only — unlock it on Step 8 (Save &amp; Manage) to edit.</span>
                            </div>
                        )}

                        <Card className={`mt-8 glass-effect ${isReadOnly ? 'opacity-75' : ''}`}>
                            {/* One place locks the whole wizard: a disabled fieldset turns off every
                                input, checkbox, select and button on every step at once, so a locked
                                show can never be half-editable. Step 8 (Save & Manage) is exempt — it
                                holds the Manage Status buttons (Draft = unlock), so disabling it would
                                trap the user with no way to unlock, exactly like the Pattern Book Builder. */}
                            <fieldset disabled={isReadOnly && currentStep !== 8} className="min-w-0 m-0 border-0 p-0">
                            <AnimatePresence mode="wait">
                                { isLoading ? (
                                    <CardContent className="flex items-center justify-center p-16">
                                        <Loader2 className="h-12 w-12 animate-spin text-primary" />
                                    </CardContent>
                                ) : CurrentStepComponent === 'ClassConfiguration' ? (
                                    <div key={currentStep}>
                                        <CardHeader className="pb-3">
                                            <CardTitle className="text-xl">Step 3: Configure Classes</CardTitle>
                                            <CardDescription className="text-sm">Drag to reorder, expand to pick the divisions and add dates for each class. Patterns are grouped in the Pattern Book Builder.</CardDescription>
                                        </CardHeader>
                                        <CardContent>
                                            <GoNamingSelect formData={formData} setFormData={setFormData} />
                                            <ClassConfiguration
                                                formData={formData}
                                                setFormData={setFormData}
                                                isOpenShowMode={formData.showType === 'open-unaffiliated' || !!formData.associations?.['open-show']}
                                                associationsData={associationsData}
                                                divisionsData={divisionsData}
                                                isReadOnly={isReadOnly}
                                                groupingEnabled={false}
                                            />
                                        </CardContent>
                                    </div>
                                ) : CurrentStepComponent ? (
                                    <CurrentStepComponent
                                        key={currentStep}
                                        formData={formData}
                                        setFormData={setFormData}
                                        stepNumber={currentStep}
                                        disciplineLibrary={disciplineLibrary}
                                        associationsData={associationsData}
                                        divisionsData={divisionsData}
                                        existingProjects={existingProjects}
                                        resetDisciplines={resetDisciplines}
                                        createOrUpdateShow={createOrUpdateShow}
                                        onRefreshDisciplines={refreshDisciplineLibrary}
                                        showTimedAdditional={true}
                                        isReadOnly={isReadOnly}
                                    />
                                ) : (
                                    <CardContent className="flex items-center justify-center p-16">
                                        <p>Step not found.</p>
                                    </CardContent>
                                )}
                            </AnimatePresence>
                            </fieldset>
                            <CardFooter className="p-6 flex justify-between items-center border-t border-border">
                                <Button variant="outline" onClick={prevStep} disabled={currentStep === 1}>
                                    <ArrowLeft className="mr-2 h-4 w-4" /> Back
                                </Button>
                                {currentStep < steps.length && (
                                    <div className="flex items-center gap-2">
                                        <Button variant="secondary" onClick={handleSave} disabled={isLoading || isReadOnly} title={isReadOnly ? 'This show is locked — unlock it to make changes' : undefined}>
                                            {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                            Save Progress
                                        </Button>
                                        <Button onClick={handleNext} disabled={isNextDisabled} title={isNextDisabled ? 'Add at least one named arena to continue' : undefined}>Next <ArrowRight className="ml-2 h-4 w-4" /></Button>
                                    </div>
                                )}
                            </CardFooter>
                        </Card>
                    </div>
                </main>
            </div>
        </UsageLimitGate>
    );
};

export default CreateShowPage;