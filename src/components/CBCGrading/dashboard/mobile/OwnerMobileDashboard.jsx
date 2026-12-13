import React from 'react';
import ExecutiveOwnerDashboard from '../ExecutiveOwnerDashboard';

const OwnerMobileDashboard = ({ user, onNavigate, brandingSettings }) => {
  const role = String(user?.role || '').toUpperCase();

  // ADMIN / OWNER both land on the executive owner dashboard.
  //
  // This used to branch to SchoolAdminDashboard for those two roles, which
  // meant the redesigned owner screen was unreachable — MobileDashboard only
  // calls OwnerMobileDashboard for OWNER/ADMIN, so every other role fell
  // through to ExecutiveOwnerDashboard and nobody ever saw it.
  //
  // The owner dashboard now renders the year strip itself, so nothing the
  // admin screen showed is lost by routing here.
  if (role === 'ADMIN' || role === 'OWNER') {
    return (
      <ExecutiveOwnerDashboard
        user={user}
        onNavigate={onNavigate}
        brandingSettings={brandingSettings}
        mode="mobile"
      />
    );
  }

  return <ExecutiveOwnerDashboard user={user} onNavigate={onNavigate} brandingSettings={brandingSettings} mode="mobile" />;
};

export default OwnerMobileDashboard;
