import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useNavigation } from './useNavigation';

vi.mock('../../../hooks/usePermissions', () => ({
  usePermissions: () => ({
    can: () => true,
    role: 'SUPER_ADMIN',
    isRole: (role) => role === 'SUPER_ADMIN',
  }),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { role: 'SUPER_ADMIN', institutionType: 'PRIMARY_CBC' },
    institutionType: 'PRIMARY_CBC',
  }),
}));

vi.mock('../../../hooks/useInstitutionLabels', () => ({
  useInstitutionLabels: () => ({ students: 'Scholars', teachers: 'Tutors' }),
}));

vi.mock('../../../contexts/ModuleAccessContext', () => ({
  useModuleAccess: () => ({
    activeSlugs: ['biometric', 'student-registry', 'staff-hr', 'planner', 'timetable', 'gradebook'],
    isModuleEnabled: () => true,
  }),
}));

describe('useNavigation biometric access', () => {
  it('shows biometric items inside the unified attendance section for a primary-school super admin', () => {
    const { result } = renderHook(() => useNavigation());
    // Biometric is now a group inside the unified attendance section, which lives in backOfficeSections
    const attendanceSection = result.current.backOfficeSections.find(
      (section) => section.id === 'attendance',
    );

    expect(attendanceSection).toBeDefined();

    const biometricGroup = attendanceSection.items.find(
      (item) => item.id === 'group-attendance-biometric',
    );
    expect(biometricGroup).toBeDefined();
    expect(biometricGroup.items.map((item) => item.id)).toEqual(expect.arrayContaining([
      'biometric-dashboard',
      'biometric-devices',
      'biometric-logs',
      'biometric-api',
    ]));
  });

  it('exposes the complete student management menu', () => {
    const { result } = renderHook(() => useNavigation());
    const studentsSection = result.current.schoolSections.find((section) => section.id === 'learners');
    const leafIds = studentsSection.items.flatMap((item) => item.type === 'group' ? item.items.map((child) => child.id) : [item.id]);

    expect(leafIds).toEqual(expect.arrayContaining([
      'learners-list',
      'parents-list',
      'learners-promotion',
      'learners-id-print',
      'learners-documents',
      'learners-reports',
    ]));
  });

  it('exposes the complete tutors management and horizontal sub-menu items', () => {
    const { result } = renderHook(() => useNavigation());
    const tutorsSection = result.current.schoolSections.find((section) => section.id === 'teachers');
    expect(tutorsSection).toBeDefined();
    expect(tutorsSection.label).toBe('Tutors');

    const itemIds = tutorsSection.items.map((item) => item.id);
    expect(itemIds).toEqual([
      'teachers-list',
      'tutors-directory',
      'tutors-duty-roster',
      'tutors-timetable',
      'tutors-analysis',
    ]);
  });

  it('hides the Holistic Development group from assessment navigation', () => {
    const { result } = renderHook(() => useNavigation());
    const assessmentSection = result.current.navSections.find(
      (section) => section.id === 'assessment',
    );

    expect(assessmentSection).toBeDefined();
    expect(assessmentSection.items.some((item) => item.id === 'group-holistic')).toBe(false);
  });
});
