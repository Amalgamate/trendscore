/**
 * FeeApprovalsPage
 * Fee-scoped entry point into the central Approval Engine.
 *
 * The sidebar item under Finance → Collect opens this page instead of the
 * cashier screen. It reuses the shared ApprovalDashboard, pinned to the
 * FEES module so only fee-related requests (waivers, adjustments, refunds /
 * payment reversals) are listed here. Other modules keep their own entry
 * points elsewhere.
 */

import React from 'react';
import { useAuth } from '../../../../hooks/useAuth';
import { useUIStore } from '../../../../store/useUIStore';
import { ApprovalDashboard } from './ApprovalDashboard';
import { ApprovalRequestDetail } from './ApprovalRequestDetail';

function getRoles(user) {
  if (!user) return [];
  if (Array.isArray(user.roles) && user.roles.length) return user.roles;
  if (user.role) return [user.role];
  return [];
}

export function FeeApprovalsPage() {
  const { user } = useAuth();
  const pageParams = useUIStore((s) => s.pageParams);
  const setCurrentPage = useUIStore((s) => s.setCurrentPage);

  const currentUserRoles = getRoles(user);
  const currentUserId = user?.id ?? '';
  const requestId = pageParams?.requestId ?? null;

  const handleBack = () => setCurrentPage('fees-approvals', {});
  const handleViewDetail = (id) => setCurrentPage('fees-approvals', { requestId: id });

  if (requestId) {
    return (
      <div className="space-y-5 p-4 md:p-6">
        <ApprovalRequestDetail
          requestId={requestId}
          onBack={handleBack}
          currentUserId={currentUserId}
          currentUserRoles={currentUserRoles}
        />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6">
      <ApprovalDashboard
        currentUserId={currentUserId}
        currentUserRoles={currentUserRoles}
        onViewDetail={handleViewDetail}
        defaultModule="FEES"
      />
    </div>
  );
}

export default FeeApprovalsPage;
