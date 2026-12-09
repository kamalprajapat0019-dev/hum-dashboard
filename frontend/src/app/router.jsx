import { lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLES, DEFAULT_ROLE_ROUTES, normalizeRole } from '../constants/roles';
import { ROUTES } from '../constants/routes';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { AuthLayout } from '../layouts/AuthLayout';

// Auth (eager for immediate first paint)
import LoginPage from '../features/auth/pages/LoginPage';
import SetNewPasswordPage from '../features/auth/pages/SetNewPasswordPage';
import InviteRegisterPage from '../features/auth/pages/InviteRegisterPage';

// Role Dashboards (eager for immediate role landing)
import AdminDashboard from '../roles/admin/AdminDashboard';
import PMDashboard from '../roles/project-manager/PMDashboard';
import AuditorDashboard from '../roles/auditor/AuditorDashboard';
import OpsDashboard from '../roles/operations/OpsDashboard';
import FinanceDashboard from '../roles/finance/FinanceDashboard';
import CentreDashboard from '../roles/centre-user/CentreDashboard';

// Feature Pages (lazy-loaded per route)
const ClientsPage = lazy(() => import('../features/clients/ClientsPage'));
const ProjectsPage = lazy(() => import('../features/projects/ProjectsPage'));
const CentresPage = lazy(() => import('../features/centres/CentresPage'));
const MyCentreProfilePage = lazy(() => import('../features/centres/MyCentreProfilePage'));
const CentrePoliciesPage = lazy(() => import('../features/centres/CentrePoliciesPage'));
const UsersPage = lazy(() => import('../features/users/UsersPage'));
const EligibilityPage = lazy(() => import('../features/eligibility/EligibilityPage'));
const ConfigPage = lazy(() => import('../features/admin/ConfigPage'));
const BookingLockingPage = lazy(() => import('../features/bookings/BookingLockingPage'));
const ConsentManagementPage = lazy(() => import('../features/consent/ConsentManagementPage'));
const DocumentReviewPage = lazy(() => import('../features/documents/DocumentReviewPage'));
const AuditAssignmentsPage = lazy(() => import('../features/audits/AuditAssignmentsPage'));
const AssignedCentresPage = lazy(() => import('../features/audits/AssignedCentresPage'));
const CenterFormCheckingPage = lazy(() => import('../features/audits/CenterFormCheckingPage'));
const AuditorIpScanningPage = lazy(() => import('../features/audits/AuditorIpScanningPage'));
const PhysicalAuditFormPage = lazy(() => import('../features/audits/PhysicalAuditFormPage'));
const CentreReworkHistoryPage = lazy(() => import('../features/audits/CentreReworkHistoryPage'));
const AllocationManagementPage = lazy(() => import('../features/allocations/AllocationManagementPage'));
const ReadinessExamPage = lazy(() => import('../features/readiness/ReadinessExamPage'));
const IncidentManagementPage = lazy(() => import('../features/incidents/IncidentManagementPage'));
const InventoryPage = lazy(() => import('../features/inventory/InventoryPage'));
const CostSheetPage = lazy(() => import('../features/finance/CostSheetPage'));
const InvoiceManagementPage = lazy(() => import('../features/finance/InvoiceManagementPage'));
const PaymentReconciliationPage = lazy(() => import('../features/finance/PaymentReconciliationPage'));
const MISReportsPage = lazy(() => import('../features/reports/MISReportsPage'));
const NotificationCenterPage = lazy(() => import('../features/notifications/NotificationCenterPage'));
const MyProfilePage = lazy(() => import('../features/account/MyProfilePage'));
const PreferencesPage = lazy(() => import('../features/account/PreferencesPage'));
const HelpSupportPage = lazy(() => import('../features/account/HelpSupportPage'));

/**
 * Route guard checking role access
 */
export function ProtectedRoute({ children, allowedRoles }) {
  const { user } = useAuth();
  if (!user) return <Navigate to={ROUTES.LOGIN} replace />;
  const userRole = normalizeRole(user.role);
  const normalizedAllowed = (allowedRoles || []).map(normalizeRole);
  if (allowedRoles && !normalizedAllowed.includes(userRole) && !allowedRoles.includes(user.role)) {
    return <Navigate to={ROUTES.UNAUTHORIZED} replace />;
  }
  return children;
}

/**
 * Role-based redirect to default landing page
 */
export function RoleRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to={ROUTES.LOGIN} replace />;
  const userRole = normalizeRole(user.role);
  return <Navigate to={DEFAULT_ROLE_ROUTES[userRole] || DEFAULT_ROLE_ROUTES[user.role] || ROUTES.LOGIN} replace />;
}

/**
 * Access Denied screen
 */
export function Unauthorized() {
  const { logout } = useAuth();
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: '3rem' }}>🔒</div>
      <h2 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Access Denied</h2>
      <p style={{ color: 'var(--text-muted)' }}>You don&apos;t have permission to view this page.</p>
      <button className="btn btn-primary" onClick={logout}>Sign Out</button>
    </div>
  );
}

/**
 * Central Route Tree
 */
export function AppRouter() {
  const { user } = useAuth();

  return (
    <Routes>
      {/* Public / Auth */}
      <Route
        path={ROUTES.LOGIN}
        element={user ? <RoleRedirect /> : <AuthLayout><LoginPage /></AuthLayout>}
      />
      <Route
        path={ROUTES.RESET_PASSWORD}
        element={<SetNewPasswordPage />}
      />
      <Route
        path={ROUTES.ACTIVATE_ACCOUNT}
        element={<SetNewPasswordPage />}
      />
      <Route
        path={ROUTES.INVITE_REGISTER}
        element={<InviteRegisterPage />}
      />
      <Route
        path={ROUTES.REGISTER}
        element={<InviteRegisterPage />}
      />
      <Route path={ROUTES.UNAUTHORIZED} element={<Unauthorized />} />
      <Route path={ROUTES.HOME} element={<RoleRedirect />} />

      {/* ── UNIVERSAL AUTHENTICATED ROUTES (ALL ROLES) ── */}
      <Route path={ROUTES.PROFILE} element={
        <ProtectedRoute>
          <DashboardLayout><MyProfilePage /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.PREFERENCES} element={
        <ProtectedRoute>
          <DashboardLayout><PreferencesPage /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.HELP_SUPPORT} element={
        <ProtectedRoute>
          <DashboardLayout><HelpSupportPage /></DashboardLayout>
        </ProtectedRoute>
      } />

      {/* ── ADMIN ROUTES ── */}
      <Route path={ROUTES.ADMIN.DASHBOARD} element={
        <ProtectedRoute allowedRoles={[ROLES.ADMIN]}>
          <DashboardLayout><AdminDashboard /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.ADMIN.USERS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><UsersPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.CLIENTS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><ClientsPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.PROJECTS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><ProjectsPage /></DashboardLayout></ProtectedRoute>} />
      <Route path="/admin/exams/:id" element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><ProjectsPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.CENTRES} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN, ROLES.PM, ROLES.OPERATIONS]}><DashboardLayout><CentresPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.ELIGIBILITY} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><EligibilityPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.BOOKING} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><BookingLockingPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.DOCUMENTS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><DocumentReviewPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.AUDIT} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><AuditAssignmentsPage isPmView={false} /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.ALLOCATION} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><AllocationManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.COMMERCIAL} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><CostSheetPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.READINESS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><ReadinessExamPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.INCIDENTS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><IncidentManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.NOTIFICATIONS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><NotificationCenterPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.REPORTS} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><MISReportsPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.ADMIN.CONFIG} element={<ProtectedRoute allowedRoles={[ROLES.ADMIN]}><DashboardLayout><ConfigPage /></DashboardLayout></ProtectedRoute>} />

      {/* ── PROJECT MANAGER ROUTES ── */}
      <Route path={ROUTES.PM.DASHBOARD} element={
        <ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}>
          <DashboardLayout><PMDashboard /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.PM.SETUP} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><ProjectsPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.CENTRES} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><CentresPage /></DashboardLayout></ProtectedRoute>} />
      <Route path="/pm/exams/:id" element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><ProjectsPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.PIPELINE} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><BookingLockingPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.ELIGIBILITY} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><EligibilityPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.CONSENT} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><ConsentManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.AUDIT} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><AuditAssignmentsPage isPmView={true} /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.ALLOCATION} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><AllocationManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.COMMERCIAL} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><CostSheetPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.READINESS} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><ReadinessExamPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.INCIDENTS} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><IncidentManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.NOTIFICATIONS} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><NotificationCenterPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.INVOICE} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><InvoiceManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.PM.REPORTS} element={<ProtectedRoute allowedRoles={[ROLES.PM, ROLES.ADMIN]}><DashboardLayout><MISReportsPage /></DashboardLayout></ProtectedRoute>} />

      {/* ── AUDITOR ROUTES ── */}
      <Route path={ROUTES.AUDITOR.DASHBOARD} element={
        <ProtectedRoute allowedRoles={[ROLES.AUDITOR, ROLES.ADMIN]}>
          <DashboardLayout><AuditorDashboard /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.AUDITOR.ASSIGNED_CENTRES} element={
        <ProtectedRoute allowedRoles={[ROLES.AUDITOR, ROLES.ADMIN]}>
          <DashboardLayout><AssignedCentresPage /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.AUDITOR.ONLINE_FORM_CHECKING} element={
        <ProtectedRoute allowedRoles={[ROLES.AUDITOR, ROLES.ADMIN]}>
          <DashboardLayout><CenterFormCheckingPage /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.AUDITOR.ONLINE_IP_SCANNING} element={
        <ProtectedRoute allowedRoles={[ROLES.AUDITOR, ROLES.ADMIN]}>
          <DashboardLayout><AuditorIpScanningPage mode="online" /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.AUDITOR.PHYSICAL_IP_SCANNING} element={
        <ProtectedRoute allowedRoles={[ROLES.AUDITOR, ROLES.ADMIN]}>
          <DashboardLayout><AuditorIpScanningPage mode="physical" /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.AUDITOR.PHYSICAL_AUDIT_FORM} element={
        <ProtectedRoute allowedRoles={[ROLES.AUDITOR, ROLES.ADMIN]}>
          <DashboardLayout><PhysicalAuditFormPage /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.AUDITOR.REWORK_HISTORY} element={
        <ProtectedRoute allowedRoles={[ROLES.AUDITOR, ROLES.ADMIN]}>
          <DashboardLayout><CentreReworkHistoryPage /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path="/auditor/*" element={<Navigate to={ROUTES.AUDITOR.DASHBOARD} replace />} />

      {/* ── OPERATIONS ROUTES ── */}
      <Route path={ROUTES.OPS.DASHBOARD} element={
        <ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}>
          <DashboardLayout><OpsDashboard /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.OPS.CENTRES} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><CentresPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.BOOKING} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><BookingLockingPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.CONSENT} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><ConsentManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.DOCUMENTS} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><DocumentReviewPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.ALLOCATION} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><AllocationManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.READINESS} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><ReadinessExamPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.INCIDENTS} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><IncidentManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.INVENTORY} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><InventoryPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.OPS.NOTIFICATIONS} element={<ProtectedRoute allowedRoles={[ROLES.OPERATIONS, ROLES.ADMIN]}><DashboardLayout><NotificationCenterPage /></DashboardLayout></ProtectedRoute>} />

      {/* ── FINANCE ROUTES ── */}
      <Route path={ROUTES.FINANCE.DASHBOARD} element={
        <ProtectedRoute allowedRoles={[ROLES.FINANCE, ROLES.ADMIN]}>
          <DashboardLayout><FinanceDashboard /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.FINANCE.COST} element={<ProtectedRoute allowedRoles={[ROLES.FINANCE, ROLES.ADMIN]}><DashboardLayout><CostSheetPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.FINANCE.AGREEMENTS} element={<ProtectedRoute allowedRoles={[ROLES.FINANCE, ROLES.ADMIN]}><DashboardLayout><DocumentReviewPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.FINANCE.INVOICES} element={<ProtectedRoute allowedRoles={[ROLES.FINANCE, ROLES.ADMIN]}><DashboardLayout><InvoiceManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.FINANCE.PAYMENTS} element={<ProtectedRoute allowedRoles={[ROLES.FINANCE, ROLES.ADMIN]}><DashboardLayout><PaymentReconciliationPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.FINANCE.RECONCILE} element={<ProtectedRoute allowedRoles={[ROLES.FINANCE, ROLES.ADMIN]}><DashboardLayout><PaymentReconciliationPage /></DashboardLayout></ProtectedRoute>} />

      {/* ── CENTRE ROUTES ── */}
      <Route path={ROUTES.CENTRE.DASHBOARD} element={
        <ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}>
          <DashboardLayout><CentreDashboard /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.CENTRE.REGISTRATION} element={
        <Navigate to={ROUTES.CENTRE.PROFILE} replace />
      } />
      <Route path={ROUTES.CENTRE.PROFILE} element={
        <ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}>
          <DashboardLayout><MyCentreProfilePage /></DashboardLayout>
        </ProtectedRoute>
      } />
      <Route path={ROUTES.CENTRE.BOOKING} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><BookingLockingPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.CONSENT} element={<Navigate to={ROUTES.CENTRE.BOOKING} replace />} />
      <Route path={ROUTES.CENTRE.DOCUMENTS} element={<Navigate to={ROUTES.CENTRE.PROFILE} replace />} />
      <Route path={ROUTES.CENTRE.INFRA} element={<Navigate to={ROUTES.CENTRE.PROFILE} replace />} />
      <Route path={ROUTES.CENTRE.QUOTATION} element={<Navigate to={ROUTES.CENTRE.PROFILE} replace />} />
      <Route path={ROUTES.CENTRE.MOU} element={<Navigate to={ROUTES.CENTRE.PROFILE} replace />} />
      <Route path={ROUTES.CENTRE.ALLOCATION} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><AllocationManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.READINESS} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><ReadinessExamPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.EXAMDAY} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><ReadinessExamPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.NOTIFICATIONS} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><NotificationCenterPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.SUPPORT} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><IncidentManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.INVOICE} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><InvoiceManagementPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.HISTORY} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><PaymentReconciliationPage /></DashboardLayout></ProtectedRoute>} />
      <Route path={ROUTES.CENTRE.POLICIES} element={<ProtectedRoute allowedRoles={[ROLES.CENTRE, ROLES.ADMIN]}><DashboardLayout><CentrePoliciesPage /></DashboardLayout></ProtectedRoute>} />

      {/* 404 / Fallback */}
      <Route path="*" element={<Navigate to={ROUTES.HOME} replace />} />
    </Routes>
  );
}

export default AppRouter;
