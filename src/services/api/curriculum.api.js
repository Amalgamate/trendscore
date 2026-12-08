import { fetchWithAuth } from './core';

/**
 * KICD national curriculum catalogue.
 *
 * Backs the formative-assessment cascade:
 *   Grade → Learning Area → Strand → Sub-strand → Specific Learning Outcome
 *
 * The data is national reference material transcribed from the official KICD
 * curriculum designs, so it is the same for every school.
 */
export const curriculumAPI = {
  /** Grades that have catalogue data, in curriculum order. */
  getGrades: async () => fetchWithAuth('/curriculum/grades'),

  /** Learning areas for one grade. */
  getLearningAreas: async (grade) =>
    fetchWithAuth(`/curriculum/learning-areas?grade=${encodeURIComponent(grade)}`),

  /** Strands (with sub-strand summaries) for one learning area. */
  getStrands: async (learningAreaId) =>
    fetchWithAuth(`/curriculum/learning-areas/${encodeURIComponent(learningAreaId)}/strands`),

  /** Specific learning outcomes for one sub-strand. */
  getOutcomes: async (subStrandId) =>
    fetchWithAuth(`/curriculum/sub-strands/${encodeURIComponent(subStrandId)}/outcomes`),

  /** Whole cascade for one grade in a single round-trip. */
  getTree: async (grade) =>
    fetchWithAuth(`/curriculum/tree?grade=${encodeURIComponent(grade)}`),
};

export default curriculumAPI;
