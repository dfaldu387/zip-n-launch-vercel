/**
 * Are this show's results live to the public?
 *
 * Kept free of any Supabase import so it stays a pure, testable rule — it decides
 * whether an exhibitor at the arena can see a completed score sheet.
 *
 * Results have their OWN Draft / Published switch (project_data.publicPage.resultsPublished),
 * set at the top of Results Entry. Shows that never touched the switch keep the old rule
 * (show published, or the results module published), so nothing disappears when this ships.
 * The database function show_results_published() applies the same rule.
 */
export const isShowPublished = (project) => {
    if (!project) return false;
    const own = project.project_data?.publicPage?.resultsPublished;
    if (own === true) return true;
    if (own === false) return false;
    const status = String(project.status || '').toLowerCase();
    if (['published', 'final', 'publication'].includes(status)) return true;
    return project.project_data?.moduleStatuses?.results === 'published';
};
