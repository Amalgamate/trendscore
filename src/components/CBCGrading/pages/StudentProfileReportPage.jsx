/**
 * StudentProfileReportPage
 * Student Management › Student Report (per-learner analytics dossier)
 *
 * One learner, one academic year, one payload. Backed by
 * `GET /api/reports/profile/:learnerId?academicYear=` which merges assessment,
 * attendance, fees, competencies, values, co-curricular and comments so the page
 * needs a single request.
 *
 * Design language follows the TrendSCORE report widgets:
 *   - `rounded-2xl border border-gray-100 shadow-sm` panels
 *   - `text-[11px] font-black uppercase tracking-[0.18em]` section eyebrows
 *   - Success-500 #22C55E · Warning-500 #F59E0B · Info-500 #3B82F6 · Danger-500 #EF4444
 *   - Recharts (the house charting library)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  BadgeCheck,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  FileText,
  GraduationCap,
  Heart,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { learnerAPI, reportAPI } from '../../../services/api';
import { useNotifications } from '../hooks/useNotifications';
import { getAcademicYearOptions } from '../utils/academicYear';
import ErrorBoundary from '../shared/ErrorBoundary';
import SmartLearnerSearch from '../shared/SmartLearnerSearch';

// ─── Design-system colour tokens ─────────────────────────────────────────────
const C = {
  success: '#22C55E', // Success-500
  warning: '#F59E0B', // Warning-500
  info: '#3B82F6',    // Info-500
  danger: '#EF4444',  // Danger-500
  violet: '#8B5CF6',
  teal: '#14B8A6',
  slate: '#94A3B8',
};

const RUBRIC = {
  EE: { label: 'Exceeding', short: 'EE', color: C.success },
  ME: { label: 'Meeting', short: 'ME', color: C.info },
  AE: { label: 'Approaching', short: 'AE', color: C.warning },
  BE: { label: 'Below', short: 'BE', color: C.danger },
};

const ATTENDANCE_TONE = {
  PRESENT: { label: 'Present', color: C.success },
  LATE: { label: 'Late', color: C.warning },
  EXCUSED: { label: 'Excused', color: C.info },
  SICK: { label: 'Sick', color: C.violet },
  ABSENT: { label: 'Absent', color: C.danger },
};

const TERM_LABEL = { TERM_1: 'Term 1', TERM_2: 'Term 2', TERM_3: 'Term 3' };
const TERM_SHORT = { TERM_1: 'T1', TERM_2: 'T2', TERM_3: 'T3' };

// ─── Helpers ─────────────────────────────────────────────────────────────────
const unwrap = (response) => response?.data ?? response ?? {};

const fmtKes = (value = 0) => {
  const v = Number(value) || 0;
  if (Math.abs(v) >= 1_000_000) return `KES ${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `KES ${(v / 1_000).toFixed(0)}K`;
  return `KES ${v.toLocaleString()}`;
};

const fmtPct = (value) => (value === null || value === undefined ? '—' : `${Math.round(value)}%`);

const pctOf = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0);

const displayLabel = (value) =>
  String(value || 'Unassigned')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());

const gradeTone = (rating) => RUBRIC[rating]?.color || C.slate;

const shortName = (learner) =>
  [learner?.firstName, learner?.lastName].filter(Boolean).join(' ') || 'Learner';

// ─── Shared shells ──────────────────────────────────────────────────────────
const Panel = ({ title, eyebrow, action, children, className = '', bodyClassName = 'p-5' }) => (
  <section
    className={`rounded-2xl border border-gray-100 bg-white shadow-sm transition-shadow duration-200 hover:shadow-md ${className}`}
  >
    {(title || eyebrow || action) && (
      <header className="flex items-start justify-between gap-3 border-b border-gray-50 px-5 py-4">
        <div className="min-w-0">
          {title && (
            <h3 className="text-[11px] font-black uppercase tracking-[0.18em] text-gray-900">{title}</h3>
          )}
          {eyebrow && (
            <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-400">{eyebrow}</p>
          )}
        </div>
        {action}
      </header>
    )}
    <div className={bodyClassName}>{children}</div>
  </section>
);

const EmptyNote = ({ children }) => (
  <div className="flex min-h-[140px] flex-col items-center justify-center gap-2 text-center">
    <p className="text-[10px] font-black uppercase tracking-[0.16em] text-gray-300">No data</p>
    <p className="max-w-[26ch] text-xs font-medium text-gray-400">{children}</p>
  </div>
);

const KpiCard = ({ label, value, hint, icon: Icon, tone, onClick, active }) => (
  <button
    type="button"
    onClick={onClick}
    className={`group relative overflow-hidden rounded-2xl border bg-white p-4 text-left shadow-sm transition ${
      active ? 'border-gray-900 ring-1 ring-gray-900' : 'border-gray-100 hover:-translate-y-0.5 hover:shadow-md'
    }`}
  >
    <div className="flex items-start justify-between gap-3">
      <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${tone}`}>
        <Icon size={17} />
      </span>
      {hint && (
        <span className="text-[9px] font-black uppercase tracking-[0.14em] text-gray-400">{hint}</span>
      )}
    </div>
    <p className="mt-3 text-2xl font-black leading-none text-gray-900">{value}</p>
    <p className="mt-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">{label}</p>
  </button>
);

const Skeleton = () => (
  <div className="space-y-5">
    <div className="h-32 animate-pulse rounded-2xl border border-gray-100 bg-white" />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-28 animate-pulse rounded-2xl border border-gray-100 bg-white" />
      ))}
    </div>
    <div className="grid gap-4 lg:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-72 animate-pulse rounded-2xl border border-gray-100 bg-white" />
      ))}
    </div>
  </div>
);

// ─── Tooltips ───────────────────────────────────────────────────────────────
const ChartTooltip = ({ active, payload, label, suffix = '' }) => {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-gray-100 bg-white px-3 py-2 shadow-md">
      {label !== undefined && (
        <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">{label}</p>
      )}
      {payload.map((entry) => (
        <p key={entry.name} className="text-xs font-black text-gray-900">
          <span className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle" style={{ background: entry.color || entry.fill }} />
          {entry.name}: {typeof entry.value === 'number' ? Math.round(entry.value * 10) / 10 : entry.value}
          {suffix}
        </p>
      ))}
    </div>
  );
};

// ─── Identity header ────────────────────────────────────────────────────────
const ProfileHeader = ({ learner, yearAverage, cbcGrade, summary = {}, onOpenReportCard, onExport }) => {
  const initials = `${learner?.firstName?.[0] || ''}${learner?.lastName?.[0] || ''}`.toUpperCase();
  const ringTone = cbcGrade ? gradeTone(cbcGrade) : C.slate;

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
      <div className="flex flex-col gap-5 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div className="relative shrink-0">
            {learner?.photoUrl ? (
              <img
                src={learner.photoUrl}
                alt={shortName(learner)}
                className="h-16 w-16 rounded-2xl object-cover ring-2 ring-white"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-slate-900 to-slate-700 text-lg font-black text-white">
                {initials || <User size={22} />}
              </div>
            )}
            {cbcGrade && (
              <span
                className="absolute -bottom-1.5 -right-1.5 flex h-7 min-w-[28px] items-center justify-center rounded-lg px-1 text-[11px] font-black text-white shadow"
                style={{ background: ringTone }}
                title={RUBRIC[cbcGrade]?.label}
              >
                {cbcGrade}
              </span>
            )}
          </div>

          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-gray-400">
              Student Report · {learner?.admissionNumber || 'No admission no.'}
            </p>
            <h1 className="mt-1 truncate text-2xl font-black tracking-tight text-gray-900">
              {shortName(learner)}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Chip icon={GraduationCap} label={displayLabel(learner?.grade)} />
              {learner?.stream && <Chip icon={Users} label={learner.stream} />}
              {learner?.class?.name && <Chip icon={Users} label={learner.class.name} />}
              {learner?.pathway?.name && <Chip icon={Target} label={learner.pathway.name} />}
              {learner?.status && <Chip icon={BadgeCheck} label={displayLabel(learner.status)} />}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-2 rounded-xl border border-gray-100 bg-gray-50 px-4 py-2">
            <p className="text-[9px] font-black uppercase tracking-[0.16em] text-gray-400">Year average</p>
            <p className="text-xl font-black leading-tight text-gray-900">
              {fmtPct(yearAverage)}
              {cbcGrade && (
                <span className="ml-1.5 text-[11px] font-black" style={{ color: ringTone }}>
                  {cbcGrade}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenReportCard}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 py-2.5 text-xs font-black uppercase tracking-[0.1em] text-white transition hover:bg-gray-800"
          >
            <FileText size={14} />
            Report Card
          </button>
          <button
            type="button"
            onClick={onExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3.5 py-2.5 text-xs font-black uppercase tracking-[0.1em] text-gray-700 transition hover:border-gray-300 hover:bg-gray-50"
          >
            <Download size={14} />
            CSV
          </button>
        </div>
      </div>

      {/* Micro-strip: the four numbers a teacher checks first */}
      <div className="grid grid-cols-2 divide-x divide-gray-50 border-t border-gray-50 sm:grid-cols-4">
        <MiniStat label="Attendance" value={fmtPct(summary?.attendancePercentage)} hint={`${summary?.attendanceDays ?? 0} days marked`} />
        <MiniStat label="Tests sat" value={summary?.testCount ?? 0} hint={`${summary?.subjectCount ?? 0} learning areas`} />
        <MiniStat label="Formative" value={summary?.formativeCount ?? 0} hint={`${fmtPct(summary?.masteredShare)} ME+`} />
        <MiniStat
          label={Number(summary?.feeBalance) > 0 ? 'Fee due' : 'Fee balance'}
          value={fmtKes(summary?.feeBalance ?? 0)}
          hint={`${summary?.feeCollectionRate ?? 0}% collected`}
          tone={Number(summary?.feeBalance) > 0 ? C.warning : C.success}
        />
      </div>
    </section>
  );
};

const Chip = ({ icon: Icon, label }) => (
  <span className="inline-flex items-center gap-1 rounded-md border border-gray-100 bg-gray-50 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.1em] text-gray-500">
    {Icon && <Icon size={11} />}
    {label}
  </span>
);

const MiniStat = ({ label, value, hint, tone }) => (
  <div className="px-4 py-3">
    <p className="text-[9px] font-black uppercase tracking-[0.16em] text-gray-400">{label}</p>
    <p className="mt-1 text-base font-black leading-none" style={tone ? { color: tone } : undefined}>
      {value}
    </p>
    <p className="mt-1 text-[10px] font-semibold text-gray-400">{hint}</p>
  </div>
);

// ─── Attendance donut ───────────────────────────────────────────────────────
const AttendanceDonut = ({ attendance }) => {
  const [activeIndex, setActiveIndex] = useState(null);
  const counts = attendance?.counts || {};
  const total = Object.values(counts).reduce((s, v) => s + Number(v || 0), 0);

  const data = Object.entries(ATTENDANCE_TONE)
    .map(([status, meta]) => ({ name: meta.label, value: Number(counts[status] || 0), color: meta.color }))
    .filter((row) => row.value > 0);

  if (!total) return <EmptyNote>Attendance has not been marked for this learner this year.</EmptyNote>;

  const presentShare = pctOf((counts.PRESENT || 0) + (counts.LATE || 0), total);

  return (
    <div className="flex flex-col gap-5">
      <div className="relative flex items-center justify-center">
        <ResponsiveContainer width="100%" height={200}>
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={68}
              outerRadius={90}
              paddingAngle={3}
              dataKey="value"
              stroke="none"
              onMouseEnter={(_, idx) => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
            >
              {data.map((entry, idx) => (
                <Cell
                  key={entry.name}
                  fill={entry.color}
                  opacity={activeIndex === null || activeIndex === idx ? 1 : 0.45}
                  stroke={activeIndex === idx ? '#fff' : 'none'}
                  strokeWidth={activeIndex === idx ? 2 : 0}
                />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip suffix=" days" />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-black leading-none text-gray-900">{presentShare}%</span>
          <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Attending</span>
        </div>
      </div>

      <div className="flex flex-col">
        {data.map((row) => (
          <div
            key={row.name}
            className="flex items-center justify-between gap-3 border-b border-gray-50 py-1.5 last:border-0"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: row.color }} />
              <span className="truncate text-xs font-semibold text-gray-600">{row.name}</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs font-black text-gray-900">{row.value}d</span>
              <span className="w-9 text-right text-[10px] font-bold text-gray-400">
                {pctOf(row.value, total)}%
              </span>
            </div>
          </div>
        ))}
      </div>

      {attendance?.longestAbsenceStreak > 1 && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-100 bg-amber-50 px-3 py-2">
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />
          <p className="text-[11px] font-semibold leading-relaxed text-amber-800">
            Longest unbroken absence run: <strong>{attendance.longestAbsenceStreak} days</strong>. Worth a
            welfare check-in.
          </p>
        </div>
      )}
    </div>
  );
};

// ─── Formative rubric donut ─────────────────────────────────────────────────
const RubricDonut = ({ formative }) => {
  const [activeIndex, setActiveIndex] = useState(null);
  const distribution = formative?.distribution || {};
  const total = Object.values(distribution).reduce((s, v) => s + Number(v || 0), 0);

  const data = Object.entries(RUBRIC)
    .map(([key, meta]) => ({ key, name: meta.label, value: Number(distribution[key] || 0), color: meta.color }))
    .filter((row) => row.value > 0);

  if (!total) return <EmptyNote>No formative assessments recorded for this year yet.</EmptyNote>;

  const mastered = pctOf((distribution.EE || 0) + (distribution.ME || 0), total);

  return (
    <div className="flex flex-col gap-5">
      <div className="relative flex items-center justify-center">
        <ResponsiveContainer width="100%" height={200}>
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={68}
              outerRadius={90}
              paddingAngle={3}
              dataKey="value"
              stroke="none"
              onMouseEnter={(_, idx) => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
            >
              {data.map((entry, idx) => (
                <Cell
                  key={entry.name}
                  fill={entry.color}
                  opacity={activeIndex === null || activeIndex === idx ? 1 : 0.45}
                  stroke={activeIndex === idx ? '#fff' : 'none'}
                  strokeWidth={activeIndex === idx ? 2 : 0}
                />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-xl font-black leading-none text-gray-900">{mastered}%</span>
          <span className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
            Meeting+
          </span>
        </div>
      </div>

      <div className="flex flex-col">
        {Object.entries(RUBRIC).map(([key, meta]) => (
          <div
            key={key}
            className="flex items-center justify-between gap-3 border-b border-gray-50 py-1.5 last:border-0"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: meta.color }} />
              <span className="truncate text-xs font-semibold text-gray-600">
                {meta.short} · {meta.label}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-xs font-black text-gray-900">{distribution[key] || 0}</span>
              <span className="w-9 text-right text-[10px] font-bold text-gray-400">
                {pctOf(distribution[key] || 0, total)}%
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ─── Subject bar chart ──────────────────────────────────────────────────────
const SubjectBarChart = ({ subjects, onSelectSubject }) => {
  if (!subjects?.length) {
    return <EmptyNote>No summative results recorded — the subject ranking fills in as tests are marked.</EmptyNote>;
  }

  const data = subjects.map((row) => ({
    name: row.learningArea,
    short: row.learningArea.length > 16 ? `${row.learningArea.slice(0, 15)}…` : row.learningArea,
    average: row.averagePercentage,
    cbcGrade: row.cbcGrade,
    fill: row.cbcGrade ? gradeTone(row.cbcGrade) : C.slate,
  }));

  return (
    <ResponsiveContainer width="100%" height={Math.max(260, data.length * 34)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 34, bottom: 4, left: 8 }}>
        <CartesianGrid horizontal={false} stroke="#F3F4F6" />
        <XAxis
          type="number"
          domain={[0, 100]}
          tick={{ fontSize: 10, fill: '#9CA3AF', fontWeight: 700 }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          type="category"
          dataKey="short"
          width={118}
          tick={{ fontSize: 10, fill: '#6B7280', fontWeight: 700 }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip content={<ChartTooltip suffix="%" />} cursor={{ fill: '#F9FAFB' }} />
        <Bar
          dataKey="average"
          name="Average"
          radius={[0, 6, 6, 0]}
          barSize={16}
          onClick={(entry) => onSelectSubject?.(entry.name)}
          style={{ cursor: 'pointer' }}
        >
          {data.map((row) => (
            <Cell key={row.name} fill={row.fill} />
          ))}
          <LabelList
            dataKey="average"
            position="right"
            formatter={(value) => `${value}%`}
            style={{ fontSize: 10, fontWeight: 900, fill: '#374151' }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
};

// ─── Term trajectory line chart ─────────────────────────────────────────────
const TermTrajectory = ({ terms, activeTerm, onSelectTerm }) => {
  const points = (terms || []).filter((t) => t.average !== null);
  if (points.length < 2) {
    return (
      <EmptyNote>
        Two or more terms of results are needed to plot a trajectory. {points.length === 1 ? 'One term recorded so far.' : ''}
      </EmptyNote>
    );
  }

  const data = points.map((t) => ({
    term: TERM_SHORT[t.term] || t.term,
    rawTerm: t.term,
    average: t.average,
    attendance: t.attendance?.attendancePercentage ?? null,
  }));

  return (
    <ResponsiveContainer width="100%" height={240}>
      <LineChart data={data} margin={{ top: 10, right: 16, bottom: 0, left: -18 }}>
        <CartesianGrid stroke="#F3F4F6" vertical={false} />
        <XAxis dataKey="term" tick={{ fontSize: 11, fill: '#6B7280', fontWeight: 800 }} axisLine={false} tickLine={false} />
        <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#9CA3AF', fontWeight: 700 }} axisLine={false} tickLine={false} />
        <Tooltip content={<ChartTooltip suffix="%" />} />
        <Legend
          verticalAlign="top"
          height={28}
          iconType="circle"
          iconSize={7}
          wrapperStyle={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em' }}
        />
        <Line
          type="monotone"
          dataKey="average"
          name="Term average"
          stroke={C.info}
          strokeWidth={3}
          dot={{ r: 5, fill: C.info, strokeWidth: 2, stroke: '#fff' }}
          activeDot={{ r: 7, cursor: 'pointer', onClick: (e) => onSelectTerm?.(e?.payload?.rawTerm) }}
        />
        <Line
          type="monotone"
          dataKey="attendance"
          name="Attendance"
          stroke={C.success}
          strokeWidth={2}
          strokeDasharray="5 4"
          dot={{ r: 4, fill: C.success, strokeWidth: 2, stroke: '#fff' }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
};

// ─── Competency radar ───────────────────────────────────────────────────────
const CompetencyRadar = ({ competencies }) => {
  const rows = (competencies || []).filter((row) => row.rating);
  if (!rows.length) {
    return <EmptyNote>Core competencies have not been assessed for this learner yet.</EmptyNote>;
  }

  const score = (rating) => {
    const code = String(rating || '');
    if (code.startsWith('EE')) return 4;
    if (code.startsWith('ME')) return 3;
    if (code.startsWith('AE')) return 2;
    if (code.startsWith('BE')) return 1;
    return 0;
  };

  const data = rows.map((row) => ({ subject: row.label, value: score(row.rating), rating: row.rating }));

  return (
    <div className="space-y-3">
      <ResponsiveContainer width="100%" height={230}>
        <RadarChart data={data} outerRadius="72%">
          <PolarGrid stroke="#E5E7EB" />
          <PolarAngleAxis dataKey="subject" tick={{ fontSize: 9, fill: '#6B7280', fontWeight: 800 }} />
          <Radar dataKey="value" stroke={C.violet} fill={C.violet} fillOpacity={0.22} strokeWidth={2} />
          <Tooltip content={<ChartTooltip />} />
        </RadarChart>
      </ResponsiveContainer>
      <div className="grid grid-cols-2 gap-1.5">
        {rows.map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1.5">
            <span className="truncate text-[10px] font-bold text-gray-600">{row.label}</span>
            <span
              className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black text-white"
              style={{ background: gradeTone(String(row.rating || '').slice(0, 2)) }}
            >
              {row.rating}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

// ─── Fee donut ──────────────────────────────────────────────────────────────
const FeeDonut = ({ fees }) => {
  const [activeIndex, setActiveIndex] = useState(null);
  const billed = Number(fees?.billed || 0);
  const paid = Number(fees?.paid || 0);
  const balance = Math.max(0, Number(fees?.balance || 0));

  if (!fees?.invoiceCount) {
    return <EmptyNote>No fee invoices raised for this learner this year.</EmptyNote>;
  }

  const data = [
    { name: 'Collected', value: paid, color: C.success },
    { name: 'Outstanding', value: balance, color: C.warning },
  ].filter((row) => row.value > 0);

  return (
    <div className="flex flex-col gap-5">
      <div className="relative flex items-center justify-center">
        <ResponsiveContainer width="100%" height={190}>
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={62}
              outerRadius={84}
              paddingAngle={3}
              dataKey="value"
              stroke="none"
              onMouseEnter={(_, idx) => setActiveIndex(idx)}
              onMouseLeave={() => setActiveIndex(null)}
            >
              {data.map((entry, idx) => (
                <Cell
                  key={entry.name}
                  fill={entry.color}
                  opacity={activeIndex === null || activeIndex === idx ? 1 : 0.45}
                  stroke={activeIndex === idx ? '#fff' : 'none'}
                  strokeWidth={activeIndex === idx ? 2 : 0}
                />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-base font-black leading-none text-gray-900">{fees.collectionRate}%</span>
          <span className="mt-1 text-[9px] font-semibold uppercase tracking-wider text-gray-400">Collected</span>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-gray-500">Billed</span>
          <span className="font-black text-gray-900">{fmtKes(billed)}</span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-gray-500">Paid</span>
          <span className="font-black" style={{ color: C.success }}>{fmtKes(paid)}</span>
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-gray-500">Balance</span>
          <span className="font-black" style={{ color: balance > 0 ? C.warning : C.success }}>
            {fmtKes(balance)}
          </span>
        </div>
      </div>

      <div className="space-y-1.5">
        {(fees.invoices || []).map((invoice) => (
          <div
            key={invoice.id}
            className="flex items-center justify-between gap-2 rounded-md border border-gray-100 px-2 py-1.5"
          >
            <div className="min-w-0">
              <p className="truncate text-[10px] font-black uppercase tracking-[0.1em] text-gray-500">
                {TERM_SHORT[invoice.term] || invoice.term} · {invoice.invoiceNumber}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="text-[10px] font-bold text-gray-500">{fmtKes(invoice.balance)}</span>
              <span
                className="rounded px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-white"
                style={{
                  background:
                    invoice.status === 'PAID'
                      ? C.success
                      : invoice.status === 'PARTIAL'
                      ? C.warning
                      : invoice.status === 'WAIVED'
                      ? C.info
                      : C.slate,
                }}
              >
                {invoice.status}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ─── Subject drill-down ─────────────────────────────────────────────────────
const SubjectDetail = ({ subject, onClose }) => {
  if (!subject) return null;

  const termRows = Object.entries(subject.termAverages || {}).map(([term, value]) => ({
    name: TERM_SHORT[term] || term,
    value,
    fill: gradeTone(subject.cbcGrade),
  }));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-gray-900/40 p-0 backdrop-blur-[2px] sm:items-center sm:p-6">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-gray-100 bg-white shadow-xl sm:rounded-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-gray-50 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-gray-400">Learning area</p>
            <h3 className="mt-0.5 truncate text-lg font-black text-gray-900">{subject.learningArea}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-md p-1.5 text-gray-400 transition hover:bg-gray-50 hover:text-gray-700"
            aria-label="Close"
          >
            <ChevronRight size={16} className="rotate-90" />
          </button>
        </header>

        <div className="grid grid-cols-2 divide-x divide-gray-50 border-b border-gray-50">
          <MiniStat label="Average" value={fmtPct(subject.averagePercentage)} tone={gradeTone(subject.cbcGrade)} />
          <MiniStat label="Tests sat" value={subject.testCount} hint={`${subject.cbcGrade || '—'} band`} />
          <MiniStat label="Best" value={fmtPct(subject.bestPercentage)} tone={C.success} />
          <MiniStat label="Weakest" value={fmtPct(subject.worstPercentage)} tone={C.danger} />
        </div>

        <div className="px-5 py-5">
          <p className="mb-3 text-[10px] font-black uppercase tracking-[0.16em] text-gray-400">Term breakdown</p>
          {termRows.length ? (
            <ResponsiveContainer width="100%" height={160}>
              <BarChart data={termRows} margin={{ top: 8, right: 8, bottom: 0, left: -22 }}>
                <CartesianGrid stroke="#F3F4F6" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#6B7280', fontWeight: 800 }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: '#9CA3AF' }} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip suffix="%" />} cursor={{ fill: '#F9FAFB' }} />
                <Bar dataKey="value" name="Average" radius={[6, 6, 0, 0]} barSize={38}>
                  {termRows.map((row) => (
                    <Cell key={row.name} fill={row.fill} />
                  ))}
                  <LabelList
                    dataKey="value"
                    position="top"
                    formatter={(value) => `${value}%`}
                    style={{ fontSize: 10, fontWeight: 900, fill: '#374151' }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyNote>No per-term results for this learning area.</EmptyNote>
          )}

          <div className="mt-4 flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2">
            <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-gray-500">
              Consistency spread
            </span>
            <span className="text-xs font-black text-gray-900">{subject.spread} pts</span>
          </div>
          <p className="mt-2 text-[11px] font-medium leading-relaxed text-gray-500">
            {subject.spread >= 25
              ? 'Highly variable — performance swings between tests. Targeted revision is likely to lift the floor.'
              : subject.spread >= 12
              ? 'Moderately variable — steady, with some test-to-test noise.'
              : 'Very consistent — this learner performs reliably in this learning area.'}
          </p>
        </div>
      </div>
    </div>
  );
};

// ─── Term strip ─────────────────────────────────────────────────────────────
const TermStrip = ({ terms, activeTerm, onSelectTerm }) => {
  const best = useMemo(() => {
    const scored = (terms || []).filter((t) => t.average !== null);
    if (!scored.length) return null;
    return scored.reduce((a, b) => (b.average > a.average ? b : a)).term;
  }, [terms]);

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {(terms || []).map((term) => {
        const isActive = term.term === activeTerm;
        const isBest = term.term === best;
        return (
          <button
            key={term.term}
            type="button"
            onClick={() => onSelectTerm(term.term)}
            className={`group rounded-xl border p-4 text-left transition ${
              isActive
                ? 'border-gray-900 bg-gray-900 text-white shadow-sm'
                : 'border-gray-100 bg-white hover:-translate-y-0.5 hover:shadow-md'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className={`text-[10px] font-black uppercase tracking-[0.16em] ${
                  isActive ? 'text-white/60' : 'text-gray-400'
                }`}
              >
                {TERM_LABEL[term.term] || term.term}
              </span>
              {isBest && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide ${
                    isActive ? 'bg-white/15 text-white' : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  Best
                </span>
              )}
            </div>
            <p className={`mt-2 text-2xl font-black leading-none ${isActive ? 'text-white' : 'text-gray-900'}`}>
              {fmtPct(term.average)}
            </p>
            <p className={`mt-1 text-[10px] font-bold ${isActive ? 'text-white/60' : 'text-gray-400'}`}>
              {term.cbcGrade || '—'} · {term.testCount} tests · {term.subjectCount} areas
            </p>
            <div className={`mt-2.5 flex items-center gap-3 text-[10px] font-semibold ${isActive ? 'text-white/70' : 'text-gray-400'}`}>
              <span className="inline-flex items-center gap-1">
                <Activity size={10} />
                {fmtPct(term.attendance?.attendancePercentage)}
              </span>
              <span className="inline-flex items-center gap-1">
                <ClipboardList size={10} />
                {term.formativeCount}
              </span>
              <span className="inline-flex items-center gap-1">
                <Wallet size={10} />
                {fmtKes(term.fees?.balance ?? 0)}
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
};

// ─── Insights rail ──────────────────────────────────────────────────────────
const buildInsights = (profile) => {
  const insights = [];
  if (!profile) return insights;

  const { subjects, attendance, formative, fees, terms } = profile;

  if (subjects?.length >= 2) {
    const top = subjects[0];
    const bottom = subjects[subjects.length - 1];
    insights.push({
      tone: C.success,
      icon: TrendingUp,
      title: `${top.learningArea} is the strongest area`,
      body: `Averaging ${fmtPct(top.averagePercentage)} across ${top.testCount} tests (${top.cbcGrade || '—'} band).`,
    });
    if (bottom.averagePercentage < 50) {
      insights.push({
        tone: C.danger,
        icon: TrendingDown,
        title: `${bottom.learningArea} needs intervention`,
        body: `Averaging ${fmtPct(bottom.averagePercentage)} — ${bottom.spread} points of spread between best and weakest test.`,
      });
    }
  }

  const scoredTerms = (terms || []).filter((t) => t.average !== null);
  if (scoredTerms.length >= 2) {
    const first = scoredTerms[0];
    const last = scoredTerms[scoredTerms.length - 1];
    const delta = last.average - first.average;
    insights.push({
      tone: delta >= 0 ? C.success : C.warning,
      icon: delta >= 0 ? TrendingUp : TrendingDown,
      title: delta >= 0 ? `Up ${delta} points since ${TERM_LABEL[first.term]}` : `Down ${Math.abs(delta)} points since ${TERM_LABEL[first.term]}`,
      body: `${TERM_LABEL[first.term]} ${fmtPct(first.average)} → ${TERM_LABEL[last.term]} ${fmtPct(last.average)}.`,
    });
  }

  if (attendance?.percentage !== null && attendance?.percentage !== undefined) {
    insights.push({
      tone: attendance.percentage >= 90 ? C.success : attendance.percentage >= 75 ? C.warning : C.danger,
      icon: CalendarDays,
      title: `Attendance at ${attendance.percentage}%`,
      body: `${attendance.counts?.ABSENT || 0} absences and ${attendance.counts?.LATE || 0} late arrivals across ${attendance.totalDays} marked days.`,
    });
  }

  if (formative?.masteredShare !== null && formative?.masteredShare !== undefined) {
    insights.push({
      tone: formative.masteredShare >= 70 ? C.success : C.warning,
      icon: Sparkles,
      title: `${formative.masteredShare}% of formative ratings are Meeting or above`,
      body: `${formative.total} formative assessments recorded — ${formative.distribution?.EE || 0} exceeding, ${formative.distribution?.BE || 0} below expectation.`,
    });
  }

  if (Number(fees?.balance) > 0) {
    insights.push({
      tone: C.warning,
      icon: Wallet,
      title: `${fmtKes(fees.balance)} outstanding`,
      body: `${fees.collectionRate}% of the ${fmtKes(fees.billed)} billed has been collected across ${fees.invoiceCount} invoices.`,
    });
  } else if (fees?.invoiceCount) {
    insights.push({
      tone: C.success,
      icon: BadgeCheck,
      title: 'Fees fully settled',
      body: `All ${fees.invoiceCount} invoices for the year are paid up.`,
    });
  }

  return insights.slice(0, 5);
};

const InsightRow = ({ tone, icon: Icon, title, body }) => (
  <div className="flex items-start gap-3 border-b border-gray-50 py-3 last:border-0">
    <span
      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
      style={{ background: `${tone}14`, color: tone }}
    >
      <Icon size={14} />
    </span>
    <div className="min-w-0">
      <p className="text-xs font-black leading-snug text-gray-900">{title}</p>
      <p className="mt-0.5 text-[11px] font-medium leading-relaxed text-gray-500">{body}</p>
    </div>
  </div>
);

// ─── Main page ──────────────────────────────────────────────────────────────
const StudentProfileReportPage = ({ learners = [], onNavigate, pageParams = {} }) => {
  const { showError } = useNotifications();

  const [learnerId, setLearnerId] = useState(pageParams?.learnerId || '');
  const [academicYear, setAcademicYear] = useState(
    Number(pageParams?.academicYear) || getAcademicYearOptions()[0]?.value,
  );
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [activeTerm, setActiveTerm] = useState('TERM_1');
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [remoteLearners, setRemoteLearners] = useState(null);
  const debounceRef = useRef(null);

  const yearOptions = useMemo(() => getAcademicYearOptions(), []);

  // ── Fetch the dossier ────────────────────────────────────────────────────
  const load = useCallback(
    async (id, year, { silent = false } = {}) => {
      if (!id || !year) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const response = await reportAPI.getLearnerProfile(id, { academicYear: year });
        const data = unwrap(response);
        setProfile(data);
        // Land on the most recent term that actually has results.
        const scored = (data?.terms || []).filter((t) => t.average !== null);
        if (scored.length) setActiveTerm(scored[scored.length - 1].term);
      } catch (err) {
        setProfile(null);
        setError(err?.message || 'Could not load this learner profile.');
        if (!silent) showError?.(err?.message || 'Could not load this learner profile.');
      } finally {
        setLoading(false);
      }
    },
    [showError],
  );

  useEffect(() => {
    if (learnerId && academicYear) load(learnerId, academicYear);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [learnerId, academicYear]);

  // ── Server-side learner search (debounced) ───────────────────────────────
  const handleSearch = useCallback((query) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query || query.trim().length < 2) {
      setRemoteLearners(null);
      return;
    }
    debounceRef.current = setTimeout(async () => {
      try {
        const response = await learnerAPI.getAll({ search: query.trim(), limit: 20, status: 'ACTIVE' });
        const data = unwrap(response);
        setRemoteLearners(Array.isArray(data) ? data : data?.learners || []);
      } catch {
        setRemoteLearners(null);
      }
    }, 320);
  }, []);

  const searchPool = remoteLearners || learners;

  const selectedLearner = useMemo(
    () => (profile?.learner ? profile.learner : learners.find((l) => l.id === learnerId)),
    [profile, learners, learnerId],
  );

  const activeTermData = useMemo(
    () => (profile?.terms || []).find((t) => t.term === activeTerm) || null,
    [profile, activeTerm],
  );

  const insights = useMemo(() => buildInsights(profile), [profile]);

  const handleExport = useCallback(() => {
    if (!profile) return;
    const rows = [
      ['Student Report', shortName(profile.learner)],
      ['Admission Number', profile.learner?.admissionNumber || ''],
      ['Grade', displayLabel(profile.learner?.grade)],
      ['Academic Year', profile.academicYear],
      [],
      ['Learning Area', 'Average %', 'CBC Grade', 'Tests', 'Best %', 'Weakest %', 'Spread'],
      ...(profile.subjects || []).map((s) => [
        s.learningArea,
        s.averagePercentage,
        s.cbcGrade || '',
        s.testCount,
        s.bestPercentage,
        s.worstPercentage,
        s.spread,
      ]),
      [],
      ['Term', 'Average %', 'CBC Grade', 'Tests', 'Formative', 'Attendance %', 'Fee Balance'],
      ...(profile.terms || []).map((t) => [
        TERM_LABEL[t.term] || t.term,
        t.average ?? '',
        t.cbcGrade || '',
        t.testCount,
        t.formativeCount,
        t.attendance?.attendancePercentage ?? '',
        t.fees?.balance ?? 0,
      ]),
    ];

    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${profile.learner?.admissionNumber || 'learner'}-report-${profile.academicYear}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [profile]);

  // ── Toolbar ──────────────────────────────────────────────────────────────
  const toolbar = (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 sm:max-w-md">
            <SmartLearnerSearch
              learners={searchPool}
              selectedLearnerId={learnerId}
              onSelect={setLearnerId}
              onSearch={handleSearch}
              placeholder="Search learner by name or admission number…"
            />
          </div>
          <div className="flex items-center gap-2">
            <select
              value={academicYear}
              onChange={(event) => setAcademicYear(Number(event.target.value))}
              className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-black uppercase tracking-[0.1em] text-gray-700 outline-none transition focus:border-gray-900"
            >
              {yearOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => load(learnerId, academicYear, { silent: true })}
              disabled={!learnerId || loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-black uppercase tracking-[0.1em] text-gray-600 transition hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {loading ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              Refresh
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate?.('learners-reports')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-black uppercase tracking-[0.1em] text-gray-600 transition hover:border-gray-300 hover:bg-gray-50"
          >
            <ChevronLeft size={13} />
            Register
          </button>
          <button
            type="button"
            onClick={() => onNavigate?.('assess-learner-reports')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-black uppercase tracking-[0.1em] text-gray-600 transition hover:border-gray-300 hover:bg-gray-50"
          >
            <FileText size={13} />
            All reports
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-black uppercase tracking-[0.1em] text-gray-600 transition hover:border-gray-300 hover:bg-gray-50"
          >
            <Printer size={13} />
            Print
          </button>
        </div>
      </div>
    </section>
  );

  // ── Render ───────────────────────────────────────────────────────────────
  if (!learnerId) {
    return (
      <div className="min-h-full bg-slate-50 px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-5xl space-y-5">
          {toolbar}
          <section className="rounded-2xl border border-gray-100 bg-white p-10 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-50 text-gray-400">
              <Search size={24} />
            </div>
            <h2 className="mt-4 text-lg font-black text-gray-900">Pick a learner to open their report</h2>
            <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-relaxed text-gray-500">
              The student report pulls assessment, attendance, fee, competency and values data into one
              dossier — doughnut, bar and trend charts included.
            </p>
          </section>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-full bg-slate-50 px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl space-y-5">
          {toolbar}

          {loading && !profile && <Skeleton />}

          {error && !loading && (
            <section className="rounded-2xl border border-red-100 bg-white p-8 text-center shadow-sm">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-500">
                <AlertTriangle size={22} />
              </div>
              <h2 className="mt-4 text-base font-black text-gray-900">Could not load this profile</h2>
              <p className="mx-auto mt-2 max-w-md text-sm font-medium text-gray-500">{error}</p>
              <button
                type="button"
                onClick={() => load(learnerId, academicYear)}
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-4 py-2 text-xs font-black uppercase tracking-[0.1em] text-white transition hover:bg-gray-800"
              >
                <RefreshCw size={13} />
                Try again
              </button>
            </section>
          )}

          {profile && (
            <>
              <ProfileHeader
                learner={selectedLearner}
                yearAverage={profile.summary?.yearAverage}
                cbcGrade={profile.summary?.cbcGrade}
                summary={profile.summary}
                onOpenReportCard={() =>
                  onNavigate?.('assess-termly-report', {
                    learnerId,
                    term: activeTerm,
                    academicYear,
                    grade: profile.learner?.grade,
                  })
                }
                onExport={handleExport}
              />

              {/* KPI rail */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  label="Year average"
                  value={fmtPct(profile.summary?.yearAverage)}
                  hint={profile.summary?.cbcGrade || 'No band'}
                  icon={BarChart3}
                  tone="bg-blue-50 text-blue-600"
                />
                <KpiCard
                  label="Attendance"
                  value={fmtPct(profile.summary?.attendancePercentage)}
                  hint={`${profile.summary?.attendanceDays ?? 0} days`}
                  icon={CalendarDays}
                  tone="bg-emerald-50 text-emerald-600"
                />
                <KpiCard
                  label="Meeting or above"
                  value={fmtPct(profile.summary?.masteredShare)}
                  hint={`${profile.summary?.formativeCount ?? 0} formative`}
                  icon={Sparkles}
                  tone="bg-violet-50 text-violet-600"
                />
                <KpiCard
                  label={Number(profile.summary?.feeBalance) > 0 ? 'Fee due' : 'Fee balance'}
                  value={fmtKes(profile.summary?.feeBalance ?? 0)}
                  hint={`${profile.summary?.feeCollectionRate ?? 0}% paid`}
                  icon={Wallet}
                  tone="bg-amber-50 text-amber-600"
                />
              </div>

              {/* Term strip */}
              <TermStrip terms={profile.terms} activeTerm={activeTerm} onSelectTerm={setActiveTerm} />

              {/* Row 1: donuts */}
              <div className="grid gap-4 lg:grid-cols-3">
                <Panel title="Attendance Breakdown" eyebrow="Doughnut · year to date">
                  <AttendanceDonut attendance={profile.attendance} />
                </Panel>
                <Panel title="Formative Rubric" eyebrow="Doughnut · CBC bands">
                  <RubricDonut formative={profile.formative} />
                </Panel>
                <Panel title="Fee Position" eyebrow="Doughnut · year to date">
                  <FeeDonut fees={profile.fees} />
                </Panel>
              </div>

              {/* Row 2: bar + trajectory */}
              <div className="grid gap-4 lg:grid-cols-5">
                <Panel
                  className="lg:col-span-3"
                  title="Learning Area Performance"
                  eyebrow="Bar · click a bar for the term-by-term detail"
                  action={
                    <span className="text-[10px] font-black uppercase tracking-[0.12em] text-gray-300">
                      {profile.subjects?.length || 0} areas
                    </span>
                  }
                >
                  <SubjectBarChart subjects={profile.subjects} onSelectSubject={(name) => {
                    const match = (profile.subjects || []).find((s) => s.learningArea === name);
                    setSelectedSubject(match || null);
                  }} />
                </Panel>
                <Panel className="lg:col-span-2" title="Term Trajectory" eyebrow="Line · average vs attendance">
                  <TermTrajectory terms={profile.terms} activeTerm={activeTerm} onSelectTerm={setActiveTerm} />
                </Panel>
              </div>

              {/* Row 3: term snapshot + insights */}
              <div className="grid gap-4 lg:grid-cols-5">
                <Panel
                  className="lg:col-span-3"
                  title={`${TERM_LABEL[activeTerm] || activeTerm} Snapshot`}
                  eyebrow="Everything recorded for the selected term"
                  action={
                    <div className="flex items-center gap-1">
                      {['TERM_1', 'TERM_2', 'TERM_3'].map((term) => (
                        <button
                          key={term}
                          type="button"
                          onClick={() => setActiveTerm(term)}
                          className={`rounded px-2 py-1 text-[10px] font-black uppercase tracking-[0.1em] transition ${
                            activeTerm === term
                              ? 'bg-gray-900 text-white'
                              : 'text-gray-400 hover:bg-gray-50 hover:text-gray-700'
                          }`}
                        >
                          {TERM_SHORT[term]}
                        </button>
                      ))}
                    </div>
                  }
                >
                  {activeTermData ? (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="rounded-xl border border-gray-100 p-3">
                          <p className="text-[9px] font-black uppercase tracking-[0.14em] text-gray-400">Average</p>
                          <p className="mt-1 text-lg font-black leading-none" style={{ color: gradeTone(activeTermData.cbcGrade) }}>
                            {fmtPct(activeTermData.average)}
                          </p>
                          <p className="mt-1 text-[10px] font-bold text-gray-400">{activeTermData.cbcGrade || '—'}</p>
                        </div>
                        <div className="rounded-xl border border-gray-100 p-3">
                          <p className="text-[9px] font-black uppercase tracking-[0.14em] text-gray-400">Tests</p>
                          <p className="mt-1 text-lg font-black leading-none text-gray-900">{activeTermData.testCount}</p>
                          <p className="mt-1 text-[10px] font-bold text-gray-400">
                            {activeTermData.subjectCount} areas
                          </p>
                        </div>
                        <div className="rounded-xl border border-gray-100 p-3">
                          <p className="text-[9px] font-black uppercase tracking-[0.14em] text-gray-400">Attendance</p>
                          <p className="mt-1 text-lg font-black leading-none text-gray-900">
                            {fmtPct(activeTermData.attendance?.attendancePercentage)}
                          </p>
                          <p className="mt-1 text-[10px] font-bold text-gray-400">
                            {activeTermData.attendance?.presentDays ?? 0}/{activeTermData.attendance?.totalDays ?? 0} days
                          </p>
                        </div>
                        <div className="rounded-xl border border-gray-100 p-3">
                          <p className="text-[9px] font-black uppercase tracking-[0.14em] text-gray-400">Fees</p>
                          <p className="mt-1 text-lg font-black leading-none text-gray-900">
                            {fmtKes(activeTermData.fees?.balance ?? 0)}
                          </p>
                          <p className="mt-1 text-[10px] font-bold text-gray-400">
                            {activeTermData.fees?.invoiceCount ?? 0} invoices
                          </p>
                        </div>
                      </div>

                      <div>
                        <p className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-gray-400">
                          Formative bands this term
                        </p>
                        <div className="flex gap-2">
                          {Object.entries(RUBRIC).map(([key, meta]) => {
                            const value = activeTermData.formativeCounts?.[key] || 0;
                            const share = pctOf(value, activeTermData.formativeCount || 0);
                            return (
                              <div key={key} className="flex-1 rounded-lg border border-gray-100 px-2 py-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-[9px] font-black uppercase tracking-wide" style={{ color: meta.color }}>
                                    {key}
                                  </span>
                                  <span className="text-[10px] font-black text-gray-900">{value}</span>
                                </div>
                                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-gray-100">
                                  <div
                                    className="h-full rounded-full transition-all duration-500"
                                    style={{ width: `${share}%`, background: meta.color }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {activeTermData.average === null && (
                        <p className="rounded-lg bg-gray-50 px-3 py-2 text-[11px] font-medium text-gray-500">
                          No summative results recorded for this term yet — the term card fills in as tests are marked.
                        </p>
                      )}
                    </div>
                  ) : (
                    <EmptyNote>Select a term to see its snapshot.</EmptyNote>
                  )}
                </Panel>

                <Panel
                  className="lg:col-span-2"
                  title="Signals"
                  eyebrow="What stands out in this learner's year"
                  action={<Sparkles size={14} className="text-gray-300" />}
                >
                  {insights.length ? (
                    <div className="flex flex-col">
                      {insights.map((insight) => (
                        <InsightRow key={insight.title} {...insight} />
                      ))}
                    </div>
                  ) : (
                    <EmptyNote>Not enough recorded data yet to surface signals.</EmptyNote>
                  )}
                </Panel>
              </div>

              {/* Row 4: competencies + values + co-curricular */}
              <div className="grid gap-4 lg:grid-cols-3">
                <Panel title="Core Competencies" eyebrow="Radar · latest assessment">
                  <CompetencyRadar competencies={profile.competencies} />
                </Panel>

                <Panel title="Values" eyebrow="Latest assessment">
                  {profile.values?.items?.length ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-1.5">
                        {profile.values.items.map((row) => (
                          <div
                            key={row.key}
                            className="flex items-center justify-between gap-2 rounded-md bg-gray-50 px-2 py-1.5"
                          >
                            <span className="truncate text-[10px] font-bold text-gray-600">{row.label}</span>
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black text-white"
                              style={{ background: gradeTone(String(row.rating || '').slice(0, 2)) }}
                            >
                              {row.rating || '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                      {profile.values.comment && (
                        <p className="rounded-lg bg-gray-50 px-3 py-2 text-[11px] font-medium leading-relaxed text-gray-600">
                          {profile.values.comment}
                        </p>
                      )}
                    </div>
                  ) : (
                    <EmptyNote>Values have not been assessed for this learner yet.</EmptyNote>
                  )}
                </Panel>

                <Panel title="Co-Curricular" eyebrow="Activities this year">
                  {profile.coCurricular?.length ? (
                    <div className="flex flex-col">
                      {profile.coCurricular.map((activity) => (
                        <div key={activity.id} className="border-b border-gray-50 py-2.5 last:border-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-xs font-black text-gray-900">{activity.activityName}</p>
                              <p className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-gray-400">
                                {displayLabel(activity.activityType)}
                              </p>
                            </div>
                            <span
                              className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black text-white"
                              style={{ background: gradeTone(String(activity.performance || '').slice(0, 2)) }}
                            >
                              {activity.performance || '—'}
                            </span>
                          </div>
                          {activity.achievements && (
                            <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-gray-500">
                              <Award size={10} className="text-amber-500" />
                              {activity.achievements}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyNote>No co-curricular activities recorded for this year.</EmptyNote>
                  )}
                </Panel>
              </div>

              {/* Row 5: strengths / focus + comments */}
              <div className="grid gap-4 lg:grid-cols-5">
                <Panel className="lg:col-span-2" title="Strengths & Focus" eyebrow="Derived from subject averages">
                  <div className="space-y-4">
                    <div>
                      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-emerald-600">
                        <TrendingUp size={12} /> Strengths
                      </p>
                      {(profile.strengths || []).length ? (
                        (profile.strengths || []).map((row) => (
                          <div key={row.learningArea} className="flex items-center justify-between py-1">
                            <span className="truncate text-xs font-semibold text-gray-700">{row.learningArea}</span>
                            <span className="ml-2 shrink-0 text-xs font-black text-emerald-600">
                              {fmtPct(row.averagePercentage)}
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="text-[11px] font-medium text-gray-400">No subject data yet.</p>
                      )}
                    </div>
                    <div>
                      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-amber-600">
                        <Target size={12} /> Focus areas
                      </p>
                      {(profile.focusAreas || []).length ? (
                        (profile.focusAreas || []).map((row) => (
                          <div key={row.learningArea} className="flex items-center justify-between py-1">
                            <span className="truncate text-xs font-semibold text-gray-700">{row.learningArea}</span>
                            <span className="ml-2 shrink-0 text-xs font-black text-amber-600">
                              {fmtPct(row.averagePercentage)}
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="text-[11px] font-medium text-gray-400">No subject data yet.</p>
                      )}
                    </div>
                  </div>
                </Panel>

                <Panel className="lg:col-span-3" title="Teacher Comments" eyebrow="Latest term on record">
                  {profile.comments?.classTeacher || profile.comments?.headTeacher ? (
                    <div className="space-y-4">
                      {profile.comments.classTeacher && (
                        <div className="rounded-xl border border-gray-100 p-3">
                          <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.14em] text-gray-400">
                            <Heart size={10} /> Class teacher
                          </p>
                          <p className="mt-1.5 text-xs font-medium leading-relaxed text-gray-700">
                            {profile.comments.classTeacher}
                          </p>
                          {profile.comments.classTeacherName && (
                            <p className="mt-1.5 text-[10px] font-bold text-gray-400">
                              — {profile.comments.classTeacherName}
                            </p>
                          )}
                        </div>
                      )}
                      {profile.comments.headTeacher && (
                        <div className="rounded-xl border border-gray-100 p-3">
                          <p className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.14em] text-gray-400">
                            <BadgeCheck size={10} /> Head teacher
                          </p>
                          <p className="mt-1.5 text-xs font-medium leading-relaxed text-gray-700">
                            {profile.comments.headTeacher}
                          </p>
                          {profile.comments.headTeacherName && (
                            <p className="mt-1.5 text-[10px] font-bold text-gray-400">
                              — {profile.comments.headTeacherName}
                            </p>
                          )}
                        </div>
                      )}
                      {profile.comments.nextTermOpens && (
                        <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-gray-400">
                          <CalendarDays size={11} />
                          Next term opens {new Date(profile.comments.nextTermOpens).toLocaleDateString()}
                        </p>
                      )}
                    </div>
                  ) : (
                    <EmptyNote>No teacher comments recorded for this year yet.</EmptyNote>
                  )}
                </Panel>
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white px-5 py-4 shadow-sm">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
                  {profile.learner?.admissionNumber} · {displayLabel(profile.learner?.grade)} · {profile.academicYear}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate?.('assess-termly-report', {
                      learnerId,
                      term: activeTerm,
                      academicYear,
                      grade: profile.learner?.grade,
                    })
                  }
                  className="group inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-[0.1em] text-blue-700 transition hover:text-blue-800"
                >
                  Open official report card
                  <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>
            </>
          )}
        </div>

        <SubjectDetail subject={selectedSubject} onClose={() => setSelectedSubject(null)} />
      </div>
    </ErrorBoundary>
  );
};

export default StudentProfileReportPage;
