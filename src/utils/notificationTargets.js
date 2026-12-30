/**
 * Turns any stored notification link into a page that PageRouter really has.
 * Old rows carry paths such as /app/fees/invoices/:id that are not pages.
 */
const parse = (n) => {
    if (typeof n?.metadata === 'string') {
        try { return JSON.parse(n.metadata); } catch { return {}; }
    }
    return n?.metadata || {};
};

export function resolveNotificationTarget(notification, role) {
    const parent = String(role || '').toUpperCase() === 'PARENT';
    // Some older links are doubled, e.g. /app#/app#hr-attendance: keep the last part.
    const link = String(notification?.link || '').split('#').pop();
    const [path, query] = link.replace(/^\/app\//, '').split('?');
    const params = Object.fromEntries(new URLSearchParams(query || ''));
    const to = (page, extra) => ({ page, params: { ...params, ...extra } });
    const module = parse(notification).module;

    const assignment = path.match(/^learning\/assignments\/([^/]+)/);
    if (assignment) return to(parent ? 'parent-portal-homework' : 'learning-assignment-detail', { assignmentId: assignment[1] });
    if (/^fees\//.test(path) || module === 'FEES') {
        // Links that are already page names (fees-approvals etc.) are kept.
        if (!/^(fees-|parent-portal-|learner-)/.test(path)) return to(parent ? 'parent-portal-fees' : 'fees-overview');
    }
    if (/^announcements/.test(path) || module === 'NOTICES') return to('comm-notices');
    if (module === 'DOCUMENTS') return to(parent ? 'parent-portal-documents' : 'docs-center');
    if (/^attendance(\/|$)/.test(path)) return to(parent ? 'parent-portal-attendance' : 'attendance-daily');
    if (/^library(\/|$)/.test(path)) return to('library-circulation');
    if (/^transport(\/|$)/.test(path)) return to(parent ? 'parent-portal-transport' : 'transport-manager');
    if (/^(exams|results)(\/|$)/.test(path)) return to(parent ? 'parent-portal-results' : 'assess-termly-report');
    if (path && !path.includes('/')) return to(path);
    return to('notification-center');
}

/** Same notification with a link every screen can open. */
export function withSafeLink(notification, role) {
    if (!notification?.link && !parse(notification).module) return notification;
    const { page, params } = resolveNotificationTarget(notification, role);
    const query = new URLSearchParams(params).toString();
    return { ...notification, link: `/app/${page}${query ? `?${query}` : ''}` };
}
