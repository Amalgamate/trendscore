import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useNavigation, groupNavigationByCategory, applyOwnerNavigationOrder } from './useNavigation';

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
  useModuleAccess: () => ({ activeSlugs: [], isModuleEnabled: () => true }),
}));

describe('owner navigation order', () => {
  it('shows Transport as its own sidebar section', () => {
    const { result } = renderHook(() => useNavigation());
    const ordered = applyOwnerNavigationOrder(groupNavigationByCategory(result.current));
    const transport = ordered.find((group) => group.id === 'transport');

    expect(transport?.items.map((section) => section.id)).toEqual(['transport']);
    expect(ordered.find((group) => group.id === 'presence-movement')?.items.map((section) => section.id))
      .not.toContain('transport');
    const section = transport.items[0];
    expect(section.icon).toBeDefined();
    expect(section.items.flatMap((group) => group.items.map((item) => item.path))).toEqual([
      'transport-drivers', 'transport-runs', 'driver-app-devices',
      'transport-vehicles', 'transport-routes', 'transport-tracking', 'transport-students',
      'hostel-fees', 'transport-reports',
    ]);
  });

  it('moves finance and presence above academics for the owner', () => {
    const { result } = renderHook(() => useNavigation());
    const grouped = groupNavigationByCategory(result.current);
    const ordered = applyOwnerNavigationOrder(grouped);

    const ids = ordered.map((group) => group.id);
    const financeAt = ids.indexOf('finance');
    const academicsAt = ids.indexOf('academics');
    const presenceAt = ids.indexOf('presence-movement');
    const insightsAt = ids.indexOf('insights');

    expect(financeAt).toBeGreaterThan(-1);
    expect(academicsAt).toBeGreaterThan(-1);

    // Money first, then presence, then academics, then reports.
    expect(financeAt).toBeLessThan(presenceAt);
    expect(presenceAt).toBeLessThan(academicsAt);
    expect(academicsAt).toBeLessThan(insightsAt);
  });

  it('keeps Overview at the very top', () => {
    const { result } = renderHook(() => useNavigation());
    const ordered = applyOwnerNavigationOrder(groupNavigationByCategory(result.current));

    expect(ordered[0].id).toBe('home');
    expect(ordered[0].items.map((s) => s.id)).toContain('dashboard');
  });

  it('places the Reports section under Insights with its three report groups', () => {
    const { result } = renderHook(() => useNavigation());
    const ordered = applyOwnerNavigationOrder(groupNavigationByCategory(result.current));

    const insights = ordered.find((group) => group.id === 'insights');
    expect(insights).toBeDefined();

    const reports = insights.items.find((section) => section.id === 'reports-center');
    expect(reports).toBeDefined();

    const groupIds = (reports.items || [])
      .filter((item) => item.type === 'group')
      .map((item) => item.id);
    expect(groupIds).toEqual([
      'group-reports-academic',
      'group-reports-operations',
      'group-reports-finance',
    ]);
  });

  it('does not reorder for other roles', () => {
    const { result } = renderHook(() => useNavigation());
    const grouped = groupNavigationByCategory(result.current);

    // The shared order puts academics before finance.
    const ids = grouped.map((group) => group.id);
    expect(ids.indexOf('academics')).toBeLessThan(ids.indexOf('finance'));
  });

  it('drops empty groups rather than rendering a blank band', () => {
    const { result } = renderHook(() => useNavigation());
    const ordered = applyOwnerNavigationOrder(groupNavigationByCategory(result.current));

    ordered.forEach((group) => {
      expect(group.items.length).toBeGreaterThan(0);
    });
  });
});
