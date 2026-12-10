/**
 * useAssessmentSetup Hook
 * Consolidates common assessment context selection logic
 * Used by: FormativeAssessment, CoreCompetenciesAssessment, ValuesAssessment, etc.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
import { TERMS } from '../../../constants/terms';
import { useSchoolData } from '../../../contexts/SchoolDataContext';
import { getCurrentAcademicYear, getCurrentTerm } from '../utils/academicYear';
import useAcademicPeriod from './useAcademicPeriod';

/**
 * Custom hook for assessment setup state
 * Handles: grade, stream, term, academic year selection
 *
 * When a page does not pin `defaultTerm` / `defaultAcademicYear`, the setup
 * follows the school's active term (the same period the header shows). Pages
 * that pass an explicit default keep it — that is how a report screen opens on
 * a term the user picked from a deep link.
 *
 * @param {Object} options - Configuration options
 * @param {string} options.defaultGrade - Initial grade value
 * @param {string} options.defaultStream - Initial stream value
 * @param {string} [options.defaultTerm] - Pin a term; omit to follow the active term
 * @param {number} [options.defaultAcademicYear] - Pin a year; omit to follow the active term
 * @returns {Object} Assessment setup state and handlers
 */
export const useAssessmentSetup = (options = {}) => {
  const {
    defaultGrade = '',
    defaultStream = '',
    defaultTerm,
    defaultAcademicYear
  } = options;

  const pinsPeriod = Boolean(defaultTerm || defaultAcademicYear);
  const activePeriod = useAcademicPeriod({
    term: defaultTerm,
    year: defaultAcademicYear,
  });

  // Context state
  const [selectedGrade, setSelectedGrade] = useState(defaultGrade);
  const [selectedStream, setSelectedStream] = useState(defaultStream);
  const [selectedTerm, setSelectedTerm] = useState(
    () => defaultTerm || getCurrentTerm()
  );
  const [selectedAcademicYear, setSelectedAcademicYear] = useState(
    () => defaultAcademicYear || getCurrentAcademicYear()
  );
  const { grades: dynamicGrades, streams: dynamicStreams } = useSchoolData();

  // Adopt the active term once it resolves. An explicit pin, or a manual
  // selection made by the operator, is never overwritten.
  const userSelected = useRef(pinsPeriod);
  useEffect(() => {
    if (userSelected.current) return;
    setSelectedTerm(activePeriod.term);
    setSelectedAcademicYear(activePeriod.academicYear);
  }, [activePeriod.term, activePeriod.academicYear]);

  // Reset all selections
  const resetSetup = useCallback(() => {
    setSelectedGrade(defaultGrade);
    setSelectedStream(defaultStream);
    userSelected.current = pinsPeriod;
    setSelectedTerm(defaultTerm || activePeriod.term);
    setSelectedAcademicYear(defaultAcademicYear || activePeriod.academicYear);
  }, [defaultGrade, defaultStream, defaultTerm, defaultAcademicYear, pinsPeriod, activePeriod.term, activePeriod.academicYear]);

  // Update grade
  const updateGrade = useCallback((grade) => {
    setSelectedGrade(grade);
  }, []);

  // Update stream
  const updateStream = useCallback((stream) => {
    setSelectedStream(stream);
  }, []);

  // Update term
  const updateTerm = useCallback((term) => {
    userSelected.current = true;
    setSelectedTerm(term);
  }, []);

  // Update academic year
  const setAcademicYear = useCallback((year) => {
    userSelected.current = true;
    setSelectedAcademicYear(year);
  }, []);

  // Check if setup is complete
  const isSetupComplete = useCallback(() => {
    return selectedGrade && selectedStream && selectedTerm;
  }, [selectedGrade, selectedStream, selectedTerm]);

  // Get current setup as object
  const getSetup = useCallback(() => ({
    grade: selectedGrade,
    stream: selectedStream,
    term: selectedTerm,
    academicYear: selectedAcademicYear
  }), [selectedGrade, selectedStream, selectedTerm, selectedAcademicYear]);

  return {
    // State
    selectedGrade,
    selectedStream,
    selectedTerm,
    academicYear: selectedAcademicYear,
    grades: dynamicGrades.length > 0 ? dynamicGrades.map(g => ({ value: g, label: g.replace(/_/g, ' ') })) : [],
    streams: dynamicStreams.length > 0 ? dynamicStreams.map(s => ({ value: s.name, label: `Stream ${s.name}` })) : [],
    terms: TERMS,

    // Setters (Standard Names)
    setSelectedGrade: updateGrade,
    setSelectedStream: updateStream,
    setSelectedTerm: updateTerm,
    setSelectedAcademicYear: setAcademicYear,

    // Aliases for compatibility with older code
    updateGrade,
    updateStream,
    updateTerm,
    updateAcademicYear: setAcademicYear,

    // Utilities
    resetSetup,
    isSetupComplete,
    getSetup
  };
};

export default useAssessmentSetup;
