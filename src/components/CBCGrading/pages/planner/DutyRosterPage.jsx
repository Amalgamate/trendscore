/**
 * DutyRosterPage
 *
 * Two tabs, because the roster is two different jobs wearing one name.
 *
 *   Roster Sheet  the compiled view — who is on duty in which week of which
 *                 month. This is what a head teacher pins to the staff-room
 *                 wall, and what a teacher checks on a Monday morning.
 *   Manage        the create/edit form and the list of saved rosters.
 *
 * The sheet is the default tab: reading the roster is the common act, editing
 * it is the occasional one. It follows the same visual grammar as
 * FeeStructurePage — a solid brand header bar per month, a status chip, and a
 * plain grid underneath — and the same calendar-day rules as the Planner
 * dashboard, so a duty on 1 December is 1 December for every browser.
 *
 * Deliberately not a card per roster. A duty roster's whole purpose is
 * comparison across weeks, and a stack of cards makes you read four dates to
 * answer "who is on this Friday".
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  ChevronDown,
  ClipboardList,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import axiosInstance from '../../../../services/api/axiosConfig';
import { usePermissions } from '../../../../hooks/usePermissions';
import { useAuth } from '../../../../hooks/useAuth';
import { toDateKey } from '../../../../utils/plannerDate';
import {
  buildRosterSheet,
  MONTH_NAMES,
  monthsWithData,
  rosterSpanDays,
} from './dutyRosterCompile';

const initialAssignment = { teacherId: '', dutyDate: '', role: '', notes: '' };
const initialForm = {
  title: '',
  frequency: 'DAILY',
  startDate: '',
  endDate: '',
  reminderEnabled: true,
  isActive: true,
};

const extractApiErrorMessage = (error, fallback) => (
  error?.response?.data?.error?.message
  || error?.response?.data?.message
  || error?.message
  || fallback
);

/* ── Shared atoms ────────────────────────────────────────────────────────── */

const Field = ({ label, htmlFor, children, hint }) => (
  <div className="min-w-0">
    <label
      htmlFor={htmlFor}
      className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-400"
    >
      {label}
    </label>
    {children}
    {hint && <p className="mt-1 text-[10px] font-semibold text-slate-400">{hint}</p>}
  </div>
);

const inputClass =
  'h-8 w-full rounded-[4px] border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-700 '
  + 'focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-50 disabled:text-slate-400';

const StatusChip = ({ active }) => (
  <span
    className="rounded-full px-2 py-0.5 text-[10px] font-bold"
    style={{
      backgroundColor: active ? '#d1fae5' : '#f3f4f6',
      color: active ? '#065f46' : '#6b7280',
    }}
  >
    {active ? 'Active' : 'Inactive'}
  </span>
);

/* ── Tab 1: the compiled sheet ───────────────────────────────────────────── */

const SheetWeekRow = ({ week }) => {
  if (week.teachers.length === 0) {
    return (
      <tr>
        <td className="w-[92px] align-top">
          <span className="block text-[11px] font-bold text-slate-700">{week.label}</span>
          <span className="block text-[10px] font-semibold tabular-nums text-slate-400">{week.range}</span>
        </td>
        <td className="w-10 text-center text-[11px] font-bold tabular-nums text-slate-300">—</td>
        <td>
          <span className="text-[11px] font-semibold text-slate-400">Nobody assigned</span>
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td className="w-[92px] align-top">
        <span className="block text-[11px] font-bold text-slate-700">{week.label}</span>
        <span className="block text-[10px] font-semibold tabular-nums text-slate-400">{week.range}</span>
      </td>
      <td className="w-10 text-center align-top text-[11px] font-bold tabular-nums text-slate-500">
        {week.teachers.length}
      </td>
      <td className="align-top">
        <div className="flex flex-col gap-1">
          {week.teachers.map((teacher) => (
            <div key={teacher.teacherId} className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800">
                <UserCheck className="h-3 w-3 shrink-0 text-teal-600" strokeWidth={2.4} />
                {teacher.name}
              </span>
              {teacher.role && (
                <span className="rounded-[3px] bg-slate-100 px-1.5 py-px text-caption font-bold uppercase tracking-wide text-slate-500">
                  {teacher.role}
                </span>
              )}
              <span className="text-[10px] font-semibold tabular-nums text-slate-500">
                {teacher.days.map((day) => `${day.weekday} ${Number(day.key.slice(-2))}`).join(' · ')}
              </span>
            </div>
          ))}
        </div>
      </td>
    </tr>
  );
};

const RosterSheet = ({ sheet, monthLabel }) => (
  <div style={{ border: '1px solid var(--table-border)' }} className="bg-white">
    {/* Month header — the same solid brand bar FeeStructurePage uses per term */}
    <div
      className="flex flex-wrap items-center gap-2 px-4 py-2"
      style={{ background: 'var(--brand-purple)', color: '#fff' }}
    >
      <span className="text-xs font-bold uppercase tracking-widest">{monthLabel}</span>
      <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold tabular-nums">
        {sheet.dutyCount} duty {sheet.dutyCount === 1 ? 'day' : 'days'}
      </span>
      <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold tabular-nums">
        {sheet.teacherCount} {sheet.teacherCount === 1 ? 'teacher' : 'teachers'}
      </span>
      {sheet.rosters.length > 0 && (
        <span className="ml-auto truncate text-[10px] font-semibold text-white/70">
          {sheet.rosters.map((roster) => roster.title).join(' · ')}
        </span>
      )}
    </div>

    <table className="w-full" style={{ minWidth: 0 }}>
      <thead>
        <tr>
          <th className="w-[92px] text-left">Week</th>
          <th className="w-10 text-center">#</th>
          <th className="text-left">Teacher on duty</th>
        </tr>
      </thead>
      <tbody>
        {sheet.weeks.map((week) => (
          <SheetWeekRow key={week.startKey} week={week} />
        ))}
      </tbody>
    </table>

    {!sheet.hasData && (
      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
        <p className="text-[11px] font-semibold text-slate-500">
          No duties scheduled in {monthLabel}. Duties are added per date on the Manage tab.
        </p>
      </div>
    )}
  </div>
);

/* ── Tab 2: manage ───────────────────────────────────────────────────────── */

const RosterCard = ({ roster, canEdit, canDelete, onEdit, onDelete }) => {
  const span = rosterSpanDays(roster);
  const count = roster.assignments?.length || 0;

  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate text-xs font-bold text-slate-800">{roster.title}</p>
          <StatusChip active={roster.isActive} />
          <span className="rounded-[3px] bg-slate-100 px-1.5 py-px text-caption font-bold uppercase tracking-wide text-slate-500">
            {roster.frequency}
          </span>
        </div>
        <p className="mt-0.5 text-label font-semibold tabular-nums text-slate-500">
          {toDateKey(roster.startDate) || '—'}
          {roster.endDate ? ` → ${toDateKey(roster.endDate)}` : ' → open-ended'}
          <span className="text-slate-300"> · </span>
          {span} {span === 1 ? 'day' : 'days'}
          <span className="text-slate-300"> · </span>
          {count} {count === 1 ? 'duty' : 'duties'}
          {roster.reminderEnabled ? '' : ' · reminders off'}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {canEdit && (
          <button
            type="button"
            onClick={() => onEdit(roster)}
            aria-label={`Edit ${roster.title}`}
            className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-slate-200 text-slate-500 transition-colors hover:bg-slate-50 hover:text-blue-700"
          >
            <Pencil className="h-3 w-3" />
          </button>
        )}
        {canDelete && (
          <button
            type="button"
            onClick={() => onDelete(roster)}
            aria-label={`Delete ${roster.title}`}
            className="flex h-6 w-6 items-center justify-center rounded-[4px] border border-slate-200 text-slate-500 transition-colors hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    </li>
  );
};

/* ── Page ────────────────────────────────────────────────────────────────── */

export default function DutyRosterPage() {
  const { user } = useAuth();
  const { isAnyRole } = usePermissions();
  const canManageRosters = isAnyRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER', 'TEACHER']);
  const canDeleteRosters = isAnyRole(['SUPER_ADMIN', 'ADMIN', 'HEAD_TEACHER']);

  const [tab, setTab] = useState('sheet');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rosters, setRosters] = useState([]);
  const [teachers, setTeachers] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [assignment, setAssignment] = useState(initialAssignment);
  const [assignments, setAssignments] = useState([]);
  const [error, setError] = useState('');
  const [editingRosterId, setEditingRosterId] = useState(null);

  /* Which month the sheet shows. Defaults to today's month. */
  const [sheetMonth, setSheetMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const teacherNameById = useMemo(() => {
    const map = new Map();
    teachers.forEach((teacher) => map.set(teacher.id, `${teacher.firstName} ${teacher.lastName}`));
    return map;
  }, [teachers]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [rosterRes, teacherRes] = await Promise.all([
        axiosInstance.get('/duty-rosters'),
        axiosInstance.get('/duty-rosters/teachers'),
      ]);
      setRosters(rosterRes.data?.data || []);
      setTeachers(teacherRes.data?.data || []);
    } catch (loadError) {
      setError(extractApiErrorMessage(loadError, 'Failed to load duty roster data'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const monthOptions = useMemo(() => monthsWithData(rosters), [rosters]);

  const sheet = useMemo(
    () => buildRosterSheet(rosters, sheetMonth.year, sheetMonth.month),
    [rosters, sheetMonth],
  );

  const monthLabel = `${MONTH_NAMES[sheetMonth.month]} ${sheetMonth.year}`;

  /* ── Form actions ─────────────────────────────────────────────────────── */

  const addAssignment = () => {
    if (!assignment.teacherId || !assignment.dutyDate) {
      setError('Pick a teacher and a duty date before adding');
      return;
    }
    // The same teacher cannot hold two duties on the same day in one roster —
    // the database enforces it, so catch it here rather than on save.
    const duplicate = assignments.some(
      (item) => item.teacherId === assignment.teacherId && item.dutyDate === assignment.dutyDate,
    );
    if (duplicate) {
      setError(`${teacherNameById.get(assignment.teacherId) || 'That teacher'} is already on duty on ${assignment.dutyDate}`);
      return;
    }
    setError('');
    setAssignments((previous) => [...previous, assignment]);
    setAssignment({ ...initialAssignment, teacherId: assignment.teacherId });
  };

  const removeAssignment = (index) => {
    setAssignments((previous) => previous.filter((_, position) => position !== index));
  };

  const resetForm = () => {
    setForm(initialForm);
    setAssignments([]);
    setAssignment(initialAssignment);
    setEditingRosterId(null);
    setError('');
  };

  const saveRoster = async () => {
    if (!form.title.trim() || !form.startDate) {
      setError('Title and start date are required');
      return;
    }
    if (assignments.length === 0) {
      setError('Add at least one duty assignment');
      return;
    }
    if (form.endDate && form.endDate < form.startDate) {
      setError('End date must be on or after the start date');
      return;
    }
    if (assignments.some((item) => item.dutyDate < form.startDate
      || (form.endDate && item.dutyDate > form.endDate))) {
      setError('Every duty assignment must fall within the roster date range');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        title: form.title.trim(),
        endDate: form.endDate || null,
        assignments: assignments.map((item) => ({
          teacherId: item.teacherId,
          dutyDate: item.dutyDate,
          role: item.role || undefined,
          notes: item.notes || undefined,
        })),
      };
      if (editingRosterId) {
        await axiosInstance.put(`/duty-rosters/${editingRosterId}`, payload);
      } else {
        await axiosInstance.post('/duty-rosters', payload);
      }
      resetForm();
      await loadData();
      // Show the month they just wrote to, so saving has a visible result.
      const [year, month] = form.startDate.split('-').map(Number);
      setSheetMonth({ year, month: month - 1 });
      setTab('sheet');
    } catch (saveError) {
      setError(extractApiErrorMessage(saveError, 'Failed to save duty roster'));
    } finally {
      setSaving(false);
    }
  };

  const editRoster = (roster) => {
    setEditingRosterId(roster.id);
    setForm({
      title: roster.title || '',
      frequency: roster.frequency || 'DAILY',
      startDate: toDateKey(roster.startDate) || '',
      endDate: toDateKey(roster.endDate) || '',
      reminderEnabled: roster.reminderEnabled ?? true,
      isActive: roster.isActive ?? true,
    });
    setAssignments((roster.assignments || []).map((item) => ({
      teacherId: item.teacherId,
      dutyDate: toDateKey(item.dutyDate) || '',
      role: item.role || '',
      notes: item.notes || '',
    })));
    setAssignment(initialAssignment);
    setError('');
    setTab('manage');
  };

  const canEditRoster = (roster) => (
    canManageRosters && (canDeleteRosters || roster.createdById === user?.id)
  );

  const deleteRoster = async (roster) => {
    const confirmed = window.confirm(`Delete "${roster.title}" and all of its duties?`);
    if (!confirmed) return;
    try {
      await axiosInstance.delete(`/duty-rosters/${roster.id}`);
      if (editingRosterId === roster.id) resetForm();
      await loadData();
    } catch (deleteError) {
      setError(extractApiErrorMessage(deleteError, 'Failed to delete roster'));
    }
  };

  const sortedAssignments = useMemo(
    () => [...assignments].sort((a, b) => a.dutyDate.localeCompare(b.dutyDate)),
    [assignments],
  );

  /* ── Render ───────────────────────────────────────────────────────────── */

  return (
    <div className="flex flex-col gap-3">

      {/* Header + tabs */}
      <div className="rounded-[4px] border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 px-3.5 py-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-[4px] bg-indigo-50 text-indigo-900">
            <Calendar className="h-3.5 w-3.5" strokeWidth={2.4} />
          </span>
          <div className="min-w-0">
            <h1 className="text-[13px] font-extrabold text-slate-900">Duty Roster</h1>
            <p className="text-label font-semibold text-slate-500">
              Who is on duty, week by week.
            </p>
          </div>

          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            aria-busy={loading || undefined}
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        <div className="flex items-center gap-1 border-t border-slate-100 px-3 py-1.5">
          <button
            type="button"
            onClick={() => setTab('sheet')}
            className={`flex h-8 items-center gap-1.5 rounded-[4px] px-3 text-xs font-semibold transition-colors ${
              tab === 'sheet' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <ClipboardList className="h-3 w-3" />
            Roster Sheet
          </button>
          <button
            type="button"
            onClick={() => setTab('manage')}
            className={`flex h-8 items-center gap-1.5 rounded-[4px] px-3 text-xs font-semibold transition-colors ${
              tab === 'manage' ? 'bg-slate-900 text-white' : 'text-slate-500 hover:bg-slate-100'
            }`}
          >
            <Settings2 className="h-3 w-3" />
            Manage
            <span className={`tabular-nums ${tab === 'manage' ? 'text-white/60' : 'text-slate-400'}`}>
              {rosters.length}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-[4px] border border-rose-200 bg-rose-50 px-3 py-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
          <p className="flex-1 text-[11px] font-semibold text-rose-700">{error}</p>
          <button type="button" onClick={() => setError('')} aria-label="Dismiss" className="text-rose-400 hover:text-rose-700">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ── Tab 1 ─────────────────────────────────────────────────────────── */}
      {tab === 'sheet' && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor="roster-month" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Month
              </label>
              <div className="relative">
                <select
                  id="roster-month"
                  value={`${sheetMonth.year}-${sheetMonth.month}`}
                  onChange={(selectEvent) => {
                    const [year, month] = selectEvent.target.value.split('-').map(Number);
                    setSheetMonth({ year, month });
                  }}
                  className="h-7 appearance-none rounded-[4px] border border-slate-200 bg-white pl-2 pr-6 text-[11px] font-bold text-slate-700 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  {monthOptions.map((option) => (
                    <option key={option.key} value={`${option.year}-${option.month}`}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
              </div>
            </div>

            {canManageRosters && (
              <button
                type="button"
                onClick={() => { resetForm(); setTab('manage'); }}
                className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-[4px] bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" />
                New roster
              </button>
            )}
          </div>

          {loading && rosters.length === 0 ? (
            <div className="rounded-[4px] border border-slate-200 bg-white px-4 py-8 text-center">
              <p className="text-[11px] font-semibold text-slate-400">Loading rosters…</p>
            </div>
          ) : (
            <RosterSheet sheet={sheet} monthLabel={monthLabel} />
          )}

          {!loading && rosters.length === 0 && (
            <p className="px-0.5 text-[10px] font-semibold text-slate-400">
              No rosters exist yet — create one on the Manage tab.
            </p>
          )}
        </div>
      )}

      {/* ── Tab 2 ─────────────────────────────────────────────────────────── */}
      {tab === 'manage' && (
        <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_340px]">

          {/* Form */}
          <div className="flex flex-col gap-3">
            <section className="rounded-[4px] border border-slate-200 bg-white">
              <div className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2">
                <h2 className="text-[11px] font-extrabold text-slate-800">
                  {editingRosterId ? 'Edit roster' : 'New roster'}
                </h2>
                {editingRosterId && (
                  <button
                    type="button"
                    onClick={resetForm}
                    className="ml-auto flex items-center gap-1 rounded-[4px] px-1.5 py-0.5 text-[10px] font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  >
                    <X className="h-2.5 w-2.5" /> Cancel edit
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 px-3.5 py-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <Field label="Roster title" htmlFor="roster-title">
                    <input
                      id="roster-title"
                      className={inputClass}
                      placeholder="e.g. Term 1 weeknight duty"
                      value={form.title}
                      onChange={(changeEvent) => setForm((previous) => ({ ...previous, title: changeEvent.target.value }))}
                    />
                  </Field>
                </div>

                <Field label="Frequency" htmlFor="roster-frequency">
                  <select
                    id="roster-frequency"
                    className={inputClass}
                    value={form.frequency}
                    onChange={(changeEvent) => setForm((previous) => ({ ...previous, frequency: changeEvent.target.value }))}
                  >
                    <option value="DAILY">Daily</option>
                    <option value="WEEKLY">Weekly</option>
                  </select>
                </Field>

                <Field label="Start date" htmlFor="roster-start">
                  <input
                    id="roster-start"
                    type="date"
                    className={inputClass}
                    value={form.startDate}
                    onChange={(changeEvent) => setForm((previous) => ({ ...previous, startDate: changeEvent.target.value }))}
                  />
                </Field>

                <Field label="End date" htmlFor="roster-end" hint="Leave blank for an open-ended roster.">
                  <input
                    id="roster-end"
                    type="date"
                    className={inputClass}
                    value={form.endDate}
                    onChange={(changeEvent) => setForm((previous) => ({ ...previous, endDate: changeEvent.target.value }))}
                  />
                </Field>

                <div className="flex flex-col justify-end gap-1.5">
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 rounded-[3px] border-slate-300 text-blue-600 focus:ring-blue-500"
                      checked={form.reminderEnabled}
                      onChange={(changeEvent) => setForm((previous) => ({ ...previous, reminderEnabled: changeEvent.target.checked }))}
                    />
                    Send reminders
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 rounded-[3px] border-slate-300 text-blue-600 focus:ring-blue-500"
                      checked={form.isActive}
                      onChange={(changeEvent) => setForm((previous) => ({ ...previous, isActive: changeEvent.target.checked }))}
                    />
                    Active roster
                  </label>
                </div>
              </div>
            </section>

            {/* Assignments */}
            <section className="rounded-[4px] border border-slate-200 bg-white">
              <div className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2">
                <Users className="h-3 w-3 text-slate-400" />
                <h2 className="text-[11px] font-extrabold text-slate-800">Duties</h2>
                <span className="rounded-[3px] bg-slate-100 px-1.5 py-px text-caption font-bold tabular-nums text-slate-500">
                  {assignments.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 px-3.5 py-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                <Field label="Teacher" htmlFor="duty-teacher">
                  <select
                    id="duty-teacher"
                    className={inputClass}
                    value={assignment.teacherId}
                    onChange={(changeEvent) => setAssignment((previous) => ({ ...previous, teacherId: changeEvent.target.value }))}
                  >
                    <option value="">Select teacher</option>
                    {teachers.map((teacher) => (
                      <option key={teacher.id} value={teacher.id}>
                        {teacher.firstName} {teacher.lastName}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Duty date" htmlFor="duty-date">
                  <input
                    id="duty-date"
                    type="date"
                    className={inputClass}
                    value={assignment.dutyDate}
                    min={form.startDate || undefined}
                    max={form.endDate || undefined}
                    onChange={(changeEvent) => setAssignment((previous) => ({ ...previous, dutyDate: changeEvent.target.value }))}
                  />
                </Field>

                <Field label="Role" htmlFor="duty-role">
                  <input
                    id="duty-role"
                    className={inputClass}
                    placeholder="Optional"
                    value={assignment.role}
                    onChange={(changeEvent) => setAssignment((previous) => ({ ...previous, role: changeEvent.target.value }))}
                  />
                </Field>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={addAssignment}
                    className="inline-flex h-10 items-center gap-1.5 rounded-[4px] border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-100">
                {sortedAssignments.length === 0 ? (
                  <p className="px-3.5 py-4 text-[11px] font-semibold text-slate-400">
                    No duties yet. Add each date above — one row per teacher per day.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {sortedAssignments.map((item, index) => (
                      <li key={`${item.teacherId}-${item.dutyDate}-${index}`} className="flex items-center gap-2 px-3.5 py-1.5">
                        <span className="w-[74px] shrink-0 text-label font-bold tabular-nums text-slate-500">
                          {item.dutyDate}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-label font-bold text-slate-800">
                          {teacherNameById.get(item.teacherId) || item.teacherId}
                        </span>
                        {item.role && (
                          <span className="shrink-0 rounded-[3px] bg-slate-100 px-1.5 py-px text-caption font-bold uppercase tracking-wide text-slate-500">
                            {item.role}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => removeAssignment(assignments.indexOf(item))}
                          aria-label="Remove duty"
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex items-center gap-2 border-t border-slate-100 px-3.5 py-2.5">
                <button
                  type="button"
                  onClick={saveRoster}
                  disabled={saving || !canManageRosters}
                  aria-busy={saving || undefined}
                  className="inline-flex h-10 items-center gap-1.5 rounded-[4px] bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {saving ? 'Saving…' : editingRosterId ? 'Save changes' : 'Create roster'}
                </button>
                <p className="text-[10px] font-semibold text-slate-400">
                  Saving opens the roster sheet for that month.
                </p>
              </div>
            </section>
          </div>

          {/* Roster list */}
          <section className="rounded-[4px] border border-slate-200 bg-white">
            <div className="flex items-center gap-2 border-b border-slate-100 px-3.5 py-2">
              <h2 className="text-[11px] font-extrabold text-slate-800">Saved rosters</h2>
              <span className="rounded-[3px] bg-slate-100 px-1.5 py-px text-caption font-bold tabular-nums text-slate-500">
                {rosters.length}
              </span>
            </div>

            {loading && rosters.length === 0 ? (
              <p className="px-3.5 py-4 text-[11px] font-semibold text-slate-400">Loading…</p>
            ) : rosters.length === 0 ? (
              <p className="px-3.5 py-4 text-[11px] font-semibold text-slate-400">
                No duty rosters yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {rosters.map((roster) => (
                  <RosterCard
                    key={roster.id}
                    roster={roster}
                    canEdit={canEditRoster(roster)}
                    canDelete={canDeleteRosters}
                    onEdit={editRoster}
                    onDelete={deleteRoster}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
