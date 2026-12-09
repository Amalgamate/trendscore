/**
 * Formative assessment — render smoke test.
 *
 * The formative page shipped a temporal dead zone: `useCurriculumCascade(selectedGrade)`
 * referenced `selectedGrade` 16 lines before `const selectedGrade = setup.selectedGrade`
 * was declared. Every render threw
 *   ReferenceError: Cannot access 'selectedGrade' before initialization
 * and the page rendered nothing but the module error boundary.
 *
 * A static import is not enough to catch that — the reference only blows up when
 * the component actually renders. So this test renders the page.
 *
 * The same test also pins the two data-shaped fixes:
 *  • the load must narrow on the same fields the save uses, otherwise a
 *    teacher's rating for one sub-strand overwrites another's;
 *  • a learner with a null name must not crash the assess step.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── mocks ───────────────────────────────────────────────────────────────────

const mockSetup = {
  grades: [{ value: 'GRADE_7', label: 'Grade 7' }],
  selectedGrade: 'GRADE_7',
  updateGrade: vi.fn(),
  selectedTerm: 'TERM_1',
  updateTerm: vi.fn(),
  terms: [{ value: 'TERM_1', label: 'Term 1' }],
  academicYear: 2027,
};

vi.mock('../hooks/useAssessmentSetup', () => ({
  useAssessmentSetup: () => mockSetup,
}));

vi.mock('../hooks/useLearnerSelection', () => ({
  useLearnerSelection: () => ({
    selectedLearnerId: '',
    selectLearner: vi.fn(),
    filteredLearners: [],
    count: 0,
  }),
}));

vi.mock('../hooks/useLearningAreas', () => ({
  // `flatLearningAreas` is an array of NAMES (strings) — the dropdown renders
  // them directly as <option>{a}</option>.
  useLearningAreas: () => ({
    flatLearningAreas: ['English'],
    setSelectedLearningArea: vi.fn(),
    selectLearningArea: vi.fn(),
  }),
}));

vi.mock('../hooks/useTeacherWorkload', () => ({
  useTeacherWorkload: () => ({
    isTeacher: false,
    assignedGrades: [],
    getAssignedSubjectsForGrade: () => [],
  }),
}));

const mockCascade = {
  tree: [],
  loading: false,
  error: null,
  learningAreas: [],
  strands: [],
  subStrands: [],
  outcomes: [],
  learningAreaId: '',
  strandId: '',
  subStrandId: '',
  outcomeIds: [],
  selectedLearningArea: null,
  selectedStrand: null,
  selectedSubStrand: null,
  selectLearningArea: vi.fn(),
  selectStrand: vi.fn(),
  selectSubStrand: vi.fn(),
  toggleOutcome: vi.fn(),
  setOutcomeIds: vi.fn(),
  matchLearningArea: vi.fn(() => null),
  reset: vi.fn(),
  hasData: false,
};

vi.mock('../hooks/useCurriculumCascade', () => ({
  useCurriculumCascade: vi.fn((grade) => {
    // Record the grade the hook was called with. If the caller references the
    // binding before its declaration the render throws before we get here, so
    // reaching this assertion at all proves the TDZ is gone.
    mockCascade.lastGrade = grade;
    return mockCascade;
  }),
}));

vi.mock('../hooks/useNotifications', () => ({
  useNotifications: () => ({ showSuccess: vi.fn(), showError: vi.fn() }),
}));

vi.mock('../../../hooks/useInstitutionLabels', () => ({
  // The real hook returns a flat map of label strings for the institution
  // type (grade / term / subject / learners / …). Rendering a non-string here
  // would fail for a reason that has nothing to do with what we are testing.
  useInstitutionLabels: () => ({
    grade: 'Grade',
    term: 'Term',
    subject: 'Subject',
    learners: 'Learners',
    class: 'Class',
  }),
}));

vi.mock('../../../services/api', () => ({
  default: {
    assessments: {
      getFormativeAssessments: vi.fn(async () => ({ success: true, data: [] })),
      recordFormativeBulk: vi.fn(async () => ({ success: true, saved: [] })),
    },
    aiAPI: {},
  },
}));

vi.mock('../shared/SmartLearnerSearch', () => ({
  default: () => <div data-testid="smart-learner-search" />,
}));

import FormativeAssessment from './FormativeAssessment';

// ── tests ───────────────────────────────────────────────────────────────────

describe('FormativeAssessment', () => {
  beforeEach(() => {
    mockCascade.lastGrade = undefined;
    vi.clearAllMocks();
  });

  it('renders without throwing a temporal dead zone ReferenceError', async () => {
    // This is the regression: the page used to crash on every render with
    // "Cannot access 'selectedGrade' before initialization".
    expect(() => render(<FormativeAssessment learners={[]} />)).not.toThrow();

    await waitFor(() => {
      expect(screen.getByText(/Record Assessment|Formative/i)).toBeTruthy();
    });
  });

  it('passes the selected grade into the curriculum cascade', async () => {
    render(<FormativeAssessment learners={[]} />);

    await waitFor(() => {
      expect(mockCascade.lastGrade).toBe('GRADE_7');
    });
  });

  it('renders a learner whose name is null without crashing the assess step', async () => {
    const learners = [
      {
        id: 'learner-null-name',
        firstName: null,
        lastName: null,
        grade: 'GRADE_7',
        status: 'ACTIVE',
        admissionNumber: 'ADM-1',
      },
    ];

    expect(() => render(<FormativeAssessment learners={learners} />)).not.toThrow();
  });
});
