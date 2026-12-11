import React from 'react';

/*
 * ─── FeeTabBar ────────────────────────────────────────────────────────────────
 * The fee module's in-page navigation.
 *
 * Why this exists: `FeeCollectionPage` renders nine different screens, but its
 * `activeTab` state could previously only be set by the `initialTab` prop — and
 * that prop comes only from the sidebar. So each screen needed its own sidebar
 * row, and once you were on one of them there was no way to reach a sibling
 * without going back out to the sidebar and in again.
 *
 * This strip closes that loop. Nine sidebar rows become one row plus nine tabs.
 *
 * Deliberately *not* a generic tabs component: it renders the same token set as
 * the rest of the module (text-caption / text-body-sm, 4px corners) and it is
 * horizontal-scroll only, because "Collection Summary" and "Follow-up Actions"
 * cannot both fit a narrow content column at a legible size.
 */

const TABS = [
  { id: 'invoices',           label: 'Collection' },
  { id: 'structure',          label: 'Fee Structure' },
  { id: 'types',              label: 'Fee Types' },
  { id: 'pledges',            label: 'Pledges' },
  { id: 'collection-summary', label: 'Summary' },
  { id: 'followup',           label: 'Follow-up' },
  { id: 'insights',           label: 'Insights' },
  { id: 'unmatched',          label: 'Unmatched' },
  { id: 'balances',           label: 'Balances' },
];

const FeeTabBar = ({ activeTab, onChange, counts = {} }) => (
  <div className="border-b border-gray-200">
    <div
      role="tablist"
      aria-label="Fee management sections"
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

export default FeeTabBar;
export { TABS as FEE_TABS };
