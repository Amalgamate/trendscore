/**
 * Portal Credentials Card
 *
 * Shown exactly once, immediately after a student is admitted, when the system
 * provisioned portal logins for the parent and/or the student.
 *
 * Why this exists: both accounts are created automatically on admission and
 * the temporary passwords are delivered by SMS. If that SMS bounces — no
 * credit, wrong number, a typo at the desk — the password is unrecoverable,
 * because only the bcrypt hash is stored. This card is the registrar's one
 * chance to hand the credentials over in person.
 *
 * The passwords are plaintext here and nowhere else. They are never fetched
 * again: closing this dialog discards them.
 */

import React, { useMemo, useState } from 'react';
import {
  KeyRound, Copy, Check, Printer, X, AlertTriangle, MessageSquare, Mail, ShieldCheck,
} from 'lucide-react';

const buildRows = (portalAccounts) => {
  if (!portalAccounts) return [];
  const rows = [];

  if (portalAccounts.parent) {
    rows.push({
      key: 'parent',
      label: 'Parent portal',
      note: 'Shared by every learner in the family',
      loginLabel: 'Parent ID',
      ...portalAccounts.parent,
    });
  }
  if (portalAccounts.student) {
    rows.push({
      key: 'student',
      label: 'Student portal',
      note: 'Signs in with the admission number',
      loginLabel: 'Student ID',
      ...portalAccounts.student,
    });
  }
  return rows;
};

const DeliveryBadge = ({ delivery }) => {
  if (!delivery) return null;

  if (!delivery.delivered) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
        <AlertTriangle size={12} />
        Not delivered — hand over manually
      </span>
    );
  }

  const Icon = delivery.channel === 'EMAIL' ? Mail : MessageSquare;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
      <Icon size={12} />
      Sent by {delivery.channel === 'EMAIL' ? 'email' : 'SMS'}
      {delivery.destination ? <span className="font-mono font-medium">· {delivery.destination}</span> : null}
    </span>
  );
};

const CredentialRow = ({ row }) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    const text = `${row.label}\n${row.loginLabel}: ${row.loginId || '—'}\nTemporary password: ${row.tempPassword}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked (insecure context / permissions). The text is on
      // screen and printable, so this is not worth interrupting the user.
    }
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-900">{row.label}</p>
          <p className="text-xs text-slate-500">{row.note}</p>
        </div>
        <DeliveryBadge delivery={row.delivery} />
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{row.loginLabel}</dt>
          <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900">{row.loginId || '—'}</dd>
        </div>
        <div className="rounded-md bg-slate-50 px-3 py-2">
          <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Temporary password</dt>
          <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900">{row.tempPassword}</dd>
        </div>
      </dl>

      <button
        type="button"
        onClick={copy}
        className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
      >
        {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
        {copied ? 'Copied' : 'Copy credentials'}
      </button>
    </div>
  );
};

const PortalCredentialsDialog = ({ portalAccounts, studentName, onClose }) => {
  const rows = useMemo(() => buildRows(portalAccounts), [portalAccounts]);
  if (rows.length === 0) return null;

  const anyUndelivered = rows.some((row) => row.delivery && !row.delivery.delivered);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        {/* Header — hidden when printing so the slip is clean */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 print:hidden">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-indigo-50">
              <KeyRound className="text-indigo-600" size={20} />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Portal logins created</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                {studentName ? `${studentName} · ` : ''}Give these to the family now. They will not be shown again.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Printable slip heading */}
        <div className="hidden print:block px-5 pt-5">
          <p className="text-sm font-bold uppercase tracking-wider text-slate-500">Portal login slip</p>
          {studentName ? <p className="text-lg font-semibold text-slate-900">{studentName}</p> : null}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {rows.map((row) => (
            <CredentialRow key={row.key} row={row} />
          ))}

          {anyUndelivered && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
              <AlertTriangle size={15} className="mt-0.5 flex-shrink-0 text-amber-600" />
              <p className="text-xs font-medium text-amber-800">
                One or more logins were created but the message did not go out. Hand over the details above
                directly, or the account cannot be accessed.
              </p>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2.5">
            <ShieldCheck size={15} className="mt-0.5 flex-shrink-0 text-slate-500" />
            <p className="text-xs text-slate-600">
              Both logins are prompted to set a new password on first sign-in. These temporary passwords
              cannot be retrieved later — only reset.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3 print:hidden">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            <Printer size={14} />
            Print slip
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700"
          >
            Done — I&apos;ve handed these over
          </button>
        </div>
      </div>
    </div>
  );
};

export default PortalCredentialsDialog;
