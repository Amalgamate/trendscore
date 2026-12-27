import React, { useState, useRef, useMemo, useEffect } from 'react';
import { X, Upload, FileSpreadsheet, Loader2, RefreshCw, CreditCard, Download, Info, Gift, Bus, ArrowRight, CheckCircle2, AlertTriangle } from 'lucide-react';
import { API_BASE_URL } from '../../../services/api/index';
import { downloadFeeTemplate, downloadBalanceTemplate, downloadWaiverTemplate, downloadTransportTemplate } from '../../../utils/feeTemplateGenerator';
import useAcademicPeriod from '../hooks/useAcademicPeriod';
import { getAuthItem } from '../../../utils/authStorage';

const TERM_LABELS = { TERM_1: 'Term 1', TERM_2: 'Term 2', TERM_3: 'Term 3' };
const TERM_ORDER = ['TERM_1', 'TERM_2', 'TERM_3'];

const formatKes = (value) =>
  `KES ${Number(value || 0).toLocaleString('en-KE', { maximumFractionDigits: 0 })}`;

const FeeImportModal = ({ isOpen, onClose, onComplete }) => {
  const [importMode, setImportMode] = useState('balances'); // 'balances', 'payments', 'waivers', 'transport'
  const [file, setFile] = useState(null);
  // Imports are posted against the school's active term — the period the fee
  // run is operating in — not against whatever month the browser is in.
  const {
    term,
    academicYear,
    setTerm,
    setAcademicYear,
  } = useAcademicPeriod();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState(null);
  const [progress, setProgress] = useState(null); // { current, total, percent, message }
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const abortControllerRef = useRef(null);

  // The period the reported figures came FROM. Defaults to the close of the
  // previous academic year — a school migrating off another system hands us its
  // closing balances, which belong to last year, not to an earlier term of the
  // year we are opening. Deriving this as `previousPeriod(target)` silently
  // produced Term 2 2027 as the "history" when the target was Term 3 2027, so
  // the same balance was recorded twice inside one year.
  const [sourceYear, setSourceYear] = useState(Number(academicYear) - 1);
  const [sourceTerm, setSourceTerm] = useState('TERM_3');

  const sourcePeriod = useMemo(
    () => ({ term: sourceTerm, academicYear: Number(sourceYear) }),
    [sourceTerm, sourceYear],
  );

  // Keep the source year in step when the target year changes, unless the user
  // has deliberately picked something else.
  useEffect(() => {
    setSourceYear(Number(academicYear) - 1);
  }, [academicYear]);

  const sourceNotBeforeTarget = useMemo(
    () =>
      Number(sourcePeriod.academicYear) > Number(academicYear) ||
      (Number(sourcePeriod.academicYear) === Number(academicYear) &&
        TERM_ORDER.indexOf(sourcePeriod.term) >= TERM_ORDER.indexOf(term)),
    [sourcePeriod, academicYear, term],
  );

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    const years = new Set([current - 2, current - 1, current, current + 1, current + 2]);
    years.add(Number(academicYear));
    return Array.from(years).sort((a, b) => b - a);
  }, [academicYear]);

  const resetResults = () => {
    setResults(null);
    setPreview(null);
    setError('');
  };

  const handleCancelImport = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setLoading(false);
    setProgress(null);
    setError('Import cancelled by user');
  };

  const handleCloseTrigger = () => {
    if (loading) {
      if (window.confirm('Import is in progress. Are you sure you want to stop it?')) {
        handleCancelImport();
        onClose();
      }
    } else {
      onClose();
    }
  };

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const selected = e.target.files[0];
    if (selected && (selected.name.endsWith('.xlsx') || selected.name.endsWith('.csv'))) {
      setFile(selected);
      setPreview(null);
      setError('');
    } else {
      setFile(null);
      setPreview(null);
      setError('Please select a valid .xlsx or .csv file');
    }
  };

  /** Read the file without writing anything, so the operator can confirm the column mapping. */
  const handlePreview = async () => {
    if (!file) {
      setError('Please select a file first.');
      return;
    }
    setPreviewLoading(true);
    setError('');
    try {
      const baseUrl = API_BASE_URL || '';
      const formData = new FormData();
      formData.append('file', file);
      const response = await fetch(`${baseUrl}/bulk/fees/preview-balances`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getAuthItem('token')}` },
        body: formData,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || `Preview failed with status ${response.status}`);
      }
      setPreview(payload.data);
    } catch (err) {
      console.error('Preview Error:', err);
      setError(err.message || 'Could not read the spreadsheet.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleUpload = async () => {
    if (!file) {
      setError('Please select a file first.');
      return;
    }

    if (importMode === 'balances' && sourceNotBeforeTarget) {
      setError(
        `The balances are dated ${TERM_LABELS[sourcePeriod.term]} ${sourcePeriod.academicYear}, ` +
          `which is not before ${TERM_LABELS[term]} ${academicYear}. Importing within the same ` +
          'period records the same debt twice — choose the closing period from the previous year.',
      );
      return;
    }

    setLoading(true);
    setError('');
    setResults(null);
    setProgress({ percent: 0, current: 0, total: 0, message: 'Preparing upload...' });

    const formData = new FormData();
    formData.append('file', file);
    formData.append('academicYear', academicYear);
    formData.append('term', term);

    try {
      const baseUrl = API_BASE_URL || '';
      let endpoint = '/bulk/fees/upload-balances';
      if (importMode === 'payments') {
        endpoint = '/bulk/fees/upload-payments';
      } else if (importMode === 'waivers') {
        endpoint = '/bulk/fees/upload-waivers';
      } else if (importMode === 'transport') {
        endpoint = '/bulk/fees/upload-transport';
      }

      if (importMode === 'balances') {
        formData.append('sourceAcademicYear', String(sourcePeriod.academicYear));
        formData.append('sourceTerm', sourcePeriod.term);
        formData.append('writeSourcePeriod', 'true');
      }

      // Initialize AbortController
      abortControllerRef.current = new AbortController();

      // We use native fetch for streaming
      const response = await fetch(`${baseUrl}${endpoint}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${getAuthItem('token')}` // Ensure auth header if needed
        },
        body: formData,
        signal: abortControllerRef.current.signal
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || `Upload failed with status ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let streamErrored = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop(); // Keep last partial line

        for (const line of lines) {
          if (!line.trim()) continue;
          let data;
          try {
            data = JSON.parse(line);
          } catch (parseErr) {
            console.warn('Failed to parse stream chunk:', line, parseErr);
            continue;
          }
          if (data.type === 'info') {
            setProgress(prev => ({ ...prev, message: data.message }));
          } else if (data.type === 'start') {
            setProgress(prev => ({ ...prev, total: data.total, message: 'Processing started...' }));
          } else if (data.type === 'progress') {
            setProgress(prev => ({
              ...prev,
              current: data.current,
              total: data.total,
              percent: data.percent,
              message: `Importing student ${data.current} of ${data.total}`
            }));
          } else if (data.type === 'complete') {
            setResults(data);
            setProgress(null);
            setLoading(false);
          } else if (data.type === 'error') {
            // A server-side abort (missing fee structure, no admission column) arrives
            // mid-stream, so surface it as an error instead of letting the dialog sit.
            streamErrored = true;
            setError(data.error || data.details || 'The import could not be completed.');
            setLoading(false);
            setProgress(null);
          }
        }
        if (streamErrored) break;
      }

      if (streamErrored) {
        abortControllerRef.current = null;
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      console.error('Upload Error:', err);
      setError(err.message || 'An error occurred during upload.');
      setLoading(false);
      setProgress(null);
    }
  };

  const showPeriodControls = importMode === 'balances';

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4 animate-fade-in">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="bg-gradient-to-r from-blue-700 to-blue-900 px-5 py-3 flex justify-between items-center text-white">
          <div className="flex items-center gap-2">
            <Upload size={20} className="text-blue-100" />
            <h2 className="text-lg font-medium">Import Records</h2>
          </div>
          <button onClick={handleCloseTrigger} className="hover:bg-white/20 p-1.5 rounded-lg transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!results ? (
            <>
              {/* Import Mode Selection - Tabs */}
              <div className="bg-gray-100 p-1 rounded-lg flex gap-1">
                <button
                  onClick={() => { setImportMode('balances'); resetResults(); }}
                  className={`flex-1 py-1.5 text-[13px] font-medium rounded-md flex items-center justify-center gap-1.5 transition-all ${
                    importMode === 'balances' ? 'bg-white shadow-sm text-blue-700' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <RefreshCw size={14} /> Balances
                </button>
                <button
                  onClick={() => { setImportMode('payments'); resetResults(); }}
                  className={`flex-1 py-1.5 text-[13px] font-medium rounded-md flex items-center justify-center gap-1.5 transition-all ${
                    importMode === 'payments' ? 'bg-white shadow-sm text-green-700' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <CreditCard size={14} /> Payments
                </button>
                <button
                  onClick={() => { setImportMode('waivers'); resetResults(); }}
                  className={`flex-1 py-1.5 text-[13px] font-medium rounded-md flex items-center justify-center gap-1.5 transition-all ${
                    importMode === 'waivers' ? 'bg-white shadow-sm text-teal-700' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <Gift size={14} /> Waivers
                </button>
                <button
                  onClick={() => { setImportMode('transport'); resetResults(); }}
                  className={`flex-1 py-1.5 text-[13px] font-medium rounded-md flex items-center justify-center gap-1.5 transition-all ${
                    importMode === 'transport' ? 'bg-white shadow-sm text-orange-700' : 'text-gray-500 hover:text-gray-700'
                  }`}
                >
                  <Bus size={14} /> Transport
                </button>
              </div>

              {/* Term & Year Selection */}
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={academicYear}
                  onChange={(e) => { setAcademicYear(Number(e.target.value)); setPreview(null); }}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-sm font-semibold text-gray-700 outline-none"
                >
                  {yearOptions.map((year) => (
                    <option key={year} value={year}>{year}</option>
                  ))}
                </select>
                <select
                  value={term}
                  onChange={(e) => { setTerm(e.target.value); setPreview(null); }}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-sm font-semibold text-gray-700 outline-none"
                >
                  <option value="TERM_1">Term 1</option>
                  <option value="TERM_2">Term 2</option>
                  <option value="TERM_3">Term 3</option>
                </select>
              </div>

              {/* Period mapping — only meaningful for opening balances */}
              {showPeriodControls && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                  <div className="flex items-center gap-1.5 mb-1.5">
                    <ArrowRight size={14} className="text-blue-600" />
                    <p className="text-[11px] font-medium text-blue-900 uppercase tracking-tight">Period Mapping</p>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-semibold text-blue-900">
                    <select
                      value={sourceTerm}
                      onChange={(e) => setSourceTerm(e.target.value)}
                      className="px-2 py-1 bg-white rounded border border-blue-200 font-semibold"
                    >
                      <option value="TERM_1">Term 1</option>
                      <option value="TERM_2">Term 2</option>
                      <option value="TERM_3">Term 3</option>
                    </select>
                    <select
                      value={sourceYear}
                      onChange={(e) => setSourceYear(Number(e.target.value))}
                      className="px-2 py-1 bg-white rounded border border-blue-200 font-semibold"
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                    <ArrowRight size={14} className="text-blue-500" />
                    <span className="px-2 py-1 bg-blue-600 text-white rounded">
                      {TERM_LABELS[term]} {academicYear}
                    </span>
                  </div>
                  {sourceNotBeforeTarget && (
                    <p className="mt-2 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded px-2 py-1.5">
                      The source period must come before {TERM_LABELS[term]} {academicYear}. Balances
                      from a previous system belong to an earlier year — importing inside the same
                      year records the same debt twice.
                    </p>
                  )}
                  <p className="mt-2 text-[11px] text-blue-800 leading-snug">
                    The spreadsheet's Billed / Paid / Balance are recorded as{' '}
                    <span className="font-semibold">{TERM_LABELS[sourcePeriod.term]} {sourcePeriod.academicYear}</span> history,
                    and each learner's closing balance is carried into{' '}
                    <span className="font-semibold">{TERM_LABELS[term]} {academicYear}</span> as an opening balance (B/F only).
                    Nothing is billed for {TERM_LABELS[term]} {academicYear} yet — the term fee is added when you run
                    <span className="font-semibold"> Bulk Invoice</span>.
                  </p>
                </div>
              )}

              {/* File Upload Area */}
              <div className="relative border border-dashed border-blue-300 bg-blue-50/50 rounded-lg p-5 hover:bg-blue-50 transition-colors text-center cursor-pointer group">
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handleFileChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                />
                <FileSpreadsheet className="mx-auto text-blue-500 mb-2 transition-colors" size={32} />
                {file ? (
                  <p className="text-sm font-medium text-blue-900">{file.name}</p>
                ) : (
                  <>
                    <p className="text-sm font-medium text-blue-900">Click or drag .xlsx/.csv</p>
                    <div className="mt-3 flex justify-center">
                      <button
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-blue-200 rounded-md shadow-sm text-[11px] font-medium text-blue-700 hover:bg-blue-50 cursor-pointer relative z-20"
                        onClick={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          if (importMode === 'balances') downloadBalanceTemplate();
                          else if (importMode === 'waivers') downloadWaiverTemplate();
                          else if (importMode === 'transport') downloadTransportTemplate();
                          else downloadFeeTemplate();
                        }}
                      >
                        <Download size={14} /> Download Template
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Preview result */}
              {preview && (
                <div className="bg-gray-50 border border-gray-200 rounded-lg p-3 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-emerald-600" />
                    <p className="text-[11px] font-medium text-gray-700 uppercase tracking-tight">File Check</p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div>
                      <p className="text-[10px] uppercase text-gray-500">Usable Rows</p>
                      <p className="text-sm font-semibold text-gray-800">{preview.usableRowCount}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-gray-500">Matched</p>
                      <p className="text-sm font-semibold text-emerald-700">{preview.matchedLearnerCount}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-gray-500">Unmatched</p>
                      <p className={`text-sm font-semibold ${preview.unmatchedCount > 0 ? 'text-red-600' : 'text-gray-800'}`}>
                        {preview.unmatchedCount}
                      </p>
                    </div>
                  </div>
                  <div className="text-[11px] text-gray-600 border-t border-gray-200 pt-2 space-y-0.5">
                    <p><span className="text-gray-400">Header row:</span> {preview.headerRowNumber}</p>
                    <p><span className="text-gray-400">Adm No column:</span> {preview.detectedColumns?.admNo || <span className="text-red-600">not found</span>}</p>
                    <p><span className="text-gray-400">Billed / Paid / Balance:</span>{' '}
                      {preview.detectedColumns?.billed || '—'} / {preview.detectedColumns?.paid || '—'} / {preview.detectedColumns?.balance || '—'}
                    </p>
                    <p><span className="text-gray-400">Total balance:</span> {formatKes(preview.totals?.balance)}</p>
                  </div>
                  {preview.unmatchedCount > 0 && (
                    <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                      <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                      <span>
                        {preview.unmatchedCount} admission number(s) do not match a learner and will fail:{' '}
                        <span className="font-medium">{preview.unmatchedSample?.join(', ')}</span>
                        {preview.unmatchedCount > preview.unmatchedSample?.length ? ' …' : ''}
                      </span>
                    </div>
                  )}
                  {preview.inactiveLearnerCount > 0 && (
                    <div className="flex items-start gap-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
                      <AlertTriangle size={12} className="mt-0.5 shrink-0" />
                      <span>
                        {preview.inactiveLearnerCount} learner(s) are no longer on the active roll (graduated,
                        dropped out or transferred out) and will be skipped — their opening balance belongs in
                        the Inactive Balances report, not the active fee roll:{' '}
                        <span className="font-medium">{preview.inactiveLearnerSample?.join(', ')}</span>
                        {preview.inactiveLearnerCount > preview.inactiveLearnerSample?.length ? ' …' : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Requirement Guide */}
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-3">
                <div className="flex items-center gap-1.5 mb-2">
                  <Info size={14} className="text-blue-600" />
                  <p className="text-[11px] font-medium text-gray-700 uppercase tracking-tight">Required Columns</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(importMode === 'balances'
                    ? ['Adm No', 'Billed', 'Paid', 'Balance', 'Transport Billed', 'Transport Paid']
                    : importMode === 'waivers'
                    ? ['Adm No', 'Waiver', 'Date', 'Reason']
                    : importMode === 'transport'
                    ? ['Adm No', 'Charges', 'Paid', 'Bal']
                    : ['Adm No', 'Amount', 'Date', 'Reference', 'Allocation']
                  ).map(col => (
                    <span key={col} className="px-1.5 py-0.5 bg-white border border-gray-200 rounded text-[10px] font-medium text-gray-600 shadow-sm">{col}</span>
                  ))}
                </div>
              </div>

              {importMode === 'transport' && (
                <div className="bg-orange-50 border border-orange-200 rounded-lg p-3 flex gap-2">
                  <Bus size={16} className="text-orange-500 flex-shrink-0 mt-0.5" />
                  <div className="text-xs text-orange-800">
                    <p className="font-medium mb-0.5">Transport Append Mode</p>
                    <p className="font-medium text-orange-700">
                      Appends transport fees onto existing invoices. Students must already have an invoice for the selected term.
                      Only students marked as <span className="font-semibold">Transport Students</span> will be updated.
                    </p>
                  </div>
                </div>
              )}

              {error && (
                <div className="bg-red-50 text-red-600 text-xs font-medium p-2.5 rounded-lg flex items-start gap-2 border border-red-100">
                  <X size={14} className="text-red-500 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Real-time Progress Indicator */}
              {loading && progress && (
                <div className="p-4 bg-blue-50 border border-blue-100 rounded-lg">
                  <div className="flex justify-between items-end mb-2">
                    <p className="text-[11px] font-medium text-blue-800 uppercase tracking-wider flex items-center gap-1.5">
                      <Loader2 size={12} className="animate-spin" />
                      {progress.message || 'Importing...'}
                    </p>
                    <p className="text-lg font-semibold text-blue-700 tabular-nums leading-none">
                      {progress.percent}%
                    </p>
                  </div>

                  <div className="w-full bg-blue-200 rounded-full h-2 overflow-hidden">
                    <div
                      className="bg-blue-600 h-full rounded-full transition-all duration-300 ease-out"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                </div>
              )}

            </>
          ) : (
            /* Results Screen */
            <div className="space-y-4">
              {(() => {
                const summary = results.summary || {};
                const wrote = (summary.created || 0) + (summary.updated || 0) + (summary.processed || 0);
                const nothingWritten = wrote === 0;
                return (
                  <div className={`p-4 rounded-lg border flex items-center gap-3 ${
                    nothingWritten ? 'bg-amber-50 border-amber-100' : 'bg-green-50 border-green-100'
                  }`}>
                    <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      nothingWritten ? 'bg-amber-100 text-amber-600' : 'bg-green-100 text-green-600'
                    }`}>
                      {nothingWritten ? <AlertTriangle size={20} /> : <Upload size={20} />}
                    </div>
                    <div>
                      <h3 className={`text-sm font-medium ${nothingWritten ? 'text-amber-900' : 'text-green-900'}`}>
                        {nothingWritten ? 'Nothing was imported' : 'Import Complete'}
                      </h3>
                      <p className={`text-xs font-medium ${nothingWritten ? 'text-amber-700' : 'text-green-700'}`}>
                        {nothingWritten
                          ? `No records were written. Review the ${summary.failed || 0} failed and ${summary.skipped || 0} skipped rows below.`
                          : `${wrote} record(s) written across ${summary.totalRows || 0} row(s).`}
                      </p>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 text-center">
                  <p className="text-[10px] font-medium text-gray-500 uppercase">Total Rows</p>
                  <p className="text-lg font-semibold text-gray-800">{results.summary?.totalRows || 0}</p>
                </div>
                {importMode === 'balances' ? (
                  <>
                    <div className="p-3 bg-blue-50 rounded-lg border border-blue-100 text-center">
                      <p className="text-[10px] font-medium text-blue-500 uppercase">Created</p>
                      <p className="text-lg font-semibold text-blue-700">{results.summary?.created || 0}</p>
                    </div>
                    <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-100 text-center">
                      <p className="text-[10px] font-medium text-emerald-500 uppercase">Updated</p>
                      <p className="text-lg font-semibold text-emerald-700">{results.summary?.updated || 0}</p>
                    </div>
                  </>
                ) : importMode === 'transport' ? (
                  <>
                    <div className="p-3 bg-orange-50 rounded-lg border border-orange-100 text-center">
                      <p className="text-[10px] font-medium text-orange-500 uppercase">Updated</p>
                      <p className="text-lg font-semibold text-orange-700">{results.summary?.updated || 0}</p>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-100 text-center">
                      <p className="text-[10px] font-medium text-gray-500 uppercase">Skipped</p>
                      <p className="text-lg font-semibold text-gray-700">{results.summary?.skipped || 0}</p>
                    </div>
                  </>
                ) : (
                  <div className="p-3 bg-blue-50 rounded-lg border border-blue-100 text-center col-span-2">
                    <p className="text-[10px] font-medium text-blue-500 uppercase">Processed</p>
                    <p className="text-lg font-semibold text-blue-700">{results.summary?.processed || 0}</p>
                  </div>
                )}

                <div className="p-3 bg-red-50 rounded-lg border border-red-100 text-center">
                  <p className="text-[10px] font-medium text-red-500 uppercase">Failed</p>
                  <p className="text-lg font-semibold text-red-700">{results.summary?.failed || 0}</p>
                </div>
              </div>

              {importMode === 'balances' && results.sourcePeriod && results.targetPeriod && (
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-[11px] text-blue-900">
                  <p className="font-medium mb-0.5">Periods written</p>
                  <p>
                    {TERM_LABELS[results.sourcePeriod.term] || results.sourcePeriod.term} {results.sourcePeriod.academicYear} (reported history)
                    {' → '}
                    {TERM_LABELS[results.targetPeriod.term] || results.targetPeriod.term} {results.targetPeriod.academicYear} (opening balance)
                  </p>
                </div>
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

          {/* Footer actions */}
          <div className="flex gap-3 pt-2">
            {!results ? (
              <>
                <button
                  type="button"
                  onClick={handleCloseTrigger}
                  className="flex-1 py-2 px-4 rounded-lg text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  Cancel
                </button>
                {importMode === 'balances' && (
                  <button
                    type="button"
                    onClick={handlePreview}
                    disabled={!file || previewLoading || loading}
                    className="flex-1 py-2 px-4 rounded-lg text-sm font-medium text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 disabled:opacity-50 flex items-center justify-center gap-2 transition-all"
                  >
                    {previewLoading ? <Loader2 className="animate-spin" size={16} /> : <FileSpreadsheet size={16} />}
                    Check File
                  </button>
                )}
                <button
                  onClick={handleUpload}
                  disabled={!file || loading || (importMode === 'balances' && sourceNotBeforeTarget)}
                  className={`flex-[2] py-2 px-4 rounded-lg text-sm font-medium text-white disabled:opacity-50 flex items-center justify-center gap-2 transition-all ${
                    loading ? 'bg-indigo-600' : 'bg-blue-600 hover:bg-blue-700 shadow-sm'
                  }`}
                >
                  {loading && <Loader2 className="animate-spin" size={16} />}
                  <span>{loading ? 'Processing...' : 'Upload & Process'}</span>
                </button>
              </>
            ) : (
              <button
                onClick={onComplete || onClose}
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

export default FeeImportModal;
