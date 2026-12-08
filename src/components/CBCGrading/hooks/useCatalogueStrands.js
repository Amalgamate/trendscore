import { useEffect, useMemo, useState } from 'react';
import api from '../../../services/api';

/**
 * useCatalogueStrands
 *
 * Loads the KICD national catalogue's strand names for one grade, keyed by
 * learning-area name, so the settings screen can show the real curriculum
 * instead of a hand-maintained list.
 *
 * Only the strand *names* are needed here (the settings screen just previews
 * "N Strands"), so the tree is reduced as soon as it arrives.
 *
 * Returns a `lookup(areaName)` function that tolerates the naming differences
 * between a school's subjects and KICD's wording ("Mathematics" vs
 * "Mathematical Activities", "Creative Arts & Sports" vs "Creative Arts and
 * Sports").
 */

const normalize = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/activities\b/g, '')
    .replace(/[^a-z0-9]+/g, '');

const ALIASES = {
  maths: 'mathematics',
  math: 'mathematics',
  eng: 'english',
  kisw: 'kiswahili',
  sci: 'scienceandtechnology',
  sst: 'socialstudies',
  pretech: 'pretechnicalstudies',
  cas: 'creativeartsandsports',
  cre: 'christianreligiouseducation',
  ire: 'islamicreligiouseducation',
  hre: 'hindureligiouseducation',
};

const canonical = (v) => {
  const n = normalize(v);
  return ALIASES[n] || n;
};

export const useCatalogueStrands = (grade) => {
  const [byGrade, setByGrade] = useState({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!grade || byGrade[grade]) return undefined;

    let cancelled = false;
    setLoading(true);

    api.curriculum
      .getTree(grade)
      .then((res) => {
        if (cancelled) return;
        const map = {};
        for (const area of res?.success && Array.isArray(res.data) ? res.data : []) {
          // Language designs repeat four strands under every theme; de-duplicate
          // so the count reflects distinct strands, not theme×strand pairs.
          const seen = new Set();
          const names = [];
          for (const s of area.strands || []) {
            const key = canonical(s.name);
            if (seen.has(key)) continue;
            seen.add(key);
            names.push(s.name);
          }
          map[canonical(area.name)] = names;
        }
        setByGrade((prev) => ({ ...prev, [grade]: map }));
      })
      .catch(() => {
        if (cancelled) return;
        setByGrade((prev) => ({ ...prev, [grade]: {} }));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // `byGrade[grade]` is intentionally not a dependency: we only want to fetch
    // once per grade, and reading it would re-trigger after the write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grade]);

  const lookup = useMemo(() => {
    const map = byGrade[grade];
    if (!map) return () => null;

    return (areaName) => {
      const want = canonical(areaName);
      if (!want) return null;
      if (map[want]) return map[want];

      const hit = Object.keys(map).find((k) => k === want || k.includes(want) || want.includes(k));
      return hit ? map[hit] : null;
    };
  }, [byGrade, grade]);

  return { lookup, loading, hasData: Boolean(byGrade[grade]) };
};

export default useCatalogueStrands;
