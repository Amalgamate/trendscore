/**
 * PresenceDashboard
 * Admin-facing school presence overview with snapshot, absent list, and at-risk.
 * Page key: 'presence-dashboard'
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity, Users, AlertTriangle, CheckCircle2, Clock, Info,
  RefreshCw, Search
} from 'lucide-react';
import api from '../../../../services/api';
import { useNotifications } from '../../hooks/useNotifications';
import { MetricCard } from '../../../../design-system/components';

// ── Grade row ──────────────────────────────────────────────────────────────────
const GradeRow = ({ grade, presentToday, totalLearners, attendanceRate }) => {
  const barW = `${attendanceRate}%`;
  const color = attendanceRate >= 80 ? 'bg-emerald-400' : attendanceRate >= 60 ? 'bg-amber-400' : 'bg-red-400';

  return (
    <div className="flex items-center gap-3 py-2">
      <span className="w-20 text-xs font-semibold text-gray-500 truncate">{grade}</span>
      <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
        <div className={`${color} h-2 rounded-full transition-all duration-500`} style={{ width: barW }} />
      </div>
      <span className="text-xs font-bold text-gray-700 w-12 text-right">{attendanceRate}%</span>
      <span className="text-xs text-gray-400 w-16 text-right">{presentToday}/{totalLearners}</span>
    </div>
  );
};

// ── Main ──────────────────────────────────────────────────────────────────────
const PresenceDashboard = () => {
  const [snapshot, setSnapshot]         = useState(null);
  const [absentList, setAbsentList]     = useState([]);
  const [gradeBreakdown, setGradeBreakdown] = useState([]);
  const [loading, setLoading]           = useState(false);
  const [absentSearch, setAbsentSearch] = useState('');
  const { showError } = useNotifications();

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [snap, absent, grade] = await Promise.all([
        api.presence.getSchoolSnapshot().catch(() => null),
        api.presence.getAbsentToday().catch(() => null),
        api.analytics.getByGrade().catch(() => null),
      ]);
      if (snap?.success)   setSnapshot(snap.data);
      if (absent?.success) setAbsentList(absent.data?.learners ?? []);
      if (grade?.success)  setGradeBreakdown(grade.data ?? []);
    } catch {
      showError('Failed to load presence data');
    } finally {
      setLoading(false);
    }
  }, [showError]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const filteredAbsent = absentList.filter(l =>
    !absentSearch ||
    `${l.firstName} ${l.lastName}`.toLowerCase().includes(absentSearch.toLowerCase()) ||
    l.admissionNumber?.toLowerCase().includes(absentSearch.toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto p-6 md:p-8">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-gray-900 flex items-center gap-3 tracking-tight text-heading font-semibold">
            <Activity className="text-blue-600" size={28} />
            Attendance Snapshot
          </h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Today’s class-attendance position across the school.
          </p>
        </div>
        <button
          onClick={fetchAll}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-600 hover:bg-gray-50 transition disabled:opacity-50"
        >
          <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="mb-6 flex items-start gap-3 rounded-2xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800">
        <Info size={18} className="mt-0.5 flex-shrink-0 text-blue-600" />
        <div>
          <p className="font-semibold">Attendance is not a live location.</p>
          <p className="mt-0.5 text-xs leading-5 text-blue-700">
            This view reports whether a learner has been marked for today’s class attendance. Current states such as On Campus, On Transport, In Dormitory and Unaccounted will appear here after the expected-presence engine is enabled.
          </p>
        </div>
      </div>

      {/* Snapshot cards — solid KPI blocks, matching the platform palette */}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4 lg:grid-cols-4 mb-6">
        <MetricCard tone="navy"    icon={<Users size={18} strokeWidth={2.2} />}        label="Total Learners"             value={snapshot?.totalLearners} />
        <MetricCard tone="forest"  icon={<CheckCircle2 size={18} strokeWidth={2.2} />} label="Present Today"              value={snapshot?.presentCount}
          sub={snapshot ? `${snapshot.attendanceRate}% attendance rate` : undefined} />
        <MetricCard tone="amber"   icon={<AlertTriangle size={18} strokeWidth={2.2} />} label="Needs Attendance Marking"  value={snapshot ? (snapshot.absentCount + snapshot.unmarkedCount) : undefined}
          sub={snapshot ? `${snapshot.absentCount} absent · ${snapshot.unmarkedCount} unmarked` : undefined} />
        <MetricCard tone="teal"    icon={<Clock size={18} strokeWidth={2.2} />}        label="Staff Attendance"           value={snapshot?.staffPresent}
          sub={snapshot ? `${snapshot.staffPresent ?? 0} present · ${snapshot.staffAbsent ?? 0} absent` : undefined} />
      </div>

      {/* Grade breakdown + absent list */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

        {/* Grade breakdown */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-50">
            <h2 className="text-sm font-semibold text-gray-700">Attendance by Grade</h2>
          </div>
          <div className="p-4">
            {loading && <div className="h-24 flex items-center justify-center text-gray-400 text-sm animate-pulse">Loading…</div>}
            {!loading && gradeBreakdown.length === 0 && (
              <p className="text-sm text-gray-400 text-center py-8">No grade data available</p>
            )}
            {!loading && gradeBreakdown.map(g => (
              <GradeRow key={g.grade} {...g} />
            ))}
          </div>
        </div>

        {/* Attendance follow-up list */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-50 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-gray-700">
              Learners Without a Mark ({absentList.length})
            </h2>
            <div className="relative flex-1 max-w-[180px]">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                value={absentSearch}
                onChange={e => setAbsentSearch(e.target.value)}
                placeholder="Search…"
                className="w-full pl-7 pr-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-400"
              />
            </div>
          </div>
          <div className="divide-y divide-gray-50 max-h-72 overflow-y-auto">
            {loading && <div className="p-6 text-center text-gray-400 text-sm animate-pulse">Loading…</div>}
            {!loading && filteredAbsent.length === 0 && (
              <div className="p-8 text-center">
                {absentList.length === 0
                  ? <><CheckCircle2 className="mx-auto text-emerald-400 mb-2" size={28} /><p className="text-sm font-medium text-gray-600">All learners have an attendance mark</p></>
                  : <p className="text-sm text-gray-400">No results match "{absentSearch}"</p>
                }
              </div>
            )}
            {!loading && filteredAbsent.map(l => (
              <div key={l.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-gray-50/50">
                <div className="w-7 h-7 bg-red-100 text-red-500 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">
                  {l.firstName?.[0]}{l.lastName?.[0]}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900 truncate">
                    {l.firstName} {l.lastName}
                  </p>
                  <p className="text-xs text-gray-400">
                    {l.admissionNumber} · {l.grade}{l.stream ? ' ' + l.stream : ''}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default PresenceDashboard;
