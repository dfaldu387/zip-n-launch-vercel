// Route map for a show's scoped tool sections. Keys mirror SHOW_SECTIONS in
// HorseShowManagerPage.jsx (Manage Access section picker) and the `modules`
// list in ShowWorkspacePage.jsx — an admin's `sections` entry uses these keys.
// Kept here too so StaffPortalPage can navigate straight to a scoped tool
// without importing a page component's local module list.
export const SHOW_SECTION_ROUTES = {
  editWizard: (showId) => `/horse-show-manager/edit/${showId}`,
  showStructure: (showId) => `/horse-show-manager/show-structure-expenses/${showId}`,
  feeStructure: (showId) => `/horse-show-manager/fee-structure/${showId}`,
  contracts: (showId) => `/horse-show-manager/employee-management/contracts?showId=${showId}`,
  employeeReports: (showId) => `/horse-show-manager/employee-reports/${showId}`,
  patternBook: (showId) => `/horse-show-manager/show/${showId}`,
  budgeting: (showId) => `/horse-show-manager/employee-budgeting/${showId}`,
  employeeScheduling: (showId) => `/horse-show-manager/employee-scheduling/${showId}`,
  patternsScoresheets: (showId) => `/horse-show-manager/patterns-scoresheets/${showId}`,
  scoringPortal: (showId) => `/horse-show-manager/scoring-portal/${showId}?from=show`,
  equipment: (showId) => `/horse-show-manager/equipment-planning/${showId}`,
  results: (showId) => `/horse-show-manager/results-management/${showId}`,
  awards: (showId) => `/horse-show-manager/awards-management/${showId}`,
  financials: (showId) => `/horse-show-manager/financials/${showId}`,
  housing: (showId) => `/horse-show-manager/housing-grounds-manager/${showId}`,
};

export const SHOW_SECTION_TITLES = {
  editWizard: 'Schedule & Arena Setup',
  showStructure: 'Show Structure & Expenses',
  feeStructure: 'Fee Structure & Sponsors',
  contracts: 'Contract Management',
  employeeReports: 'Reports Center',
  patternBook: 'Pattern Book',
  budgeting: 'Employee Budgeting Tool',
  employeeScheduling: 'Employee / Arena Scheduling',
  patternsScoresheets: 'Patterns & Scoresheets',
  scoringPortal: 'Scoring Portal',
  equipment: 'Equipment Management',
  results: 'Results Entry',
  awards: 'Awards Management',
  financials: 'Financials & Analytics',
  housing: 'Stalling & Grounds Manager',
};

// Order used by the Manage Access section picker.
export const SHOW_SECTIONS = [
  'editWizard', 'patternBook', 'feeStructure', 'showStructure', 'budgeting',
  'employeeScheduling', 'contracts', 'employeeReports', 'patternsScoresheets', 'scoringPortal',
  'results', 'awards', 'equipment', 'financials', 'housing',
].map((key) => ({ key, title: SHOW_SECTION_TITLES[key] }));

// A section that is also opened by other sections' access: someone with Results Entry or
// Patterns & Scoresheets could already open the Scoring Portal before it had its own entry.
export const SECTION_ALSO_OPENED_BY = {
  scoringPortal: ['patternsScoresheets', 'results'],
  publicBranding: ['housing'],
};

// Which section a page belongs to, from its URL. Pages not listed here (the show hub itself,
// travel, check-in, show dashboard...) return null and are not limited to one section.
const PATH_SECTIONS = [
  ['/horse-show-manager/edit/', 'editWizard'],
  ['/horse-show-manager/schedule-builder', 'editWizard'],
  ['/horse-show-manager/show-structure-expenses', 'showStructure'],
  ['/horse-show-manager/fee-structure', 'feeStructure'],
  ['/horse-show-manager/employee-management/contracts', 'contracts'],
  ['/horse-show-manager/employee-reports', 'employeeReports'],
  ['/horse-show-manager/employee-budgeting', 'budgeting'],
  ['/horse-show-manager/employee-scheduling', 'employeeScheduling'],
  ['/horse-show-manager/patterns-scoresheets', 'patternsScoresheets'],
  ['/horse-show-manager/scoring-portal', 'scoringPortal'],
  ['/horse-show-manager/results-management', 'results'],
  ['/horse-show-manager/awards-management', 'awards'],
  ['/horse-show-manager/equipment-planning', 'equipment'],
  ['/horse-show-manager/financials', 'financials'],
  ['/horse-show-manager/housing-grounds-manager', 'housing'],
  ['/horse-show-manager/public-branding', 'publicBranding'],
];
export const sectionKeyForPath = (pathname = '') => {
  const hit = PATH_SECTIONS.find(([prefix]) => pathname === prefix || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`) || pathname === prefix.replace(/\/$/, ''));
  return hit ? hit[1] : null;
};

// The dashboard's buckets and the tools in each, in default order. Mirrors the `modules`
// list in ShowWorkspacePage.jsx; the top menu uses it to follow the user's dashboard order.
export const DASHBOARD_BUCKETS = [
  { name: 'Show Setup', keys: ['editWizard', 'patternBook', 'feeStructure', 'showStructure'] },
  { name: 'Employee Management', keys: ['budgeting', 'employeeScheduling', 'contracts', 'employeeReports'] },
  { name: 'Show Management', keys: ['patternsScoresheets', 'scoringPortal', 'results', 'awards', 'equipment', 'financials', 'publicBranding'] },
  { name: 'Facility Management', keys: ['housing'] },
];

/** May someone scoped to `sections` open the page of `sectionKey`? */
export const sectionAllowed = (sectionKey, sections = []) => {
  if (!sectionKey) return true;
  return [sectionKey, ...(SECTION_ALSO_OPENED_BY[sectionKey] || [])].some((k) => sections.includes(k));
};

// Where a click on a show/role entry should land: Full Admin (and anyone with
// more than one section) goes to the show's hub; a Section Admin scoped to
// exactly one section jumps straight to that tool.
export const routeForShowAccess = (showId, role, sections = []) => {
  if (role === 'section_admin' && sections.length === 1 && SHOW_SECTION_ROUTES[sections[0]]) {
    return SHOW_SECTION_ROUTES[sections[0]](showId);
  }
  return `/horse-show-manager/show/${showId}`;
};
