import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useNavigation, groupNavigationByCategory } from './useNavigation';

const ACTIVE_SLUGS = ['student-registry', 'attendance', 'gradebook', 'fee-management', 'accounting'];

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({ can: () => true, role: 'SUPER_ADMIN', isRole: (r) => r === 'SUPER_ADMIN' }),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { role: 'SUPER_ADMIN', institutionType: 'PRIMARY_CBC' }, institutionType: 'PRIMARY_CBC' }),
}));

vi.mock('../../../hooks/useInstitutionLabels', () => ({
  useInstitutionLabels: () => ({ students: 'Learners', teachers: 'Tutors' }),
}));

vi.mock('../../../contexts/ModuleAccessContext', () => ({
  useModuleAccess: () => ({
    activeSlugs: ACTIVE_SLUGS,
    isModuleEnabled: (slug) => ACTIVE_SLUGS.includes(slug),
  }),
}));

describe('transport sidebar visibility when the transport module is inactive', () => {
  it('keeps the Transport section in the sidebar, grouped under presence-movement', () => {
    const { result } = renderHook(() => useNavigation());
    const backOffice = result.current.backOfficeSections || [];
    const transport = backOffice.find((s) => s.id === 'transport');

    expect(transport).toBeDefined();
    expect(transport.items.length).toBeGreaterThan(0);

    const grouped = groupNavigationByCategory(result.current);
    const presenceMovement = grouped.find((g) => g.id === 'presence-movement');
    expect(presenceMovement).toBeDefined();
    expect(presenceMovement.items.some((s) => s.id === 'transport')).toBe(true);

    const leaves = transport.items
      .flatMap((item) => (item.type === 'group' ? item.items || [] : [item]))
      .map((item) => item.id);
    expect(leaves).toEqual(expect.arrayContaining(['transport-routes', 'transport-vehicles', 'transport-drivers']));
  });
});
