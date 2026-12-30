import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { attendanceAPI, dashboardAPI, feeAPI, hrAPI, schemeOfWorkAPI, userAPI, transportAPI } from '../../../services/api';

const name = (learner) => [learner?.firstName, learner?.lastName].filter(Boolean).join(' ') || '—';
const money = (value) => 'KES ' + Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
const date = (value) => value ? new Date(value).toLocaleDateString() : '—';
const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

const views = {
  overdue: {
    title: 'Overdue invoices',
    columns: ['Invoice', 'Student', 'Due date', 'Balance'],
    load: async () => {
      const response = await feeAPI.getAllInvoices({ overdue: 'true', limit: 'all' });
      return (response.data || []).map(r => [r.invoiceNumber, name(r.learner), date(r.dueDate), money(r.balance)]);
    },
  },
  attendance: {
    title: 'Attendance records',
    columns: ['Student', 'Grade', 'Class', 'Status'],
    load: async (day, status) => {
      const response = await attendanceAPI.getRecords({ date: day, status, activeOnly: 'true' });
      return (response.data || []).map(r => [name(r.learner), r.learner?.grade, r.class?.name, r.status]);
    },
  },
  staff: {
    title: 'Active staff',
    columns: ['Staff ID', 'Name', 'Role', 'Status'],
    load: async () => {
      const response = await hrAPI.getStaffDirectory();
      return (response.data || []).filter(r => r.status === 'ACTIVE').map(r => [r.staffId, name(r), r.role, r.status]);
    },
  },
  requests: {
    title: 'Recent leave requests',
    columns: ['Staff member', 'Leave type', 'Requested', 'Status'],
    load: async () => {
      const now = new Date();
      const response = await hrAPI.getDashboardStats({ month: now.getMonth() + 1, year: now.getFullYear() });
      return (response.data?.recentRequests || []).map(r => [name(r.user), r.leaveType?.name, date(r.createdAt), r.status]);
    },
  },
  payroll: {
    title: 'Current month payroll',
    columns: ['Staff member', 'Status', 'Net pay'],
    load: async () => {
      const now = new Date();
      const response = await hrAPI.getPayrollRecords({ month: now.getMonth() + 1, year: now.getFullYear() });
      return (response.data || []).map(r => [name(r.user), r.status, money(r.netSalary)]);
    },
  },
  payrollDraft: {
    title: 'Draft payroll records',
    columns: ['Staff member', 'Status', 'Net pay'],
    load: async () => {
      const now = new Date();
      const response = await hrAPI.getPayrollRecords({ month: now.getMonth() + 1, year: now.getFullYear() });
      return (response.data || []).filter(r => r.status === 'DRAFT').map(r => [name(r.user), r.status, money(r.netSalary)]);
    },
  },
  payrollGenerated: {
    title: 'Confirmed payroll awaiting payment',
    columns: ['Staff member', 'Status', 'Net pay'],
    load: async () => {
      const now = new Date();
      const response = await hrAPI.getPayrollRecords({ month: now.getMonth() + 1, year: now.getFullYear() });
      return (response.data || []).filter(r => r.status === 'GENERATED').map(r => [name(r.user), r.status, money(r.netSalary)]);
    },
  },
  schemes: {
    title: 'Schemes awaiting review',
    columns: ['Scheme', 'Grade', 'Learning area', 'Status'],
    load: async () => {
      const metrics = await dashboardAPI.getAdminMetrics('term');
      const response = await schemeOfWorkAPI.getAll({ status: 'SUBMITTED', academicYear: metrics.data?.planner?.academicYear });
      return (response.data || []).map(r => [r.title || name(r.teacher), r.grade, r.learningArea, r.status]);
    },
  },
  clashes: {
    title: 'Calendar clashes',
    columns: ['Event', 'Overlapping event', 'Date'],
    load: async () => {
      const response = await dashboardAPI.getAdminMetrics('term', { preview: 'clashes' });
      return (response.data?.planner?.clashes?.items || []).map(r => [r.a, r.b, date(r.date)]);
    },
  },
  teachers: {
    title: 'Active teaching staff',
    columns: ['Name', 'Email', 'Status'],
    load: async () => {
      const rows = [];
      let page = 1;
      let total = Infinity;
      while (rows.length < total) {
        const response = await userAPI.getByRole('TEACHER', { page, limit: 100 });
        const batch = response.data || [];
        rows.push(...batch);
        total = response.pagination?.total ?? rows.length;
        if (!batch.length) break;
        page += 1;
      }
      return rows.filter(r => r.status === 'ACTIVE').map(r => [name(r), r.email, r.status]);
    },
  },
  assignments: {
    title: 'Transport assignments',
    columns: ['Passenger', 'Route', 'Type', 'Status'],
    load: async () => {
      const routes = await transportAPI.getRoutes();
      const responses = await Promise.all((routes.data || []).map(r => transportAPI.getAssignments(r.id)));
      return responses.flatMap(r => r.data || []).map(r => [r.passenger ? name(r.passenger) : r.passengerId, r.route?.name, r.passengerType, r.status]);
    },
  },
  expected: {
    title: 'Fee totals by grade',
    columns: ['Grade', 'Expected', 'Collected', 'Balance'],
    load: async () => {
      const response = await dashboardAPI.getAdminMetrics('term');
      return (response.data?.financials?.streamBreakdown || []).map(r => [r.name, money(r.target), money(r.collected), money(r.bal)]);
    },
  },
  collected: {
    title: 'Collected fees by grade',
    columns: ['Grade', 'Collected', 'Expected', 'Balance'],
    load: async () => {
      const response = await dashboardAPI.getAdminMetrics('term');
      return (response.data?.financials?.streamBreakdown || []).map(r => [r.name, money(r.collected), money(r.target), money(r.bal)]);
    },
  },
  unassessed: {
    title: 'Unassessed students',
    columns: ['Admission no.', 'Student', 'Grade', 'Stream'],
    load: async () => {
      const response = await dashboardAPI.getAdminMetrics('term', { preview: 'unassessed' });
      return (response.data?.unassessedLearners || []).map(r => [r.admissionNumber, name(r), r.grade, r.stream]);
    },
  },
  risk: {
    title: 'Students requiring support',
    columns: ['Student', 'Grade', 'Stream', 'Risk factors'],
    load: async () => {
      const response = await dashboardAPI.getAdminMetrics('term', { preview: 'risk' });
      return (response.data?.atRiskLearners || []).map(r => [r.name, r.grade, r.stream, (r.riskFactors || []).join(', ')]);
    },
  },
  coverage: {
    title: 'Assessment coverage',
    columns: ['Grade', 'Students', 'Assessed', 'Unassessed'],
    load: async () => {
      const response = await dashboardAPI.getAdminMetrics('term');
      return (response.data?.unAssessedBreakdown || []).map(r => [r.grade, r.total, r.assessed, r.unAssessed]);
    },
  },
};

export default function DashboardListPreview({ view, onBack }) {
  const config = views[view];
  const [day, setDay] = useState(today);
  const [status, setStatus] = useState('PRESENT');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [state, setState] = useState('loading');

  useEffect(() => {
    if (!config) return undefined;
    let cancelled = false;
    setState('loading');
    setPage(1);
    config.load(day, status).then(data => {
      if (!cancelled) { setRows(data); setState('ready'); }
    }).catch(() => {
      if (!cancelled) { setRows([]); setState('error'); }
    });
    return () => { cancelled = true; };
  }, [config, day, status]);

  const filtered = useMemo(() => rows.filter(row => row.some(value => String(value ?? '').toLowerCase().includes(search.trim().toLowerCase()))), [rows, search]);
  if (!config) return null;
  const pages = Math.max(1, Math.ceil(filtered.length / 25));
  const visible = filtered.slice((page - 1) * 25, page * 25);
  return <section className="space-y-5">
    <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft size={16} /> Back to dashboard</button>
    <header><h1 className="text-2xl font-semibold text-slate-900">{config.title}</h1><p className="mt-1 text-sm text-slate-600">{filtered.length} matching rows</p></header>
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2"><Search size={16} /><input aria-label="Search records" placeholder="Search records" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} className="outline-none" /></label>
      {view === 'attendance' && <>
        <input aria-label="Attendance date" type="date" value={day} onChange={e => setDay(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2" />
        <select aria-label="Attendance status" value={status} onChange={e => setStatus(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
          {['PRESENT', 'ABSENT', 'LATE'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>
      </>}
    </div>
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>{config.columns.map(c => <th key={c} className="px-4 py-3">{c}</th>)}</tr></thead>
        <tbody>{state !== 'ready' || !visible.length ? <tr><td colSpan={config.columns.length} className="px-4 py-6 text-slate-600">{state === 'loading' ? 'Loading records…' : state === 'error' ? 'Could not load records. Please try again.' : 'No matching records.'}</td></tr> : visible.map((row, i) => <tr key={i} className="border-t border-slate-100">{row.map((v, j) => <td key={j} className="px-4 py-3">{v ?? '—'}</td>)}</tr>)}</tbody>
      </table>
    </div>
    <div className="flex items-center gap-3 text-sm"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={16} /> Previous</button><span>Page {page} of {pages}</span><button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next <ChevronRight size={16} /></button></div>
  </section>;
}
