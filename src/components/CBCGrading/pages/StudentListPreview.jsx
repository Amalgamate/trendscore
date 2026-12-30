import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { learnerAPI } from '../../../services/api';

export const STUDENT_PREVIEWS = {
  active: { title: 'Active Students', status: 'ACTIVE' },
  boys: { title: 'Boys', status: 'ACTIVE', gender: 'MALE' },
  girls: { title: 'Girls', status: 'ACTIVE', gender: 'FEMALE' },
  inactive: { title: 'Inactive Students', status: 'INACTIVE' },
};

export default function StudentListPreview({ segment, filters = {}, onBack }) {
  const preview = STUDENT_PREVIEWS[segment];
  const [search, setSearch] = useState(filters.search || '');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => { setPage(1); setSearch(filters.search || ''); }, [segment, filters.search]);
  useEffect(() => {
    if (!preview) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    const timer = setTimeout(() => {
      const params = { page, limit: 50, status: preview.status };
      if (preview.gender) params.gender = preview.gender;
      if (filters.grade && filters.grade !== 'all') params.grade = filters.grade;
      if (filters.stream && filters.stream !== 'all') params.stream = filters.stream;
      const searchTerm = search.trim();
      if (searchTerm) params.search = searchTerm;
      learnerAPI.getAll(params).then((response) => {
        if (cancelled) return;
        setRows(response.data || []);
        setPagination(response.pagination || { total: 0, pages: 1 });
      }).catch(() => {
        if (!cancelled) { setRows([]); setError('Could not load students. Please try again.'); }
      }).finally(() => { if (!cancelled) setLoading(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [preview, page, search, filters.grade, filters.stream, filters.search]);

  if (!preview) return null;
  return (
    <section className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-2 text-sm text-slate-600"><ArrowLeft size={16} /> Back to students</button>
      <header><h1 className="text-2xl font-semibold text-slate-900">{preview.title}</h1><p className="text-sm text-slate-600">{pagination.total} students</p></header>
      <label className="flex max-w-md items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2"><Search size={16} /><input aria-label="Search students" placeholder="Search name or admission number" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} className="w-full outline-none" /></label>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-600"><tr>{['Admission no.', 'Student', 'Grade', 'Stream', 'Status'].map((label) => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead>
          <tbody>{loading || error || rows.length === 0 ? <tr><td colSpan={5} className="px-4 py-6 text-slate-600">{loading ? 'Loading students…' : error || 'No matching students.'}</td></tr> : rows.map((student) => <tr key={student.id} className="border-t border-slate-100"><td className="px-4 py-3">{student.admissionNumber || '—'}</td><td className="px-4 py-3">{[student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ')}</td><td className="px-4 py-3">{student.grade || '—'}</td><td className="px-4 py-3">{student.stream || '—'}</td><td className="px-4 py-3">{student.status || '—'}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="flex items-center gap-3 text-sm"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}><ChevronLeft size={18} /> Previous</button><span>Page {page} of {Math.max(1, pagination.pages || 1)}</span><button type="button" disabled={page >= pagination.pages || loading} onClick={() => setPage(page + 1)}>Next <ChevronRight size={18} /></button></div>
    </section>
  );
}
