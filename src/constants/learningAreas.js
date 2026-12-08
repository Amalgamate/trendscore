/**
 * Official CBC Learning Area Mapping (Per Grade)
 *
 * Transcribed from the official KICD curriculum designs (the same documents the
 * national catalogue in `server/prisma/data/kicd-curriculum.json` is built from),
 * not from the older MoE summary tables — those collapsed the three Religious
 * Education options into one "Religious Education" entry and omitted the
 * language options entirely.
 *
 * Two conventions are deliberate:
 *
 *   1. Religious Education is listed as its three separate KICD learning areas
 *      (CRE / HRE / IRE). A school teaches one, but which one is a school-level
 *      decision, so all three are offered here and filtered downstream.
 *   2. Optional languages (Arabic, French, German, Mandarin, Indigenous
 *      Language) are listed because KICD publishes a design for each. They are
 *      optional for the learner, not absent from the curriculum.
 *
 * Grade 9 lists 14 areas rather than 15: KICD's own page links a Grade 9 Arabic
 * design, but the underlying Drive file has been taken down by Google, so there
 * is no document to transcribe. See `.build-tools/kicd/NOTES.md`.
 *
 * This is the Single Source of Truth for Grade-Based auto-generation.
 */

import useSubjectStore from '../store/useSubjectStore';

const PRE_PRIMARY = [
  'Language Activities',
  'Mathematical Activities',
  'Environmental Activities',
  'Creative Activities',
  'Christian Religious Education',
  'Hindu Religious Education',
  'Islamic Religious Education',
];

const LOWER_PRIMARY = [
  'English',
  'Kiswahili',
  'Mathematical Activities',
  'Environmental Activities',
  'Creative Activities',
  'Christian Religious Education',
  'Hindu Religious Education',
  'Islamic Religious Education',
  'Indigenous Languages',
];

const UPPER_PRIMARY = [
  'English',
  'Kiswahili',
  'Mathematics',
  'Science and Technology',
  'Agriculture',
  'Social Studies',
  'Creative Arts',
  'Christian Religious Education',
  'Hindu Religious Education',
  'Islamic Religious Education',
  'Arabic',
  'French',
  'German',
  'Indigenous Language',
  'Mandarin',
];

const JUNIOR_SECONDARY = [
  'English',
  'Kiswahili',
  'Mathematics',
  'Integrated Science',
  'Social Studies',
  'Agriculture',
  'Pre-Technical Studies',
  'Creative Arts and Sports',
  'Christian Religious Education',
  'Hindu Religious Education',
  'Islamic Religious Education',
  'Arabic',
  'French',
  'German',
  'Indigenous Language',
  'Mandarin',
];

export const OFFICIAL_CBC_MAPPING = {
  'PLAYGROUP': PRE_PRIMARY,
  'PP1': PRE_PRIMARY,
  'PP2': PRE_PRIMARY,
  'GRADE_1': LOWER_PRIMARY,
  'GRADE_2': LOWER_PRIMARY,
  'GRADE_3': LOWER_PRIMARY,
  'GRADE_4': UPPER_PRIMARY,
  'GRADE_5': UPPER_PRIMARY,
  'GRADE_6': UPPER_PRIMARY,
  'GRADE_7': JUNIOR_SECONDARY,
  'GRADE_8': JUNIOR_SECONDARY,
  // No Grade 9 Arabic design is available (upstream takedown).
  'GRADE_9': JUNIOR_SECONDARY.filter((area) => area !== 'Arabic'),
};

/**
 * Returns learning areas for a specific grade
 * Prioritizes dynamic database subjects, falls back to static mapping
 */
export const getLearningAreasByGrade = (grade) => {
  if (!grade) return [];

  // 1. Try to get dynamic subjects from Store
  const dynamicSubjects = useSubjectStore.getState().getSubjectsByGrade(grade);
  if (dynamicSubjects && dynamicSubjects.length > 0) {
    return dynamicSubjects.map(s => s.name);
  }
  
  // 2. Fallback to Static Mapping
  const normalizedGrade = String(grade)
    .trim()
    .replace(/\s+/g, '_')
    .toUpperCase();
    
  return OFFICIAL_CBC_MAPPING[normalizedGrade] || [];
};

/**
 * Returns grouped learning areas for UI display (grouped by Grade)
 */
export const getGroupedLearningAreas = (grade) => {
  const areas = getLearningAreasByGrade(grade);
  return {
    [grade]: areas
  };
};

/**
 * Fallback for legacy components
 */
export const getAllLearningAreas = () => {
  const dynamicSubjects = useSubjectStore.getState().subjects;
  if (dynamicSubjects && dynamicSubjects.length > 0) {
    return Array.from(new Set(dynamicSubjects.map(s => s.name)));
  }

  const all = new Set();
  Object.values(OFFICIAL_CBC_MAPPING).forEach(areas => {
    areas.forEach(area => all.add(area));
  });
  return Array.from(all);
};

/**
 * Validates if a learning area is official for a given grade
 */
export const isValidLearningAreaForGrade = (grade, learningArea) => {
  const areas = getLearningAreasByGrade(grade);
  return areas.includes(learningArea);
};

const learningAreasExport = {
  OFFICIAL_CBC_MAPPING,
  getLearningAreasByGrade,
  getAllLearningAreas,
  isValidLearningAreaForGrade,
  getGroupedLearningAreas
};

export default learningAreasExport;
