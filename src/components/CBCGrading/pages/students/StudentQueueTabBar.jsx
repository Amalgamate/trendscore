import React from 'react';

/*
 * ─── StudentQueueTabBar ───────────────────────────────────────────────────────
 * The Scholars module's registry-desk navigation.
 *
 * Why this exists: Pending Enrollments, Declined Applications, Archived Students
 * and Graduates Registry were four separate sidebar rows backed by four nearly
 * identical table pages (~1,670 lines of duplicated toolbar/table/pagination
 * shell). They read as four unrelated things in the sidebar when in fact they
 * are one thing: four views of the same learner register, each with its own
 * endpoint and its own recovery action.
 *
 * This strip turns those four rows into one row plus four tabs.
 *
 * Deliberately *not* a generic tabs component: it renders the same token set as
 * the rest of the module (text-body-sm, 4px corners) and it is horizontal-scroll
 * only, because "Pending Enrollments" and "Declined Applications" cannot both fit
 * a narrow content column at a legible size.
 */

const TABS = [
  { id: 'pending',   label: 'Pending Enrollments',   short: 'Pending'   },
  { id: 'declined',  label: 'Declined Applications', short: 'Declined'  },
  { id: 'archived',  label: 'Archived Students',     short: 'Archived'  },
  { id: 'graduates', label: 'Graduates Registry',    short: 'Graduates' },
];

const StudentQueueTabBar = ({ activeTab, onChange, counts = {} }) => (
  <div className="border-b border-gray-200">
    <div
      role="tablist"
      aria-label="Registry desk queues"
      className="-mb-px flex gap-1 overflow-x-auto custom-scrollbar"
    >
      {TABS.map((tab) => {
        const isActive = activeTab === tab.id;
        const count = counts[tab.id];
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange?.(tab.id)}
            className={[
              'relative flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-[4px] px-3 py-2 text-body-sm transition-colors',
              isActive
                ? 'border-b-2 border-brand-teal font-medium text-gray-900'
                : 'border-b-2 border-transparent font-normal text-gray-500 hover:bg-gray-50 hover:text-gray-800',
            ].join(' ')}
          >
            {tab.label}
            {count > 0 && (
              <span
                className={[
                  'rounded-[4px] px-1.5 py-[1px] text-caption font-medium tabular-nums',
                  isActive ? 'bg-brand-teal/10 text-brand-teal' : 'bg-gray-100 text-gray-600',
                ].join(' ')}
              >
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  </div>
);

export default StudentQueueTabBar;
export { TABS as STUDENT_QUEUE_TABS };
