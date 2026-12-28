import React, { useCallback, useMemo, useRef, useState } from 'react';
import { X, Upload, FileSpreadsheet, Loader2, Info, AlertTriangle, CheckCircle2, ArrowRight } from 'lucide-react';
import { API_BASE_URL } from '../../../services/api/index';
import useAcademicPeriod from '../hooks/useAcademicPeriod';
import { getAuthItem } from '../../../utils/authStorage';

/**
 * BalanceImportModal
 *
 * Imports opening balances (a "Fee Balances" sheet: Adm No + Balance/Billed/Paid)
 * via POST /bulk/fees/preview-balances → POST /bulk/fees/upload-balances.
 *
 * This is deliberately NOT the payments importer. A balances sheet has no
 * Amount/Date/Reference columns, so posting it to /upload-payments dropped every
 * row in the pre-filter and reported "Nothing was imported — 0 failed, 0 skipped"
 * (Zawadi, Term 3 2026: 110 learners / 568,050 KES). The balance importer reads
 * the columns leniently, writes a source-period history row (archived) plus a
 * target-period B/F placeholder, and refuses a source period inside the target
 * year (which double-counted the debt).
 *
 * Flow: pick file → Preview (dry read, nothing written) → confirm mapping and
 * counts → Import → per-row progress → summary.
 */

const TERM_OPTIONS = [
  { value: 'TERM_1', label: 'Term 1' },
  { value: 'TERM_2', label: 'Term 2' },
  { value: 'TERM_3', label: 'Term 3' },
];

const termLabel = (term, year) => `${String(term || '').replace('_', ' ')} ${year}`;

const formatKes = (value) => {
  const n = Number(value || 0);
  return `KES ${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
};

/** The period immediately before term/year — same mapping the server uses. */
const previousPeriod = (term, academicYear) => {
  const order = ['TERM_1', 'TERM_2', 'TERM_3'];
  const idx = order.indexOf(term);
  if (idx <= 0) return { term: 'TERM_3', academicYear: Number(academicYear) - 1 };
  return { term: order[idx - 1], academicYear: Number(academicYear) };
};

const BalanceImportModal = ({ isOpen, onClose, onComplete }) => {
  const { term, academicYear, setTerm, setAcademicYear } = useAcademicPeriod();
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(null);
  const [results, setResults] = useState(null);
  const abortRef = useRef(null);

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    const years = new Set([current - 2, current - 1, current, current + 1, current + 2]);
    years.add(Number(academicYear));
    return Array.from(years).sort((a, b) => b - a);
  }, [academicYear]);

  const sourcePeriod = useMemo(
    () => previousPeriod(term, academicYear),
    [term, academicYear]
  );

  const resetAll = useCallback(() => {
    setFile(null);
    setError('');
    setPreview(null);
    setPreviewing(false);
    setImporting(false);
    setProgress(null);
    setResults(null);
    abortRef.current = null;
  }, []);

  const handleClose = () => {
    if (importing) {
      if (!window.confirm('Import is in progress. Stop it?')) return;
      abortRef.current?.abort();
    }
    resetAll();
    onClose();
  };

  if (!isOpen) return null;

  const authHeaders = () => ({ Authorization: `Bearer ${getAuthItem('token')}` });

  const handleFileChange = (e) => {
    const selected = e.target.files[0];
    if (selected && (selected.name.endsWith('.xlsx') || selected.name.endsWith('.csv'))) {
      setFile(selected);
      setError('');
      setPreview(null);
    } else {
      setFile(null);
      setPreview(null);
      setError('Please select a valid .xlsx or .csv file');
    }
  };

  // ── Preview: read-only inspection, writes nothing ─────────────────────────
  const handlePreview = async () => {
    if (!file) {
      setError('Please select a file first.');
      return;
    }
    setPreviewing(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`${API_BASE_URL || ''}/bulk/fees/preview-balances`, {
        method: 'POST',
        headers: authHeaders(),
        body: form,
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.success) {
        throw new Error(payload.error || `Preview failed with status ${res.status}`);
      }
      setPreview(payload.data);
    } catch (err) {
      console.error('Balance Preview Error:', err);
      setError(err.message || 'Could not read the spreadsheet.');
    } finally {
      setPreviewing(false);
    }
  };

  // ── Import: dry run first, then the real write ────────────────────────────
  const handleImport = async () => {
    if (!file) return;
    setImporting(true);
    setError('');
    setResults(null);
    setProgress({ percent: 0, current: 0, total: 0, message: 'Starting import...' });

    const form = new FormData();
    form.append('file', file);
    form.append('academicYear', String(academicYear));
    form.append('term', term);
    form.append('sourceAcademicYear', String(sourcePeriod.academicYear));
    form.append('sourceTerm', sourcePeriod.term);
    form.append('writeSourcePeriod', 'true');

    try {
      abortRef.current = new AbortController();
      const res = await fetch(`${API_BASE_URL || ''}/bulk/fees/upload-balances`, {
        method: 'POST',
        headers: authHeaders(),
        body: form,
        signal: abortRef.current.signal,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Import failed with status ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamErrored = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          let data;
          try {
            data = JSON.parse(line);
          } catch {
            continue;
          }
          if (data.type === 'start') {
            setProgress((p) => ({ ...p, total: data.total, message: 'Processing started...' }));
          } else if (data.type === 'progress') {
            setProgress((p) => ({
              ...p,
              current: data.current,
              total: data.total,
              percent: data.percent,
              message: `Importing row ${data.current} of ${data.total}`,
            }));
          } else if (data.type === 'complete') {
            setResults(data);
            setProgress(null);
            setImporting(false);
          } else if (data.type === 'error') {
            streamErrored = true;
            setError(data.error || data.details || 'The import could not be completed.');
            setImporting(false);
            setProgress(null);
          }
        }
        if (streamErrored) break;
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error('Balance Import Error:', err);
      setError(err.message || 'An error occurred during the import.');
      setImporting(false);
      setProgress(null);
    }
  };

  const summary = results?.summary || {};
  const wroteNothing = !summary.created && !summary.updated;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4 animate-fade-in">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden animate-slide-up max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="bg-gradient-to-r from-emerald-700 to-emerald-900 px-5 py-3 flex justify-between items-center text-white">
          <div className="flex items-center gap-2">
            <Upload size={20} className="text-emerald-100" />
            <h2 className="text-lg font-medium">Import Opening Balances</h2>
          </div>
          <button onClick={handleClose} className="hover:bg-white/20 p-1.5 rounded-lg transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!results ? (
            <>
              {/* Target period */}
              <div>
                <p className="text-[11px] font-medium text-gray-500 uppercase tracking-tight mb-1.5">
                  Import balances into
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-sm font-semibold text-gray-700 outline-none"
                  >
                    {yearOptions.map((year) => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                  <select
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 text-sm font-semibold text-gray-700 outline-none"
                  >
                    {TERM_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <p className="mt-1.5 text-[11px] text-gray-500">
                  Reported in {termLabel(sourcePeriod.term, sourcePeriod.academicYear)} → carried forward into{' '}
                  {termLabel(term, academicYear)}.
                </p>
              </div>

              {/* File picker */}
              <div className="relative border border-dashed border-emerald-300 bg-emerald-50/50 rounded-lg p-5 hover:bg-emerald-50 transition-colors text-center cursor-pointer">
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleFileChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <FileSpreadsheet className="mx-auto text-emerald-600 mb-2" size={32} />
                {file ? (
                  <p className="text-sm font-medium text-emerald-900">{file.name}</p>
                ) : (
                  <p className="text-sm font-medium text-emerald-900">Click to choose a Fee Balances .xlsx/.csv</p>
                )}
              </div>

              {/* Requirement guide */}
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                <div className="flex items-center gap-1.5 mb-2">
                  <Info size={14} className="text-emerald-600" />
                  <p className="text-[11px] font-medium text-gray-700 uppercase tracking-tight">Columns</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['Adm No.', 'Balance', 'Billed', 'Paid'].map((col) => (
                    <span key={col} className="px-1.5 py-0.5 bg-white border border-gray-200 rounded text-[10px] font-medium text-gray-600 shadow-sm">{col}</span>
                  ))}
                </div>
                <p className="mt-2 text-[10px] text-gray-500">
                  Header spelling is flexible (Adm No. / Admission No; Balance / Outstanding). Only the
                  admission number and a balance are required — Billed and Paid are optional.
                </p>
              </div>

              {error && (
                <div className="bg-red-50 text-red-600 text-xs font-medium p-2.5 rounded-lg flex items-start gap-2 border border-red-100">
                  <AlertTriangle size={14} className="text-red-500 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Preview result */}
              {preview && (
                <div className="rounded-lg border border-emerald-100 bg-emerald-50/60 p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-emerald-800">
                    <CheckCircle2 size={14} />
                    <p className="text-xs font-semibold">File read — nothing written yet</p>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-gray-700">
                    <span>Detected columns</span>
                    <span className="font-medium text-right">
                      {preview.detectedColumns?.admNo || '—'} / {preview.detectedColumns?.balance || preview.detectedColumns?.billed || '—'}
                    </span>
                    <span>Rows in file</span>
                    <span className="font-medium text-right">{preview.rawRowCount}</span>
                    <span>Usable rows</span>
                    <span className="font-medium text-right">{preview.usableRowCount}</span>
                    <span>Matched learners</span>
                    <span className="font-medium text-right text-emerald-700">{preview.matchedLearnerCount}</span>
                    <span>Unmatched</span>
                    <span className={`font-medium text-right ${preview.unmatchedCount ? 'text-amber-700' : 'text-gray-500'}`}>
                      {preview.unmatchedCount}
                    </span>
                    <span className="pt-1 border-t border-emerald-100">Total balance</span>
                    <span className="pt-1 border-t border-emerald-100 font-semibold text-right">
                      {formatKes(preview.totals?.balance)}
                    </span>
                  </div>
                  {preview.unmatchedCount > 0 && (
                    <p className="text-[10px] text-amber-700">
                      Unmatched admission numbers (first 10): {(preview.unmatchedSample || []).join(', ')}
                    </p>
                  )}
                </div>
              )}

              {/* Progress */}
              {importing && progress && (
                <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-lg">
                  <div className="flex justify-between items-end mb-2">
                    <p className="text-[11px] font-medium text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Loader2 size={12} className="animate-spin" />
                      {progress.message || 'Importing...'}
                    </p>
                    <p className="text-lg font-semibold text-emerald-700 tabular-nums leading-none">
                      {progress.percent}%
                    </p>
                  </div>
                  <div className="w-full bg-emerald-200 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-emerald-600 h-full rounded-full transition-all duration-300 ease-out"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Results */
            <div className="space-y-4">
              <div className={`p-4 rounded-lg border flex items-center gap-3 ${
                wroteNothing ? 'bg-amber-50 border-amber-100' : 'bg-green-50 border-green-100'
              }`}>
                <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                  wroteNothing ? 'bg-amber-100 text-amber-600' : 'bg-green-100 text-green-600'
                }`}>
                  {wroteNothing ? <AlertTriangle size={20} /> : <CheckCircle2 size={20} />}
                </div>
                <div>
                  <h3 className={`text-sm font-medium ${wroteNothing ? 'text-amber-900' : 'text-green-900'}`}>
                    {wroteNothing ? 'Nothing was imported' : 'Import Complete'}
                  </h3>
                  <p className={`text-xs font-medium ${wroteNothing ? 'text-amber-700' : 'text-green-700'}`}>
                    {wroteNothing
                      ? `No balances were written. ${summary.failed || 0} failed, ${summary.skipped || 0} skipped of ${summary.totalRows || 0} row(s).`
                      : `${summary.created || 0} created, ${summary.updated || 0} updated across ${summary.totalRows || 0} row(s).`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {[
                  ['Rows', summary.totalRows || 0, 'text-gray-800'],
                  ['Created', summary.created || 0, 'text-emerald-700'],
                  ['Updated', summary.updated || 0, 'text-blue-700'],
                  ['Failed', summary.failed || 0, 'text-red-700'],
                ].map(([label, value, tone]) => (
                  <div key={label} className="p-2.5 bg-gray-50 rounded-lg border border-gray-100 text-center">
                    <p className="text-[10px] font-medium text-gray-500 uppercase">{label}</p>
                    <p className={`text-base font-semibold ${tone}`}>{value}</p>
                  </div>
                ))}
              </div>

              {results.targetPeriod && (
                <p className="text-[11px] text-gray-600">
                  Written into {termLabel(results.targetPeriod.term, results.targetPeriod.academicYear)}
                  {results.sourcePeriod ? ` (source history: ${termLabel(results.sourcePeriod.term, results.sourcePeriod.academicYear)})` : ''}.
                </p>
              )}

              {results.errors?.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-medium text-red-800 flex items-center gap-1.5">
                    <X size={14} className="p-0.5 bg-red-200 rounded-full" />
                    Row Detail ({results.errors.length}{results.errors.length === 50 ? '+' : ''})
                  </h4>
                  <div className="bg-red-50 p-3 rounded-lg border border-red-100 max-h-40 overflow-y-auto">
                    <ul className="text-[11px] text-red-700 space-y-1 list-disc pl-4 font-medium">
                      {results.errors.map((e, idx) => (
                        <li key={idx}>
                          {e.row ? `Row ${e.row}: ` : ''}{e.error} {e.admNo ? `(Adm: ${e.admNo})` : ''}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="flex gap-3 pt-2">
            {!results ? (
              <>
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex-1 py-2 px-4 rounded-lg text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  Cancel
                </button>
                {preview ? (
                  <button
                    type="button"
                    onClick={handleImport}
                    disabled={importing || !preview.usableRowCount}
                    className="flex-[2] py-2 px-4 rounded-lg text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2 transition-all"
                  >
                    {importing && <Loader2 className="animate-spin" size={16} />}
                    <span>{importing ? 'Importing...' : `Import ${preview.usableRowCount} balance(s)`}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePreview}
                    disabled={!file || previewing}
                    className="flex-[2] py-2 px-4 rounded-lg text-sm font-medium text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2 transition-all"
                  >
                    {previewing ? <Loader2 className="animate-spin" size={16} /> : <ArrowRight size={16} />}
                    <span>{previewing ? 'Reading...' : 'Preview file'}</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onComplete?.();
                  resetAll();
                  onClose();
                }}
                className="w-full py-2.5 rounded-lg text-sm font-medium text-white bg-gray-900 hover:bg-black transition-all"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default BalanceImportModal;
