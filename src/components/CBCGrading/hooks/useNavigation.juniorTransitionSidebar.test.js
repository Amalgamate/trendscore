import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  useNavigation,
  groupNavigationByCategory,
  getFlattenedNav,
  allNavSections,
} from './useNavigation';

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

describe('pathway-planner (Junior Transition Centre) sidebar visibility', () => {
  const allSidebarSectionIds = (groups) =>
    groups.flatMap((group) => group.items.map((section) => section.id));

  const allSidebarLabels = (groups) =>
    groups.flatMap((group) => group.items.map((section) => section.label));

  it('is hidden from the grouped navigation that feeds the sidebar', () => {
    const { result } = renderHook(() => useNavigation());
    const grouped = groupNavigationByCategory(result.current);

    expect(allSidebarSectionIds(grouped)).not.toContain('pathway-planner');
    expect(allSidebarLabels(grouped)).not.toContain('Junior Transition Centre');
  });

  it('stays defined in the nav data, its routes and search index', () => {
    const { result } = renderHook(() => useNavigation());

    // Section definition is intact and still flagged.
    const definition = allNavSections.find((section) => section.id === 'pathway-planner');
    expect(definition).toBeDefined();
    expect(definition.label).toBe('Junior Transition Centre');
    expect(definition.hideFromSidebar).toBe(true);

    // The hook still exposes the section outside the sidebar buckets.
    expect(result.current.navSections.some((s) => s.id === 'pathway-planner')).toBe(true);
    expect(result.current.schoolSections.some((s) => s.id === 'pathway-planner')).toBe(true);

    // Search index still includes the pathway pages.
    const flat = getFlattenedNav(result.current);
    expect(flat.map((item) => item.path)).toEqual(
      expect.arrayContaining(['pathways-admin', 'sec-pathway-counsellor', 'sec-pathways']),
    );
  });
});
