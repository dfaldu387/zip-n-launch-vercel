import { describe, it, expect } from 'vitest';
import { getShowAccess } from './showAccess';

const user = { id: 'u1', email: 'Me@Example.com' };

describe('getShowAccess', () => {
  it('owner', () => {
    expect(getShowAccess({ user_id: 'u1', admins: [] }, user)).toEqual({ role: 'owner', sections: [], canManage: true });
  });
  it('admin with no role is a full admin, matched by email ignoring case', () => {
    const r = getShowAccess({ user_id: 'x', admins: [{ email: 'me@example.com' }] }, user);
    expect(r.role).toBe('full_admin');
    expect(r.canManage).toBe(true);
  });
  it('section admin keeps sections and cannot manage', () => {
    const r = getShowAccess({ user_id: 'x', admins: [{ user_id: 'u1', role: 'section_admin', sections: ['results'] }] }, user);
    expect(r).toEqual({ role: 'section_admin', sections: ['results'], canManage: false });
  });
  it('stranger / no show', () => {
    expect(getShowAccess({ user_id: 'x', admins: [] }, user).role).toBe('none');
    expect(getShowAccess(null, user).role).toBe('none');
  });
});
