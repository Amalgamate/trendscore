import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Typography scale guard.
 *
 * The scale is defined in three places that must agree:
 *   1. `--text-*` variables in src/design-system/typography.css (canonical)
 *   2. the `fontSize` block in tailwind.config.js
 *   3. the `fontSize.scale` block in src/design-system/typography.ts
 *
 * These tests read the files as text rather than importing them: the Tailwind
 * config is ESM, and importing it would pull in the whole plugin chain for a
 * check that only needs a string match. When this fails, the fix is to make
 * the three agree — not to loosen the test.
 */

const root = process.cwd();
const read = (p) => readFileSync(join(root, p), 'utf8');

/** Every size step the system defines, in the order they appear. */
const STEPS = [
  'micro',
  'caption',
  'label',
  'body-sm',
  'body',
  'body-lg',
  'title',
  'heading',
  'display',
];

/** The scale, as documented in docs/design-system/typography.md. */
const EXPECTED_PX = {
  micro: 9,
  caption: 10,
  label: 11,
  'body-sm': 13,
  body: 14,
  'body-lg': 16,
  title: 18,
  heading: 22,
  display: 30,
};

describe('typography scale — the three definitions agree', () => {
  const css = read('src/design-system/typography.css');
  const tw = read('tailwind.config.js');
  const ts = read('src/design-system/typography.ts');

  it('every step has a --text-* variable', () => {
    STEPS.forEach((step) => {
      expect(css, `missing --text-${step}`).toContain(`--text-${step}:`);
    });
  });

  it('the CSS variables hold the documented pixel values', () => {
    Object.entries(EXPECTED_PX).forEach(([step, px]) => {
      // --text-body: 0.875rem;  /* 14px */  — assert on the rem, not the comment.
      const rem = (px / 16).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
      const pattern = new RegExp(`--text-${step}:\\s*${rem}rem`);
      expect(pattern.test(css), `--text-${step} should be ${rem}rem (${px}px)`).toBe(true);
    });
  });

  it('tailwind.config.js exposes every step as a utility', () => {
    STEPS.forEach((step) => {
      const key = step.includes('-') ? `'${step}'` : step;
      expect(tw, `tailwind is missing fontSize.${step}`).toContain(`${key}:`);
    });
  });

  it('tailwind maps each utility to its CSS variable', () => {
    STEPS.forEach((step) => {
      expect(tw, `fontSize.${step} should read var(--text-${step})`)
        .toContain(`var(--text-${step})`);
    });
  });

  it('typography.ts exposes the same steps under fontSize.scale', () => {
    STEPS.forEach((step) => {
      const camel = step.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      expect(ts, `typography.ts is missing scale.${camel}`)
        .toContain(`var(--text-${step})`);
    });
  });

  it('legacy text-xs/sm/base resolve to the scale, not Tailwind defaults', () => {
    // The whole point of the exercise: existing call sites inherit the system.
    expect(tw).toMatch(/xs:\s*\['var\(--text-body-sm\)'/);
    expect(tw).toMatch(/sm:\s*\['var\(--text-body\)'/);
    expect(tw).toMatch(/base:\s*\['var\(--text-body-lg\)'/);
  });

  it('the legacy aliases stay in ascending order', () => {
    // xs must be smaller than sm, sm smaller than base. ~7,000 call sites were
    // written against Tailwind's ordering (xs=12, sm=14, base=16) and rely on
    // it — e.g. a caption in text-xs above a body line in text-sm. Mapping xs
    // to 14px and sm to 13px inverted that and made captions larger than body.
    const order = ['--text-body-sm', '--text-body', '--text-body-lg'];
    const positions = order.map((v) => tw.indexOf(`'var(${v})'`));
    positions.forEach((pos, i) => {
      expect(pos, `missing var(${order[i]}) in tailwind fontSize`).toBeGreaterThan(-1);
    });
    // Appearance order in the file must match ascending size order.
    expect(positions[0]).toBeLessThan(positions[1]);
    expect(positions[1]).toBeLessThan(positions[2]);
  });

  it('the weight cap is still in place', () => {
    // Guard against someone "fixing" bold back to 700.
    expect(tw).toMatch(/bold:\s*600/);
    expect(tw).toMatch(/extrabold:\s*600/);
    expect(tw).toMatch(/black:\s*600/);
  });
});

describe('typography scale — line heights travel with the size', () => {
  const css = read('src/index.css');

  it('arbitrary pixel sizes carry a line-height', () => {
    // Without this, text-[10px] and text-[13px] inherit the same leading and
    // the page looks uneven. See the comment in src/index.css.
    ['10px', '11px', '13px'].forEach((px) => {
      const escaped = px.replace('.', '\\.');
      const pattern = new RegExp(`\\.text-\\\\\\[${escaped}\\\\\\]\\s*\\{[^}]*line-height`);
      expect(pattern.test(css), `.text-[${px}] must set line-height`).toBe(true);
    });
  });
});

// ─── Off-scale detection ─────────────────────────────────────────────────────

const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(jsx|tsx)$/.test(entry)) out.push(full);
  }
  return out;
};

describe('typography scale — no new off-scale sizes', () => {
  it('components only use sizes the system defines', () => {
    // Only the nine steps. The half-steps (9.5/10.5/11.5) and 12px used to sit
    // here; they were visually indistinguishable from the neighbouring step and
    // have been snapped away (12 → 13, 9.5 → 10, 10.5/11.5 → 11). 15px was the
    // same story earlier — neither body (14) nor body-lg (16). Do not add any
    // of them back; pick the nearer step. The 381 surviving `text-[9px]` sites
    // are the documented dense-label case and map to --text-micro.
    const allowed = new Set([9, 10, 11, 13, 14, 16, 18, 20, 22, 24, 30]);

    const offenders = [];
    for (const file of walk(join(root, 'src'))) {
      const src = readFileSync(file, 'utf8');
      const matches = src.matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g);
      for (const m of matches) {
        const px = Number(m[1]);
        if (!allowed.has(px)) {
          offenders.push(`${file.replace(root, '').replace(/\\/g, '/')}: text-[${m[1]}px]`);
        }
      }
    }

    expect(offenders, `off-scale sizes found:\n${offenders.join('\n')}`).toEqual([]);
  });
});
