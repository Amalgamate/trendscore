import React from 'react';

export type KpiTone =
  // The platform palette. These are the colours the list modules
  // (LearnersList, TeachersList, DashboardSummary) already use, so a card here
  // and a card there are the same card. Prefer these.
  | 'navy' | 'teal' | 'forest' | 'crimson'
  // Legacy design-system tones, kept so existing screens do not change.
  | 'indigo' | 'sky' | 'violet' | 'emerald' | 'amber' | 'rose';
export type KpiOrbPosition = 'top-right' | 'bottom-right' | 'top-center' | 'bottom-left' | 'bottom-center' | 'top-left';
/**
 * The size of the figure in a KPI tile.
 *  - `display` (30px) — the headline number. Needs a tile ~280px wide or a
 *    short value (a count, a percentage).
 *  - `title`   (22px) — a currency figure. "KES 1,250,000" at 30px overflows
 *    a 200px tile and wraps mid-number.
 *  - `heading` (22px alias) / `body-lg` (16px) — dense tiles.
 */
export type KpiFigureSize = 'display' | 'title' | 'body-lg';

const FIGURE_CLASS: Record<KpiFigureSize, string> = {
  display: 'text-display',
  title: 'text-title',
  'body-lg': 'text-body-lg',
};

interface KpiCardProps {
  label: string;
  value: string | number;
  subvalue?: string;
  icon?: React.ReactNode;
  accessory?: React.ReactNode;
  trend?: { value: number; isPositive: boolean; label?: string };
  /** Legacy semantic variants. Prefer tone in new screens. */
  variant?: 'primary' | 'success' | 'warning' | 'error' | 'neutral';
  tone?: KpiTone;
  figureSize?: KpiFigureSize;
  /**
   * Where the subvalue sits relative to the figure.
   *  - `auto`   — a short qualifier ("5%", "This term") stays on the same
   *    line as the figure; a longer descriptor ("On the register") drops
   *    below it. Inline descriptors force a ragged baseline across a row of
   *    tiles and wrap unpredictably.
   *  - `inline` — always on the figure's line.
   *  - `block`  — always below the figure.
   */
  subvaluePlacement?: 'auto' | 'inline' | 'block';
  orbPosition?: KpiOrbPosition;
  onClick?: () => void;
  className?: string;
  layout?: 'horizontal' | 'vertical';
}

const PALETTES: Record<KpiTone, { background: string; border: string }> = {
  /* Platform palette — matches SOLID_COLORS in the list and dashboard modules. */
  navy: { background: '#172554', border: '#1e3a8a' },
  teal: { background: '#0F766E', border: '#0d9488' },
  forest: { background: '#1B5E20', border: '#2e7d32' },
  crimson: { background: '#9F1239', border: '#be123c' },
  /* Legacy tones. */
  indigo: { background: '#4f46e5', border: '#6366f1' },
  sky: { background: '#078bc4', border: '#0ea5e9' },
  violet: { background: '#7c36e7', border: '#8b5cf6' },
  emerald: { background: '#079b72', border: '#10b981' },
  amber: { background: '#f59e0b', border: '#fbbf24' },
  rose: { background: '#e91e50', border: '#f43f5e' },
};

const LEGACY_TONES: Record<NonNullable<KpiCardProps['variant']>, KpiTone> = {
  primary: 'navy', success: 'forest', warning: 'amber', error: 'crimson', neutral: 'teal',
};

const ORB_POSITIONS: Record<KpiOrbPosition, React.CSSProperties> = {
  'top-right': { right: '-2.5rem', top: '-3rem' },
  'bottom-right': { right: '-2.75rem', bottom: '-3.5rem' },
  'top-center': { left: '50%', top: '-3.25rem', transform: 'translateX(-50%)' },
  'bottom-left': { bottom: '-3.25rem', left: '-2.5rem' },
  'bottom-center': { bottom: '-4rem', left: '36%' },
  'top-left': { top: '-2.75rem', left: '-2.75rem' },
};

/** The shared source of truth for all dashboard metrics and KPI summaries. */
export const KpiCard: React.FC<KpiCardProps> = ({
  label, value, subvalue, icon, accessory, trend, variant = 'primary', tone, figureSize = 'display', subvaluePlacement = 'auto', orbPosition = 'top-right', onClick, className = '', layout = 'vertical',
}) => {
  const palette = PALETTES[tone || LEGACY_TONES[variant]];
  // A subvalue only shares the figure's line when it is a true unit — a
  // number, a percentage, or a very short token ("Dec 26"). A phrase is a
  // descriptor and goes on its own line. Deciding this per-tile (rather than
  // by length) is what keeps a row of cards on one baseline: "This month" and
  // "On the register" are the same kind of thing and must be laid out the
  // same way.
  const isUnit = typeof subvalue === 'string' && /^[\d.,%+\-–—\s/]+$/.test(subvalue);
  const inlineSub = subvaluePlacement === 'inline'
    || (subvaluePlacement !== 'block' && isUnit && (subvalue as string).length <= 12);
  const content = (
    <>
      <span aria-hidden="true" style={{ ...ORB_POSITIONS[orbPosition], backgroundColor: 'rgba(255,255,255,0.16)' }} className="pointer-events-none absolute h-36 w-36 rounded-full" />
      <div className={`relative flex gap-3 ${layout === 'horizontal' ? 'items-center' : 'items-start'} justify-between`}>
        <div className="min-w-0">
          <p className="m-0 text-label font-semibold uppercase tracking-[0.14em] text-white/80">{label}</p>
          <div className="mt-2 flex items-baseline gap-2">
            <strong className={`${FIGURE_CLASS[figureSize]} font-semibold leading-tight tracking-tight text-white break-words tabular-nums`}>{value}</strong>
            {subvalue && inlineSub && <span className="text-body-sm font-medium text-white/80">{subvalue}</span>}
          </div>
          {subvalue && !inlineSub && <p className="mt-1.5 text-body-sm font-medium text-white/80">{subvalue}</p>}
        </div>
        {(icon || accessory) && <div className="flex shrink-0 flex-col items-end gap-2">{icon && <span className="grid h-10 w-10 place-items-center rounded-[4px] border border-white/30 bg-white/20 text-white">{icon}</span>}{accessory}</div>}
      </div>
      {trend && <span className="relative mt-4 inline-flex text-caption font-semibold uppercase tracking-wider text-white/85">{trend.isPositive ? '↑' : '↓'} {Math.abs(trend.value)}%{trend.label ? ` · ${trend.label}` : ''}</span>}
    </>
  );

  const classes = `relative block min-h-[8.25rem] overflow-hidden rounded-[4px] border p-5 text-left transition duration-200 ${onClick ? 'cursor-pointer hover:-translate-y-0.5 hover:brightness-105 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2' : ''} ${className}`;
  const style: React.CSSProperties = { backgroundColor: palette.background, borderColor: palette.border, color: '#fff' };
  return onClick ? <button type="button" title={`Open ${label}`} onClick={onClick} className={classes} style={style}>{content}</button> : <div className={classes} style={style}>{content}</div>;
};

/**
 * The metric-scale numbers used by the list modules (LearnersList, TeachersList)
 * and the dashboards. They render a much larger figure than the shared KpiCard's
 * `text-display` step, so they are a separate component rather than a variant —
 * but they share the same palette, radius, padding and type scale.
 */
export interface MetricCardProps {
  label: string;
  value: string | number;
  sub?: string;
  icon?: React.ReactNode;
  tone?: KpiTone;
  /** Small inline stat pairs rendered under the value (e.g. Male / Female). */
  chips?: { label: string; value: string | number; onClick?: () => void }[];
  /** See KpiFigureSize. Currency tiles want 'title'; plain counts want 'display'. */
  figureSize?: KpiFigureSize;
  className?: string;
}

const METRIC_TONES: Record<KpiTone, string> = {
  navy: 'bg-[#172554]',
  teal: 'bg-[#0F766E]',
  forest: 'bg-[#1B5E20]',
  crimson: 'bg-[#9F1239]',
  indigo: 'bg-[#4f46e5]',
  sky: 'bg-[#078bc4]',
  violet: 'bg-[#7c36e7]',
  emerald: 'bg-[#079b72]',
  amber: 'bg-[#f59e0b]',
  rose: 'bg-[#e91e50]',
};

export const MetricCard: React.FC<MetricCardProps> = ({
  label, value, sub, icon, chips, tone = 'navy', figureSize = 'display', className = '',
}) => (
  <div className={`relative flex h-full flex-col overflow-hidden rounded-[4px] p-4 text-white select-none sm:p-5 ${METRIC_TONES[tone]} ${className}`}>
    {icon && <div className="pointer-events-none absolute -bottom-4 -right-4 text-white/10">{icon}</div>}
    <p className="text-caption font-semibold uppercase tracking-[0.15em] text-white/80">{label}</p>
    <div className="mt-2 flex items-end justify-between gap-2">
      <div className="min-w-0">
        {/* The figure is the one thing in the tile that can be long — a KES
            amount is far wider than a plain count. Callers should keep tiles
            wide enough that a currency figure fits on one line, and pass
            figureSize="title" when it will not. */}
        <p className={`${FIGURE_CLASS[figureSize]} font-semibold tracking-tight leading-tight text-white break-words tabular-nums`}>{value ?? '—'}</p>
        {sub && <p className="mt-1.5 text-body-sm font-medium text-white/80">{sub}</p>}
        {chips && chips.length > 0 && (
          <div className="mt-2 flex items-center gap-3">
            {chips.map((chip) => {
              const inner = (
                <>
                  <span className="text-body-lg font-semibold text-white leading-none">{chip.value ?? '—'}</span>
                  <span className="text-caption font-medium text-white/60 uppercase">{chip.label}</span>
                </>
              );
              return chip.onClick ? (
                <button
                  key={chip.label}
                  type="button"
                  onClick={chip.onClick}
                  className="flex items-center gap-1 rounded-[4px] px-1 py-0.5 hover:bg-white/15 transition-colors"
                >
                  {inner}
                </button>
              ) : (
                <div key={chip.label} className="flex items-center gap-1">{inner}</div>
              );
            })}
          </div>
        )}
      </div>
      {icon && (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[4px] bg-white/20 border border-white/30 sm:h-10 sm:w-10">
          {icon}
        </span>
      )}
    </div>
  </div>
);
