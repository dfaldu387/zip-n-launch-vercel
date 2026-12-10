import { describe, it, expect } from 'vitest';
import { sectionKeyForPath, sectionAllowed } from './showSections';

describe('sectionKeyForPath', () => {
  it('maps tool pages to their section', () => {
    expect(sectionKeyForPath('/horse-show-manager/results-management/abc')).toBe('results');
    expect(sectionKeyForPath('/horse-show-manager/scoring-portal/abc/sheet')).toBe('scoringPortal');
    expect(sectionKeyForPath('/horse-show-manager/employee-scheduling/assign/abc')).toBe('employeeScheduling');
    expect(sectionKeyForPath('/horse-show-manager/edit/abc')).toBe('editWizard');
    expect(sectionKeyForPath('/horse-show-manager/employee-management/contracts')).toBe('contracts');
  });
  it('leaves the show hub and unlisted pages unrestricted', () => {
    expect(sectionKeyForPath('/horse-show-manager/show/abc')).toBeNull();
    expect(sectionKeyForPath('/horse-show-manager/travel-management/abc')).toBeNull();
  });
});

describe('sectionAllowed', () => {
  it('allows own section and the ones that also open it', () => {
    expect(sectionAllowed('results', ['results'])).toBe(true);
    expect(sectionAllowed('results', ['housing'])).toBe(false);
    expect(sectionAllowed('scoringPortal', ['results'])).toBe(true);
    expect(sectionAllowed('publicBranding', ['housing'])).toBe(true);
    expect(sectionAllowed(null, [])).toBe(true);
  });
});
