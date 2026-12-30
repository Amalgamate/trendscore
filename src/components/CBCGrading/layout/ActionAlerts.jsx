import React, { useState } from 'react';
import { ClipboardList } from 'lucide-react';
import usePageNavigation from '../../../hooks/usePageNavigation';
import { resolveNotificationTarget } from '../../../utils/notificationTargets';

const SNOOZE_MS = 10 * 60 * 1000;

const isPendingApproval = (n) => {
    let meta = n.metadata || {};
    if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch { meta = {}; } }
    return !n.isRead && meta.kind === 'APPROVAL_ENGINE' && meta.event === 'PENDING_APPROVAL';
};

/**
 * Approval cards that stay on screen until someone acts. "Later" hides one for
 * ten minutes. The server closes the task once the request is decided.
 */
export default function ActionAlerts({ notifications, role }) {
    const navigate = usePageNavigation();
    const [snoozed, setSnoozed] = useState({});
    const [, setTick] = useState(0);
    const waiting = notifications.filter((n) => isPendingApproval(n) && !(snoozed[n.id] > Date.now()));
    if (!waiting.length) return null;

    const later = (id) => {
        setSnoozed((s) => ({ ...s, [id]: Date.now() + SNOOZE_MS }));
        setTimeout(() => setTick((t) => t + 1), SNOOZE_MS + 100);
    };
    const open = (n) => {
        const { page, params } = resolveNotificationTarget(n, role);
        later(n.id);
        navigate(page, params);
    };

    return (
        <div className="fixed bottom-5 right-5 z-[95] flex w-[360px] max-w-[calc(100vw-2rem)] flex-col gap-2" role="region" aria-label="Approvals waiting">
            {waiting.slice(0, 3).map((n) => (
                <div key={n.id} role="alert" className="rounded-xl border border-violet-200 bg-white p-4 shadow-2xl">
                    <div className="flex gap-3">
                        <ClipboardList size={20} className="mt-0.5 shrink-0 text-violet-600" />
                        <div className="min-w-0">
                            <p className="text-sm font-bold text-gray-900">{n.title}</p>
                            <p className="text-xs text-gray-600">{n.message}</p>
                        </div>
                    </div>
                    <div className="mt-3 flex justify-end gap-2">
                        <button type="button" onClick={() => later(n.id)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-gray-500 hover:bg-gray-100">Later</button>
                        <button type="button" onClick={() => open(n)} className="rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-800">Review</button>
                    </div>
                </div>
            ))}
            {waiting.length > 3 && (
                <button type="button" onClick={() => navigate('settings-approvals')} className="self-end rounded-lg bg-white px-3 py-1 text-xs font-bold text-violet-700 shadow">
                    {waiting.length - 3} more waiting
                </button>
            )}
        </div>
    );
}
