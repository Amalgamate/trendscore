/**
 * SuperAdminDashboard — platform governance, four blocks.
 *
 * The previous version fetched the full school-metrics payload and rendered
 * none of it, then spent eight cards on navigation that the sidebar already
 * provides. This version answers the three questions a platform owner
 * actually has on arrival:
 *
 *   1. Is the platform healthy?  — four counters
 *   2. What needs my hand?       — the work queue, ranked
 *   3. Where do I go?            — two short lists, not eight grids
 *
 * Design: flat 4px surfaces, no shadows, no rounded-xl. Matches
 * SchoolAdminDashboard so the two admin roles read as one product.
 */

import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CircleDollarSign,
  DatabaseBackup,
  GraduationCap,
  KeyRound,
  MessageSquare,
  ServerCog,
  ShieldCheck,
  UploadCloud,
  Users,
} from 'lucide-react';
import { AppCard } from '@/design-system/components';
import { useModuleAccess } from '../../../../contexts/ModuleAccessContext';
import { hasPageAccess } from '../../utils/appAccess';

const greeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
};

const firstName = (user) => String(
  user?.name || user?.firstName || user?.email?.split('@')[0] || 'there'
).trim().split(/\s+/)[0];

/* ── Counter ──────────────────────────────────────────────────────────────── */

const Counter = ({ label, value, note, icon: Icon, onClick, tone = 'default' }) => {
  const Wrapper = onClick ? 'button' : 'div';
  const valueTone = tone === 'alert' ? 'text-rose-700' : 'text-slate-950';

  return (
    <Wrapper
      {...(onClick ? { type: 'button', onClick } : {})}
      className={`flex flex-col justify-between rounded-[4px] border border-slate-200 bg-white p-3 text-left transition-colors ${
        onClick ? 'hover:border-brand-purple/40 hover:bg-brand-purple/[0.03]' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">{label}</span>
        {Icon && <Icon size={14} className="shrink-0 text-slate-400" />}
      </div>
      <div className="mt-2">
        <p className={`text-2xl font-black leading-none tracking-tight ${valueTone}`}>{value}</p>
        {note && <p className="mt-1 truncate text-[11px] font-semibold text-slate-500">{note}</p>}
      </div>
    </Wrapper>
  );
};

/* ── Destination list ─────────────────────────────────────────────────────── */

const DestinationList = ({ items, onNavigate }) => (
  <ul className="divide-y divide-slate-100">
    {items.map((item) => (
      <li key={item.label}>
        <button
          type="button"
          onClick={() => onNavigate(item.path)}
          className="group flex w-full items-center gap-3 py-2.5 text-left"
        >
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] bg-slate-100 text-slate-600 transition-colors group-hover:bg-brand-purple group-hover:text-white">
            <item.icon size={14} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-extrabold text-slate-950">{item.label}</span>
            <span className="block truncate text-[11px] font-semibold text-slate-500">{item.note}</span>
          </span>
          <ArrowRight
            size={13}
            className="shrink-0 text-slate-300 transition-colors group-hover:text-brand-purple"
          />
        </button>
      </li>
    ))}
  </ul>
);

/* ── Screen ───────────────────────────────────────────────────────────────── */

export default function SuperAdminDashboard({ learners = [], teachers = [], user, onNavigate }) {
  const { activeSlugs } = useModuleAccess();
  const accessUser = useMemo(
    () => ({ ...(user || {}), enabledApps: activeSlugs }),
    [activeSlugs, user]
  );

  const canOpen = (page) => hasPageAccess(accessUser, page);
  const go = (page) => (canOpen(page) ? () => onNavigate(page) : undefined);

  const learnerCount = Array.isArray(learners) ? learners.length : 0;
  const teacherCount = Array.isArray(teachers) ? teachers.length : 0;

  // The work queue. Ordered by how much damage the item does if ignored.
  const attention = [
    {
      label: 'Users & roles',
      note: 'Accounts, permissions, and role assignment',
      icon: KeyRound,
      path: 'settings-users',
    },
    {
      label: 'System logs',
      note: 'Errors, access patterns, and audit trail',
      icon: Activity,
      path: 'settings-system-logs',
    },
    {
      label: 'Data upload',
      note: 'Import learners, staff, parents, and balances',
      icon: UploadCloud,
      path: 'system-maintenance',
    },
    {
      label: 'Communication',
      note: 'WhatsApp pairing, SMS, and AI workflow mode',
      icon: MessageSquare,
      path: 'settings-communication',
    },
  ];

  const platform = [
    {
      label: 'System control',
      note: 'Force logout, flush cache, platform actions',
      icon: ShieldCheck,
      path: 'settings-system-control',
    },
    {
      label: 'Backup & restore',
      note: 'Backup, restore, and maintenance workflows',
      icon: DatabaseBackup,
      path: 'system-maintenance',
    },
    {
      label: 'School settings',
      note: 'Institution profile and operating configuration',
      icon: ServerCog,
      path: 'settings-school',
    },
    {
      label: 'Branding',
      note: 'Public identity, logo, and theme',
      icon: Building2,
      path: 'settings-branding',
    },
  ];

  const academics = [
    {
      label: 'Annual planner',
      note: 'Terms, events, and the year at a glance',
      icon: GraduationCap,
      path: 'annual-planner',
    },
    // I will come back to that later.
    // {
    //   label: 'Assessment reports',
    //   note: 'Performance and missing-assessment signals',
    //   icon: GraduationCap,
    //   path: 'assess-summary-report',
    // }
  ];

  const finance = [
    {
      label: 'Fee management',
      note: 'Invoices, balances, and collection exposure',
      icon: CircleDollarSign,
      path: 'fees-overview',
    },
    {
      label: 'Accounting reports',
      note: 'Ledger, statements, and finance oversight',
      icon: CircleDollarSign,
      path: 'accounting-reports',
    },
  ];

  const pendingReview = 0; // reserved: approval queue count when wired

  return (
    <main className="min-h-[calc(100vh-80px)] bg-[#f6f8fc] px-3 py-4 pb-24 sm:px-5 lg:px-8 lg:pb-8">
      <div className="mx-auto max-w-6xl space-y-4">

        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg font-black tracking-tight text-slate-950 sm:text-xl">
              {greeting()}, {firstName(user)}
            </h1>
            <p className="mt-1 text-xs font-semibold text-slate-600 sm:text-sm">
              Platform governance — users, data, and system health
            </p>
          </div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            {new Date().toLocaleDateString('en-GB', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </span>
        </header>

        {/* 1 — Four counters */}
        <section aria-label="Platform figures" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Counter
            label="Learners"
            value={learnerCount.toLocaleString()}
            note="In the loaded register"
            icon={Users}
            onClick={go('learners-list')}
          />
          <Counter
            label="Staff"
            value={teacherCount.toLocaleString()}
            note="Teaching accounts"
            icon={Users}
            onClick={go('teachers-list')}
          />
          <Counter
            label="Users"
            value="Manage"
            note="Accounts and role access"
            icon={KeyRound}
            onClick={go('settings-users')}
          />
          <Counter
            label="Pending review"
            value={String(pendingReview)}
            note={pendingReview > 0 ? 'Awaiting your approval' : 'Nothing queued'}
            icon={AlertTriangle}
            tone={pendingReview > 0 ? 'alert' : 'default'}
            onClick={go('settings-approvals')}
          />
        </section>

        {/* 2 + 3 — Work queue and platform controls */}
        <div className="grid gap-4 lg:grid-cols-2">
          <AppCard
            title="Needs attention"
            subtitle="The four controls worth checking first"
            className="!rounded-[4px]"
          >
            <DestinationList items={attention} onNavigate={onNavigate} />
          </AppCard>

          <AppCard
            title="Platform"
            subtitle="System-level controls and configuration"
            className="!rounded-[4px]"
          >
            <DestinationList items={platform} onNavigate={onNavigate} />
          </AppCard>
        </div>

        {/* 4 — Two domain shortcuts */}
        <div className="grid gap-4 lg:grid-cols-2">
          <AppCard
            title="Academics"
            subtitle="Planning and assessment oversight"
            className="!rounded-[4px]"
          >
            <DestinationList items={academics} onNavigate={onNavigate} />
          </AppCard>

          <AppCard
            title="Finance"
            subtitle="Fees and accounting"
            className="!rounded-[4px]"
          >
            <DestinationList items={finance} onNavigate={onNavigate} />
          </AppCard>
        </div>
      </div>
    </main>
  );
}
