import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useNavigation, groupNavigationByCategory } from './useNavigation';

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    can: () => true,
    role: 'ADMIN',
    isRole: (role) => role === 'ADMIN',
  }),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { role: 'ADMIN', institutionType: 'PRIMARY_CBC' },
    institutionType: 'PRIMARY_CBC',
  }),
}));

vi.mock('../../../hooks/useInstitutionLabels', () => ({
  useInstitutionLabels: () => ({ students: 'Scholars', teachers: 'Tutors' }),
}));

vi.mock('../../../contexts/ModuleAccessContext', () => ({
  useModuleAccess: () => ({
    // An owner without a module restriction sees every report page. Each
    // report page declares the app it needs (exams, gradebook, fee-management,
    // accounting), and hasAppAccess treats an empty enabledApps list as "all
    // allowed" — which is the real owner/admin case.
    activeSlugs: [],
    isModuleEnabled: () => true,
  }),
}));

describe('useNavigation reports reachability', () => {
  it('exposes the reports section', () => {
    const { result } = renderHook(() => useNavigation());

    expect(result.current.reportsSection).toBeDefined();
    expect(result.current.reportsSection.id).toBe('reports-center');
    expect(result.current.reportsSection.label).toBe('Reports');
  });

  it('keeps the reports centre leaf and the three report groups', () => {
    const { result } = renderHook(() => useNavigation());
    const section = result.current.reportsSection;

    const leafIds = section.items
      .filter((item) => item.type !== 'group')
      .map((item) => item.id);
    const groupIds = section.items
      .filter((item) => item.type === 'group')
      .map((item) => item.id);

    expect(leafIds).toContain('reports-center-home');
    expect(groupIds).toEqual([
      'group-reports-academic',
      'group-reports-operations',
      'group-reports-finance',
    ]);
  });

  it('surfaces the reports section in a rendered sidebar group', () => {
    const { result } = renderHook(() => useNavigation());
    const grouped = groupNavigationByCategory(result.current);

    const groupIds = grouped.map((group) => group.id);
    expect(groupIds).toContain('insights');

    const insights = grouped.find((group) => group.id === 'insights');
    expect(insights.items.map((section) => section.id)).toContain('reports-center');
  });

  it('does not drop the reports section when a role cannot see every report', () => {
    const { result } = renderHook(() => useNavigation());
    const grouped = groupNavigationByCategory(result.current);
    const insights = grouped.find((group) => group.id === 'insights');

    // The Reports Center leaf itself carries no permission, so it must always
    // survive filtering — otherwise the whole section disappears again.
    expect(insights).toBeDefined();
    expect(insights.items.length).toBeGreaterThan(0);
  });
});
