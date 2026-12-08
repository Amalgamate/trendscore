import { useState, useEffect, useMemo, useCallback } from 'react';
import api from '../../../services/api';

/**
 * useCurriculumCascade
 *
 * Loads the KICD national curriculum hierarchy for one grade and exposes the
 * dependent selectors the formative-assessment setup screen needs:
 *
 *   Grade → Learning Area → Strand → Sub-strand → Specific Learning Outcome
 *
 * All levels for a grade arrive in one request (a single grade is ~40 KB), so
 * changing a dropdown never triggers a round-trip.
 *
 * The cascade is deliberately independent of the school's `LearningArea`
 * records: those describe what the school teaches and how it is timetabled,
 * while this describes what KICD says the content is. A teacher's offered
 * learning areas are matched onto the catalogue by name.
 */

/** Loose name match: "CRE" ~ "Christian Religious Education", "Maths" ~ "Mathematics". */
const normalize = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')
    .trim();

/**
 * The catalogue carries the exact KICD wording, which differs between phases:
 * PP1/PP2 and lower primary say "Mathematical Activities", "Environmental
 * Activities", "Language Activities" and "Creative Activities"; upper primary
 * and junior secondary drop "Activities" or say "Creative Arts and Sports".
 * These aliases fold every variant onto one canonical key so a school that
 * names the subject "Maths" still resolves to the right KICD document.
 */
const ALIASES = {
  cre: 'christianreligiouseducation',
  ire: 'islamicreligiouseducation',
  hre: 'hindureligiouseducation',
  maths: 'mathematics',
  math: 'mathematics',
  mathematics: 'mathematics',
  mathematicalactivities: 'mathematics',
  eng: 'english',
  kisw: 'kiswahili',
  sci: 'scienceandtechnology',
  scienceandtechnology: 'scienceandtechnology',
  integratedscience: 'integratedscience',
  sst: 'socialstudies',
  socialstudies: 'socialstudies',
  pretech: 'pretechnicalstudies',
  pretechnicalstudies: 'pretechnicalstudies',
  cas: 'creativeartsandsports',
  creativeartsandsports: 'creativeartsandsports',
  creativearts: 'creativeartsandsports',
  creativeactivities: 'creativeartsandsports',
  environmentalactivities: 'environmentalactivities',
  environment: 'environmentalactivities',
  languageactivities: 'languageactivities',
  indigenouslanguage: 'indigenouslanguage',
  indigenouslanguages: 'indigenouslanguage',
  agriculture: 'agriculture',
  arabic: 'arabic',
  french: 'french',
  german: 'german',
  mandarin: 'mandarin',
};

const canonical = (v) => {
  const n = normalize(v);
  return ALIASES[n] || n;
};

export const useCurriculumCascade = (grade) => {
  const [tree, setTree] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [learningAreaId, setLearningAreaId] = useState('');
  const [strandId, setStrandId] = useState('');
  const [subStrandId, setSubStrandId] = useState('');
  const [outcomeIds, setOutcomeIds] = useState([]);

  // ── load the whole cascade for the selected grade ──────────────────────────
  useEffect(() => {
    let cancelled = false;

    if (!grade) {
      setTree([]);
      return undefined;
    }

    setLoading(true);
    setError(null);

    api.curriculum
      .getTree(grade)
      .then((res) => {
        if (cancelled) return;
        setTree(res?.success && Array.isArray(res.data) ? res.data : []);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.message || 'Failed to load the curriculum');
        setTree([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [grade]);

  // ── reset downstream selections when the grade changes ─────────────────────
  useEffect(() => {
    setLearningAreaId('');
    setStrandId('');
    setSubStrandId('');
    setOutcomeIds([]);
  }, [grade]);

  const learningAreas = useMemo(
    () => tree.map((a) => ({ id: a.id, name: a.name, slug: a.slug })),
    [tree]
  );

  const strands = useMemo(() => {
    const area = tree.find((a) => a.id === learningAreaId);
    return area?.strands || [];
  }, [tree, learningAreaId]);

  const subStrands = useMemo(() => {
    const strand = strands.find((s) => s.id === strandId);
    return strand?.subStrands || [];
  }, [strands, strandId]);

  const outcomes = useMemo(() => {
    const sub = subStrands.find((ss) => ss.id === subStrandId);
    return sub?.outcomes || [];
  }, [subStrands, subStrandId]);

  const selectedLearningArea = useMemo(
    () => tree.find((a) => a.id === learningAreaId) || null,
    [tree, learningAreaId]
  );
  const selectedStrand = useMemo(
    () => strands.find((s) => s.id === strandId) || null,
    [strands, strandId]
  );
  const selectedSubStrand = useMemo(
    () => subStrands.find((ss) => ss.id === subStrandId) || null,
    [subStrands, subStrandId]
  );

  /** Pick the catalogue learning area matching a school learning-area name. */
  const matchLearningArea = useCallback(
    (name) => {
      const want = canonical(name);
      if (!want) return null;
      return (
        learningAreas.find((a) => canonical(a.name) === want) ||
        learningAreas.find((a) => canonical(a.name).includes(want) || want.includes(canonical(a.name))) ||
        null
      );
    },
    [learningAreas]
  );

  const selectLearningArea = useCallback((id) => {
    setLearningAreaId(id);
    setStrandId('');
    setSubStrandId('');
    setOutcomeIds([]);
  }, []);

  const selectStrand = useCallback((id) => {
    setStrandId(id);
    setSubStrandId('');
    setOutcomeIds([]);
  }, []);

  const selectSubStrand = useCallback((id) => {
    setSubStrandId(id);
    setOutcomeIds([]);
  }, []);

  const toggleOutcome = useCallback((id) => {
    setOutcomeIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const reset = useCallback(() => {
    setLearningAreaId('');
    setStrandId('');
    setSubStrandId('');
    setOutcomeIds([]);
  }, []);

  return {
    tree,
    loading,
    error,
    learningAreas,
    strands,
    subStrands,
    outcomes,
    learningAreaId,
    strandId,
    subStrandId,
    outcomeIds,
    selectedLearningArea,
    selectedStrand,
    selectedSubStrand,
    selectLearningArea,
    selectStrand,
    selectSubStrand,
    toggleOutcome,
    setOutcomeIds,
    matchLearningArea,
    reset,
    hasData: tree.length > 0,
  };
};

export default useCurriculumCascade;
