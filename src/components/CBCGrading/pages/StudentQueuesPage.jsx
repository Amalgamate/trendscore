/**
 * Student Queues
 *
 * The registry desk, in one screen.
 *
 * ── Why this exists ──────────────────────────────────────────────────────────
 * Four separate pages used to sit side by side in the sidebar:
 *
 *   PendingEnrollmentsPage      408 lines   /learners/pending-enrollments
 *   DeclinedApplicationsPage    415 lines   /learners/declined-applications
 *   ArchivedStudentsPage        441 lines   /learners/archived
 *   GraduatesRegistryPage       412 lines   /learners/graduates
 *
 * Every one of them was the same page wearing a different hat: the same
 * toolbar-card, the same search box with the same 350ms debounce, the same
 * white table card, the same pagination footer, the same "view details" modal
 * shell. They shared `useLearnerOperations` and differed only in (a) which
 * endpoint they hit, (b) which columns they showed, and (c) which recovery
 * action they offered.
 *
 * That duplication was the whole problem. It made four small, self-contained
 * screens drift apart — the archived table grew a second action column, the
 * declined table grew a third stat, the graduates page grew a cohort rail —
 * and it made the sidebar read as a flat list of unrelated pages when in fact
 * they are one desk with four queues.
 *
 * ── The shape now ────────────────────────────────────────────────────────────
 * One page, four tabs, one table shell. Each tab declares its own endpoint,
 * columns, stat tiles, empty state and recovery action in the QUEUE_CONFIG
 * table below; the shell renders whichever one is active.
 *
 * The endpoint still changes per tab — that part is real, the backend reads
 * genuinely different slices of the learner table. What we removed is the copy
 * and paste, not the data.
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
  Search, Download, AlertCircle, RefreshCw, Eye, UserX, FileWarning,
  Archive, GraduationCap, CheckCircle2, XCircle, RotateCcw, Trash2,
  UserPlus, School, Award, CalendarDays,
} from 'lucide-react';
import EmptyState from '../shared/EmptyState';
import LoadingSpinner from '../shared/LoadingSpinner';
import ConfirmDialog from '../shared/ConfirmDialog';
import { useNotifications } from '../hooks/useNotifications';
import { usePermissions } from '../../../hooks/usePermissions';
import useLearnerOperations from '../hooks/useLearnerOperations';
import api from '../../../services/api';
import StudentQueueTabBar from './students/StudentQueueTabBar';

/* ── helpers ──────────────────────────────────────────────────────────────── */

const formatDate = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const initials = (learner) =>
  `${learner?.firstName?.charAt(0) || ''}${learner?.lastName?.charAt(0) || ''}`.toUpperCase() || '?';

const cohortLabel = (year) => (year ? `Class of ${year}` : 'Unassigned cohort');

const declineLabel = (status) => (status === 'SUSPENDED' ? 'On Hold' : 'Declined');

const declineBadge = (status) =>
  status === 'SUSPENDED' ? 'bg-purple-100 text-purple-800' : 'bg-red-100 text-red-800';

/* ── per-queue configuration ──────────────────────────────────────────────── */
/*
 * Every tab is described by data, not by a separate component. `columns` names
 * a field on the learner record; `render` lets a column customise its cell.
 */

const QUEUE_CONFIG = {
  pending: {
    label: 'Pending Enrollments',
    icon: CheckCircle2,
    endpoint: (params) => api.learners.getPendingEnrollments(params),
    searchPlaceholder: 'Search by name or admission number...',
    loadMessage: 'Loading pending enrollments...',
    errorHeading: 'Could not load pending enrollments',
    emptyTitle: 'No Pending Enrollments',
    emptyIdle:
      'Every registered student has been placed in a class. Nothing is waiting on the registry team.',
    emptySearch: 'No students match your search criteria.',
    accent: 'amber',
    stats: (rows, total) => [
      { label: 'Awaiting Placement', value: total, tone: 'gray' },
      { label: 'On This Page', value: rows.length, tone: 'blue' },
    ],
    columns: [
      { key: 'student', header: 'Student', render: (l) => l.firstName + ' ' + l.lastName },
      { key: 'admissionNumber', header: 'Admission No', mono: true },
      { key: 'grade', header: 'Grade/Stream', render: (l) => `${l.grade}${l.stream ? ` - ${l.stream}` : ''}` },
      { key: 'admissionDate', header: 'Registered On', render: (l) => formatDate(l.admissionDate) },
      { key: 'guardianName', header: 'Guardian', render: (l) => l.guardianName || '—' },
    ],
    csvHeaders: ['Admission No', 'First Name', 'Last Name', 'Grade', 'Stream', 'Registered On', 'Guardian'],
    csvRow: (l) => [
      l.admissionNumber || '', l.firstName || '', l.lastName || '', l.grade || '',
      l.stream || '', l.admissionDate ? formatDate(l.admissionDate) : '', l.guardianName || '',
    ],
    csvName: 'pending-enrollments',
    // Pending students are not "bad" records — they simply need placing.
    subLabel: (l) => ({ text: 'Awaiting placement', className: 'bg-amber-100 text-amber-800' }),
  },

  declined: {
    label: 'Declined Applications',
    icon: FileWarning,
    endpoint: (params) => api.learners.getDeclinedApplications(params),
    searchPlaceholder: 'Search by name, admission number or reason...',
    loadMessage: 'Loading declined applications...',
    errorHeading: 'Could not load declined applications',
    emptyTitle: 'No Declined Applications',
    emptyIdle:
      'No admission applications have been declined. Refused applications will be listed here with the reason.',
    emptySearch: 'No applications match your search criteria.',
    accent: 'red',
    stats: (rows, total) => [
      { label: 'Total', value: total, tone: 'gray' },
      { label: 'On Hold', value: rows.filter((r) => r.status === 'SUSPENDED').length, tone: 'purple' },
      { label: 'Declined', value: rows.filter((r) => r.status === 'DROPPED_OUT').length, tone: 'red' },
    ],
    columns: [
      { key: 'student', header: 'Applicant', render: (l) => l.firstName + ' ' + l.lastName },
      { key: 'admissionNumber', header: 'Admission No', mono: true },
      { key: 'grade', header: 'Grade', render: (l) => `${l.grade}${l.stream ? ` - ${l.stream}` : ''}` },
      {
        key: 'outcome',
        header: 'Outcome',
        render: (l) => (
          <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${declineBadge(l.status)}`}>
            {declineLabel(l.status)}
          </span>
        ),
      },
      {
        key: 'exitReason',
        header: 'Reason',
        render: (l) => (
          <span className="line-clamp-2">{l.exitReason || '—'}</span>
        ),
        cellClassName: 'max-w-[18rem] text-gray-600',
      },
      { key: 'exitDate', header: 'Decided On', render: (l) => formatDate(l.exitDate) },
    ],
    csvHeaders: ['Admission No', 'First Name', 'Last Name', 'Grade', 'Outcome', 'Reason', 'Decided On', 'Guardian'],
    csvRow: (l) => [
      l.admissionNumber || '', l.firstName || '', l.lastName || '', l.grade || '',
      declineLabel(l.status), l.exitReason || '',
      l.exitDate ? formatDate(l.exitDate) : '', l.guardianName || '',
    ],
    csvName: 'declined-applications',
    subLabel: (l) => null,
  },

  archived: {
    label: 'Archived Students',
    icon: Archive,
    endpoint: (params) => api.learners.getArchived(params),
    searchPlaceholder: 'Search by name or admission number...',
    loadMessage: 'Loading archived students...',
    errorHeading: 'Could not load archived students',
    emptyTitle: 'No Archived Students',
    emptyIdle:
      'Archived students will appear here once they are removed from the active register.',
    emptySearch: 'No archived students match your search criteria.',
    accent: 'gray',
    stats: (rows, total) => [
      { label: 'Total Archived', value: total, tone: 'gray' },
      { label: 'On This Page', value: rows.length, tone: 'blue' },
    ],
    columns: [
      { key: 'student', header: 'Student', render: (l) => l.firstName + ' ' + l.lastName },
      { key: 'admissionNumber', header: 'Admission No', mono: true },
      { key: 'grade', header: 'Grade/Stream', render: (l) => `${l.grade}${l.stream ? ` - ${l.stream}` : ''}` },
      {
        key: 'status',
        header: 'Status',
        render: (l) => (
          <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700">
            {l.status || 'ARCHIVED'}
          </span>
        ),
      },
      { key: 'archivedAt', header: 'Archived On', render: (l) => formatDate(l.archivedAt) },
    ],
    csvHeaders: ['Admission No', 'First Name', 'Last Name', 'Grade', 'Stream', 'Status', 'Archived On', 'Reason'],
    csvRow: (l) => [
      l.admissionNumber || '', l.firstName || '', l.lastName || '', l.grade || '',
      l.stream || '', l.status || '', l.archivedAt ? formatDate(l.archivedAt) : '', l.exitReason || '',
    ],
    csvName: 'archived-students',
    subLabel: (l) => null,
  },

  graduates: {
    label: 'Graduates Registry',
    icon: GraduationCap,
    endpoint: (params) => api.learners.getGraduates(params),
    searchPlaceholder: 'Search by name or admission number...',
    loadMessage: 'Loading graduates registry...',
    errorHeading: 'Could not load the graduates registry',
    emptyTitle: 'No Graduates Yet',
    emptyIdle:
      'Graduates appear here once learners are promoted out of their final grade.',
    emptySearch: 'No graduates match your search criteria.',
    accent: 'indigo',
    stats: (rows, total, ctx) => [
      {
        label: ctx.cohort && ctx.cohort !== 'all' ? cohortLabel(Number(ctx.cohort)) : 'Total Graduates',
        value: ctx.cohort && ctx.cohort !== 'all'
          ? ctx.cohorts.find((c) => c.year === Number(ctx.cohort))?.count || 0
          : total,
        tone: 'gray',
      },
      { label: 'On This Page', value: rows.length, tone: 'blue' },
    ],
    columns: [
      { key: 'student', header: 'Student', render: (l) => l.firstName + ' ' + l.lastName },
      {
        key: 'cohort',
        header: 'Cohort',
        render: (l) => (
          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
            <Award size={11} />
            {cohortLabel(l.cohort)}
          </span>
        ),
      },
      { key: 'admissionNumber', header: 'Admission No', mono: true },
      { key: 'grade', header: 'Final Grade', render: (l) => `${l.grade}${l.stream ? ` - ${l.stream}` : ''}` },
      { key: 'exitDate', header: 'Graduated On', render: (l) => formatDate(l.exitDate) },
    ],
    csvHeaders: ['Cohort', 'Admission No', 'First Name', 'Last Name', 'Final Grade', 'Stream', 'Gender', 'Graduated On', 'Guardian', 'Guardian Phone'],
    csvRow: (l) => [
      cohortLabel(l.cohort), l.admissionNumber || '', l.firstName || '', l.lastName || '',
      l.grade || '', l.stream || '', l.gender || '',
      l.exitDate ? formatDate(l.exitDate) : '',
      l.guardianName || '', l.guardianPhone || '',
    ],
    csvName: 'graduates-registry',
    subLabel: (l) => null,
  },
};

/* ── component ────────────────────────────────────────────────────────────── */

const StudentQueuesPage = ({ initialTab = 'pending' }) => {
  const { showSuccess, showError } = useNotifications();
  const { can } = usePermissions();

  const canEdit = can('EDIT_LEARNER');
  const canDelete = can('DELETE_LEARNER');

  const [activeTab, setActiveTab] = useState(initialTab);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [cohort, setCohort] = useState('all');

  const [selected, setSelected] = useState(null);
  const [detailOpen, setDetailOpen] = useState(false);

  // Per-queue action targets.
  const [assignTarget, setAssignTarget] = useState(null);
  const [classChoice, setClassChoice] = useState('');
  const [classes, setClasses] = useState([]);
  const [classesLoading, setClassesLoading] = useState(true);
  const [reinstateTarget, setReinstateTarget] = useState(null);
  const [restoreTarget, setRestoreTarget] = useState(null);
  const [purgeTarget, setPurgeTarget] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const config = QUEUE_CONFIG[activeTab] || QUEUE_CONFIG.pending;

  // Debounce the search box so typing does not fire a request per keystroke.
  React.useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 350);
    return () => clearTimeout(t);
  }, [search]);

  // Switching queues resets the paging and the search — a page-3 offset from one
  // queue means nothing in another.
  const handleTabChange = useCallback((next) => {
    setActiveTab(next);
    setSearch('');
    setDebouncedSearch('');
    setPage(1);
    setCohort('all');
    setSelected(null);
    setDetailOpen(false);
  }, []);

  // The legacy per-queue routes (learners-graduates, learners-archived, …) all
  // render this same component, so React reuses the instance and the tab would
  // otherwise stick to whatever was last clicked. Re-sync whenever the route
  // changes the starting tab.
  React.useEffect(() => {
    if (initialTab && initialTab !== activeTab) {
      setActiveTab(initialTab);
      setSearch('');
      setDebouncedSearch('');
      setPage(1);
      setCohort('all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab]);

  const fetcher = useCallback(
    (params) => config.endpoint(params),
    [config]
  );

  const { rows, pagination, meta, loading, error, refresh } = useLearnerOperations(fetcher, {
    params: {
      page,
      limit: 25,
      search: debouncedSearch,
      ...(activeTab === 'graduates' ? { cohort } : {}),
    },
  });

  const cohorts = useMemo(() => meta?.cohorts || [], [meta]);

  // Load the class list once so the placement dropdown has options. Only the
  // pending queue needs it, but loading it lazily on first use avoids a request
  // for the three queues that never show a class picker.
  React.useEffect(() => {
    if (activeTab !== 'pending' || classes.length > 0 || classesLoading === false) return;
    let cancelled = false;
    (async () => {
      try {
        setClassesLoading(true);
        const res = await api.classes.getAll({ active: 'true' });
        if (!cancelled) {
          const list = Array.isArray(res?.data) ? res.data : [];
          setClasses(
            list
              .filter((c) => c.active !== false)
              .sort((a, b) => `${a.grade} ${a.stream || ''}`.localeCompare(`${b.grade} ${b.stream || ''}`))
          );
        }
      } catch {
        if (!cancelled) setClasses([]);
      } finally {
        if (!cancelled) setClassesLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [activeTab, classes.length, classesLoading]);

  // Classes matching the learner's grade are the sensible default choice.
  const suggestedClasses = useMemo(() => {
    if (!assignTarget) return classes;
    const matching = classes.filter(
      (c) => String(c.grade).toUpperCase() === String(assignTarget.grade).toUpperCase()
    );
    return matching.length > 0 ? matching : classes;
  }, [classes, assignTarget]);

  const stats = useMemo(
    () => config.stats(rows, pagination.total || 0, { cohorts, cohort }),
    [config, rows, pagination.total, cohorts, cohort]
  );

  /* ── actions ──────────────────────────────────────────────────────────── */

  const handleEnroll = async () => {
    if (!assignTarget || !classChoice) {
      showError('Please choose a class to place this student in.');
      return;
    }
    setBusyId(assignTarget.id);
    try {
      await api.classes.enrollLearner(classChoice, assignTarget.id);
      const placed = classes.find((c) => c.id === classChoice);
      showSuccess(
        `${assignTarget.firstName} ${assignTarget.lastName} enrolled in ${placed?.name || 'the selected class'}.`
      );
      setAssignTarget(null);
      setClassChoice('');
      await refresh();
    } catch (err) {
      showError(err?.message || 'Could not enroll this student.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReinstate = async () => {
    if (!reinstateTarget) return;
    setBusyId(reinstateTarget.id);
    try {
      await api.learners.reinstate(reinstateTarget.id);
      showSuccess(`${reinstateTarget.firstName} ${reinstateTarget.lastName} reinstated on the active register.`);
      setReinstateTarget(null);
      setDetailOpen(false);
      await refresh();
    } catch (err) {
      showError(err?.message || 'Could not reinstate this application.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async () => {
    if (!restoreTarget) return;
    setBusyId(restoreTarget.id);
    try {
      await api.learners.restore(restoreTarget.id);
      showSuccess(`${restoreTarget.firstName} ${restoreTarget.lastName} restored to the active register.`);
      setRestoreTarget(null);
      setDetailOpen(false);
      await refresh();
    } catch (err) {
      showError(err?.message || 'Could not restore this student.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurge = async () => {
    if (!purgeTarget) return;
    setBusyId(purgeTarget.id);
    try {
      await api.learners.delete(purgeTarget.id, { permanent: true });
      showSuccess(`${purgeTarget.firstName} ${purgeTarget.lastName} permanently deleted.`);
      setPurgeTarget(null);
      setDetailOpen(false);
      await refresh();
    } catch (err) {
      showError(err?.message || 'Could not permanently delete this student.');
    } finally {
      setBusyId(null);
    }
  };

  const exportToCSV = () => {
    const csv = [
      config.csvHeaders.join(','),
      ...rows.map((r) => config.csvRow(r).map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')),
    ].join('\n');
    const url = window.URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${config.csvName}-${cohort !== 'all' ? cohort : 'all'}-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    window.URL.revokeObjectURL(url);
    showSuccess(`Exported ${rows.length} record${rows.length === 1 ? '' : 's'}.`);
  };

  /* ── row actions per queue ────────────────────────────────────────────── */

  const renderRowActions = (learner) => {
    if (activeTab === 'pending') {
      return canEdit ? (
        <button
          type="button"
          onClick={() => { setAssignTarget(learner); setClassChoice(''); }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700"
        >
          <GraduationCap size={14} /> Enroll
        </button>
      ) : (
        <span className="text-xs text-gray-400">View only</span>
      );
    }

    if (activeTab === 'graduates') {
      return (
        <button
          type="button"
          onClick={() => { setSelected(learner); setDetailOpen(true); }}
          className="rounded-lg p-1.5 text-blue-600 transition hover:bg-blue-50"
          title="View Details"
        >
          <Eye size={16} />
        </button>
      );
    }

    // Declined and archived both offer "view" plus their recovery action.
    return (
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => { setSelected(learner); setDetailOpen(true); }}
          className="rounded-lg p-1.5 text-blue-600 transition hover:bg-blue-50"
          title="View Details"
        >
          <Eye size={16} />
        </button>
        {activeTab === 'declined' && canEdit && (
          <button
            type="button"
            onClick={() => setReinstateTarget(learner)}
            disabled={busyId === learner.id}
            className="rounded-lg p-1.5 text-green-600 transition hover:bg-green-50 disabled:opacity-50"
            title="Reinstate application"
          >
            <RotateCcw size={16} />
          </button>
        )}
        {activeTab === 'archived' && canEdit && (
          <button
            type="button"
            onClick={() => setRestoreTarget(learner)}
            disabled={busyId === learner.id}
            className="rounded-lg p-1.5 text-green-600 transition hover:bg-green-50 disabled:opacity-50"
            title="Restore to active register"
          >
            <RotateCcw size={16} />
          </button>
        )}
        {activeTab === 'archived' && canDelete && (
          <button
            type="button"
            onClick={() => setPurgeTarget(learner)}
            disabled={busyId === learner.id}
            className="rounded-lg p-1.5 text-red-600 transition hover:bg-red-50 disabled:opacity-50"
            title="Permanently delete"
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
    );
  };

  /* ── empty state ──────────────────────────────────────────────────────── */

  const EmptyIcon = config.icon;

  const emptyMessage = debouncedSearch
    ? config.emptySearch
    : activeTab === 'graduates' && cohort !== 'all'
      ? `${cohortLabel(Number(cohort))} has no graduates on record.`
      : config.emptyIdle;

  /* ── detail modal accent ──────────────────────────────────────────────── */

  const accentBar = {
    pending: 'bg-blue-600',
    declined: 'bg-red-600',
    archived: 'bg-gray-700',
    graduates: 'bg-indigo-700',
  }[activeTab];

  const accentSub = {
    pending: 'text-blue-100',
    declined: 'text-red-100',
    archived: 'text-gray-200',
    graduates: 'text-indigo-100',
  }[activeTab];

  /* ── render ───────────────────────────────────────────────────────────── */

  if (loading && rows.length === 0) {
    return (
      <div className="space-y-4">
        <StudentQueueTabBar activeTab={activeTab} onChange={handleTabChange} />
        <LoadingSpinner message={config.loadMessage} />
      </div>
    );
  }

  if (error && rows.length === 0) {
    return (
      <div className="space-y-4">
        <StudentQueueTabBar activeTab={activeTab} onChange={handleTabChange} />
        <div className="flex min-h-screen items-center justify-center">
          <div className="text-center">
            <AlertCircle className="mx-auto mb-4 h-16 w-16 text-red-500" />
            <h2 className="mb-2 text-xl font-medium text-gray-900">{config.errorHeading}</h2>
            <p className="text-gray-600">{error}</p>
            <button
              type="button"
              onClick={refresh}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 font-semibold text-white transition hover:bg-blue-700"
            >
              <RefreshCw size={16} /> Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <StudentQueueTabBar activeTab={activeTab} onChange={handleTabChange} />

      {/* Toolbar */}
      <div className="toolbar-card">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex w-full flex-col gap-3 md:flex-row xl:w-auto xl:flex-1">
            <div className="relative grow md:max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={20} />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full rounded-lg border border-gray-300 py-2 pl-10 pr-4 focus:ring-2 focus:ring-blue-500"
                placeholder={config.searchPlaceholder}
              />
            </div>
          </div>

          <div className="flex w-full items-center justify-end gap-3 xl:w-auto">
            <div className="hidden items-center gap-4 border-r pr-4 lg:flex">
              {stats.map((stat, i) => (
                <div key={stat.label} className={i === 0 ? 'text-right' : 'border-l pl-4 text-right'}>
                  <p className={`text-[10px] font-medium uppercase tracking-wider ${stat.tone === 'gray' ? 'text-gray-500' : `text-${stat.tone}-600`}`}>
                    {stat.label}
                  </p>
                  <p className={`text-xl font-medium leading-none ${stat.tone === 'gray' ? 'text-gray-800' : `text-${stat.tone}-700`}`}>
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={exportToCSV}
              disabled={rows.length === 0}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-100 disabled:opacity-50"
            >
              <Download size={16} /> Export
            </button>
            <button
              type="button"
              onClick={refresh}
              className="rounded-lg border border-gray-200 bg-gray-50 p-2 text-gray-600 transition hover:bg-gray-100"
              title="Refresh"
            >
              <RefreshCw size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Cohort rail — only the graduates queue has cohorts */}
      {activeTab === 'graduates' && (
        <div className="surface-panel px-3 py-3">
          <div className="mb-2 flex items-center gap-2">
            <CalendarDays size={14} className="text-gray-500" />
            <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">Graduation Cohorts</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => { setCohort('all'); setPage(1); }}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                cohort === 'all'
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'
              }`}
            >
              All cohorts
              <span className={`ml-1.5 text-xs ${cohort === 'all' ? 'text-white/80' : 'text-gray-500'}`}>
                {pagination.total || 0}
              </span>
            </button>
            {cohorts.map((c) => (
              <button
                key={c.year}
                type="button"
                onClick={() => { setCohort(String(c.year)); setPage(1); }}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition ${
                  cohort === String(c.year)
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'
                }`}
              >
                {cohortLabel(c.year)}
                <span className={`ml-1.5 text-xs ${cohort === String(c.year) ? 'text-white/80' : 'text-gray-500'}`}>
                  {c.count}
                </span>
              </button>
            ))}
            {cohorts.length === 0 && (
              <p className="py-1.5 text-sm text-gray-500">No cohorts yet.</p>
            )}
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-xl bg-white shadow-md">
        <div className="overflow-x-auto">
          {rows.length === 0 ? (
            <EmptyState icon={EmptyIcon} title={config.emptyTitle} message={emptyMessage} />
          ) : (
            <table className="w-full">
              <thead className="border-b border-[color:var(--table-border)]">
                <tr>
                  {config.columns.map((col) => (
                    <th
                      key={col.key}
                      className="px-3 py-2 text-left text-xs font-semibold uppercase text-[color:var(--table-header-fg)]"
                    >
                      {col.header}
                    </th>
                  ))}
                  <th className="px-3 py-2 text-left text-xs font-semibold uppercase text-[color:var(--table-header-fg)]">
                    {activeTab === 'pending' ? 'Action' : 'Actions'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {rows.map((learner) => {
                  const sub = config.subLabel ? config.subLabel(learner) : null;
                  return (
                    <tr key={learner.id} className="transition hover:bg-gray-50">
                      {config.columns.map((col) => (
                        <td
                          key={col.key}
                          className={`px-3 py-2 ${col.cellClassName || 'text-sm text-gray-700'}`}
                        >
                          {col.key === 'student' ? (
                            <div className="flex items-center gap-2">
                              {learner.photoUrl ? (
                                <img
                                  src={learner.photoUrl}
                                  alt={`${learner.firstName} ${learner.lastName}`}
                                  className="h-8 w-8 rounded-full border-2 border-gray-200 object-cover"
                                />
                              ) : (
                                <div
                                  className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold ${
                                    activeTab === 'declined'
                                      ? 'bg-red-100 text-red-700'
                                      : activeTab === 'graduates'
                                        ? 'bg-indigo-100 text-indigo-700'
                                        : activeTab === 'pending'
                                          ? 'bg-amber-100 text-amber-700'
                                          : 'bg-gray-200 text-gray-600'
                                  }`}
                                >
                                  {initials(learner)}
                                </div>
                              )}
                              <div>
                                <p className="text-sm font-semibold text-gray-800">
                                  {col.render(learner)}
                                </p>
                                {sub ? (
                                  <span
                                    className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${sub.className}`}
                                  >
                                    {sub.text}
                                  </span>
                                ) : (
                                  <p className="text-xs text-gray-500">{learner.guardianName || 'No guardian'}</p>
                                )}
                              </div>
                            </div>
                          ) : col.mono ? (
                            <span className="font-mono text-sm text-gray-700">{learner[col.key] || '—'}</span>
                          ) : (
                            col.render(learner)
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2">{renderRowActions(learner)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {pagination.pages > 1 && (
          <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3">
            <p className="text-xs text-gray-500">
              Page <span className="font-semibold text-gray-700">{pagination.page}</span> of{' '}
              <span className="font-semibold text-gray-700">{pagination.pages}</span>
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
                disabled={page >= pagination.pages}
                className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Detail modal */}
      {detailOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4">
          <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
            <div className={`rounded-t-xl ${accentBar} px-6 py-4`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  {selected.photoUrl ? (
                    <img
                      src={selected.photoUrl}
                      alt={`${selected.firstName} ${selected.lastName}`}
                      className="h-16 w-16 rounded-full border-4 border-white object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/20 text-2xl font-medium text-white">
                      {initials(selected)}
                    </div>
                  )}
                  <div>
                    <h3 className="text-xl font-medium text-white">
                      {selected.firstName} {selected.lastName}
                    </h3>
                    <p className={accentSub}>
                      {activeTab === 'graduates'
                        ? cohortLabel(selected.cohort)
                        : selected.admissionNumber || '—'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailOpen(false)}
                  className={`text-white hover:${accentSub.replace('text-', 'text-')}`}
                  title="Close"
                >
                  <UserX size={24} />
                </button>
              </div>
            </div>

            <div className="space-y-6 p-6">
              <div className="grid grid-cols-2 gap-6">
                {activeTab === 'graduates' ? (
                  <>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Admission No</p>
                      <p className="font-mono text-lg font-medium text-gray-900">{selected.admissionNumber || '—'}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Cohort</p>
                      <p className="text-lg font-medium text-gray-900">{cohortLabel(selected.cohort)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Final Grade</p>
                      <p className="text-lg font-medium text-gray-900">
                        {selected.grade}{selected.stream ? ` - ${selected.stream}` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Graduated On</p>
                      <p className="text-lg font-medium text-gray-900">{formatDate(selected.exitDate)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Date of Birth</p>
                      <p className="text-lg font-medium text-gray-900">{formatDate(selected.dateOfBirth)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Gender</p>
                      <p className="text-lg font-medium text-gray-900">{selected.gender || '—'}</p>
                    </div>
                  </>
                ) : activeTab === 'declined' ? (
                  <>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Grade & Stream</p>
                      <p className="text-lg font-medium text-gray-900">
                        {selected.grade}{selected.stream ? ` - ${selected.stream}` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Outcome</p>
                      <span className={`mt-1 inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold ${declineBadge(selected.status)}`}>
                        {declineLabel(selected.status)}
                      </span>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Applied On</p>
                      <p className="text-lg font-medium text-gray-900">{formatDate(selected.admissionDate)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Decided On</p>
                      <p className="text-lg font-medium text-gray-900">{formatDate(selected.exitDate)}</p>
                    </div>
                  </>
                ) : activeTab === 'archived' ? (
                  <>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Grade & Stream</p>
                      <p className="text-lg font-medium text-gray-900">
                        {selected.grade}{selected.stream ? ` - ${selected.stream}` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Status</p>
                      <p className="text-lg font-medium text-gray-900">{selected.status || 'ARCHIVED'}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Archived On</p>
                      <p className="text-lg font-medium text-gray-900">{formatDate(selected.archivedAt)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Guardian</p>
                      <p className="text-lg font-medium text-gray-900">{selected.guardianName || 'N/A'}</p>
                      <p className="text-sm text-gray-600">{selected.guardianPhone || '—'}</p>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Grade & Stream</p>
                      <p className="text-lg font-medium text-gray-900">
                        {selected.grade}{selected.stream ? ` - ${selected.stream}` : ''}
                      </p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Admission No</p>
                      <p className="font-mono text-lg font-medium text-gray-900">{selected.admissionNumber || '—'}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Registered On</p>
                      <p className="text-lg font-medium text-gray-900">{formatDate(selected.admissionDate)}</p>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-gray-600">Guardian</p>
                      <p className="text-lg font-medium text-gray-900">{selected.guardianName || 'N/A'}</p>
                      <p className="text-sm text-gray-600">{selected.guardianPhone || '—'}</p>
                    </div>
                  </>
                )}
              </div>

              {activeTab === 'declined' && selected.exitReason && (
                <div className="rounded-lg border border-red-100 bg-red-50 p-4">
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-red-800">
                    <XCircle size={16} /> Reason for decline
                  </p>
                  <p className="text-gray-700">{selected.exitReason}</p>
                </div>
              )}

              {activeTab === 'archived' && selected.exitReason && (
                <div className="border-t pt-4">
                  <p className="mb-2 text-sm font-semibold text-gray-600">Reason for Archiving</p>
                  <p className="text-gray-700">{selected.exitReason}</p>
                </div>
              )}

              {activeTab === 'graduates' && (
                <div className="border-t pt-4">
                  <p className="mb-2 text-sm font-semibold text-gray-600">Exit Reason</p>
                  <p className="text-gray-700">{selected.exitReason || 'Graduated'}</p>
                </div>
              )}

              {activeTab !== 'graduates' && (
                <div className="border-t pt-4">
                  <p className="mb-2 text-sm font-semibold text-gray-600">Guardian Information</p>
                  <p className="text-gray-900">{selected.guardianName || 'N/A'}</p>
                  <p className="text-gray-600">{selected.guardianPhone || '—'}</p>
                </div>
              )}

              <div className="flex gap-3 border-t pt-4">
                {activeTab === 'declined' && canEdit && (
                  <button
                    type="button"
                    onClick={() => setReinstateTarget(selected)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-600 px-6 py-3 font-semibold text-white transition hover:bg-green-700"
                  >
                    <RotateCcw size={18} /> Reinstate Application
                  </button>
                )}
                {activeTab === 'archived' && canEdit && (
                  <button
                    type="button"
                    onClick={() => setRestoreTarget(selected)}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-green-600 px-6 py-3 font-semibold text-white transition hover:bg-green-700"
                  >
                    <RotateCcw size={18} /> Restore Student
                  </button>
                )}
                {activeTab === 'archived' && canDelete && (
                  <button
                    type="button"
                    onClick={() => setPurgeTarget(selected)}
                    className="flex items-center justify-center gap-2 rounded-lg bg-red-600 px-6 py-3 font-semibold text-white transition hover:bg-red-700"
                  >
                    <Trash2 size={18} /> Delete Permanently
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDetailOpen(false)}
                  className="rounded-lg bg-gray-200 px-6 py-3 font-semibold text-gray-700 transition hover:bg-gray-300"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Enrollment modal — pending queue only */}
      {assignTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between rounded-t-xl bg-blue-600 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/20 text-white">
                  <School size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-medium text-white">Place Student in Class</h3>
                  <p className="text-blue-100">
                    {assignTarget.firstName} {assignTarget.lastName} · {assignTarget.admissionNumber}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAssignTarget(null)}
                className="text-white transition hover:text-blue-100"
                title="Close"
              >
                <XCircle size={24} />
              </button>
            </div>

            <div className="space-y-5 p-6">
              <div className="grid grid-cols-2 gap-4 rounded-lg bg-gray-50 p-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Grade</p>
                  <p className="text-body font-medium text-gray-900">{assignTarget.grade}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Stream</p>
                  <p className="text-body font-medium text-gray-900">{assignTarget.stream || '—'}</p>
                </div>
              </div>

              <div>
                <label htmlFor="class-select" className="mb-2 block text-sm font-semibold text-gray-700">
                  Select class
                </label>
                {classesLoading ? (
                  <div className="flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-3 text-sm text-gray-500">
                    <RefreshCw size={16} className="animate-spin" /> Loading classes...
                  </div>
                ) : suggestedClasses.length === 0 ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                    No classes have been set up yet. Create a class before enrolling students.
                  </div>
                ) : (
                  <select
                    id="class-select"
                    value={classChoice}
                    onChange={(e) => setClassChoice(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2.5 focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">Select a class...</option>
                    {suggestedClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.grade}{c.stream ? ` - ${c.stream}` : ''})
                        {c.teacher ? ` · ${c.teacher.firstName || ''} ${c.teacher.lastName || ''}`.trim() : ''}
                      </option>
                    ))}
                  </select>
                )}
                <p className="mt-2 text-xs text-gray-500">
                  Classes matching {assignTarget.grade} are listed first.
                </p>
              </div>

              <div className="flex gap-3 border-t pt-4">
                <button
                  type="button"
                  onClick={handleEnroll}
                  disabled={busyId === assignTarget.id || !classChoice}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 px-6 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <UserPlus size={18} /> Confirm Enrollment
                </button>
                <button
                  type="button"
                  onClick={() => setAssignTarget(null)}
                  className="rounded-lg bg-gray-200 px-6 py-3 font-semibold text-gray-700 transition hover:bg-gray-300"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reinstate confirmation — declined queue */}
      <ConfirmDialog
        show={!!reinstateTarget}
        title="Reinstate Application"
        message={
          reinstateTarget
            ? `${reinstateTarget.firstName} ${reinstateTarget.lastName} will be returned to the active register with status ACTIVE.`
            : ''
        }
        confirmText="Reinstate"
        confirmButtonClass="bg-green-600 hover:bg-green-700"
        onConfirm={handleReinstate}
        onCancel={() => setReinstateTarget(null)}
      />

      {/* Restore confirmation — archived queue */}
      <ConfirmDialog
        show={!!restoreTarget}
        title="Restore Student"
        message={
          restoreTarget
            ? `${restoreTarget.firstName} ${restoreTarget.lastName} will be returned to the active register with status ACTIVE.`
            : ''
        }
        confirmText="Restore"
        confirmButtonClass="bg-green-600 hover:bg-green-700"
        onConfirm={handleRestore}
        onCancel={() => setRestoreTarget(null)}
      />

      {/* Purge confirmation — archived queue */}
      <ConfirmDialog
        show={!!purgeTarget}
        title="Delete Permanently"
        message={
          purgeTarget
            ? `This permanently deletes ${purgeTarget.firstName} ${purgeTarget.lastName} and all related records. This cannot be undone.`
            : ''
        }
        confirmText="Delete Forever"
        confirmButtonClass="bg-red-600 hover:bg-red-700"
        onConfirm={handlePurge}
        onCancel={() => setPurgeTarget(null)}
      />
    </div>
  );
};

export default StudentQueuesPage;
