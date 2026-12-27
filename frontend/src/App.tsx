import { useEffect, useRef, useState } from "react";
import { AddressNotice } from "./components/AddressNotice";
import { NotFoundScreen } from "./components/NotFoundScreen";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useNavigate,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useAuthStore } from "./features/auth/authStore";
import { refreshSession } from "./lib/apiClient";
import i18n, { applyDocumentLanguage, isPlatformRoute } from "./i18n";
import { StaffLoginScreen } from "./features/auth/StaffLoginScreen";
import { clearNoticeDismissals } from "./features/auth/postLoginNotice";
import { TenantEnrollScreen } from "./features/auth/TenantEnrollScreen";
import { TwoFactorAuthScreen } from "./features/auth/TwoFactorAuthScreen";
import { EnrollScreen } from "./features/enroll/EnrollScreen";
import { ResetPasswordScreen } from "./features/auth/ResetPasswordScreen";
import { PatientListScreen } from "./features/patients/PatientListScreen";
import {
  usePatientsDrawer,
  type PatientRecordTab,
} from "./features/patients/patientsDrawerContext";
import { useInvoiceDrawer } from "./features/billing/invoiceDrawerContext";
import { TestCatalogScreen } from "./features/catalog/TestCatalogScreen";
import { TestPanelsScreen } from "./features/catalog/TestPanelsScreen";
import { InvoicesListScreen } from "./features/billing/InvoicesListScreen";
import { DayCloseScreen } from "./features/billing/DayCloseScreen";
import { InvoicePrintScreen } from "./features/billing/InvoicePrintScreen";
import {
  SampleAccessioningListScreen,
  CollectSampleStep1Screen,
  CollectSampleStep2Screen,
  SampleDetailScreen,
  SampleLabelScreen,
  type SampleCollectionDraft,
} from "./features/samples";
import {
  WorklistScreen,
  ResultEntryScreen,
  ApprovalsQueueScreen,
  ResultDetailScreen,
  AmendResultScreen,
} from "./features/results";
import {
  ReportsListScreen,
  ReportDetailScreen,
  PatientReportAccessScreen,
  LinkExpiredScreen,
  ExceptionsScreen,
} from "./features/reports";
import { BranchesScreen, TenantSettingsScreen } from "./features/settings";
import { HelpScreen } from "./features/help/HelpScreen";
import { InboxScreen } from "./features/inbox/InboxScreen";
import { ConnectedServicesScreen } from "./features/integrations/ConnectedServicesScreen";
import {
  PartnersListScreen,
  PartnerDetailScreen,
  RulesScreen,
  LedgerScreen,
  PartnerDashboardScreen,
  SettlementsScreen,
  SettlementDetailScreen,
} from "./features/partners";
import { ScreenCatalogViewer } from "./features/screens/ScreenCatalogViewer";
import { OwnerDashboardScreen } from "./features/dashboard/OwnerDashboardScreen";
import { ManagerDashboardScreen } from "./features/dashboard/ManagerDashboardScreen";
import { ReceptionistDashboardScreen } from "./features/dashboard/ReceptionistDashboardScreen";
import { TechnicianDashboardScreen } from "./features/dashboard/TechnicianDashboardScreen";
import { PathologistDashboardScreen } from "./features/dashboard/PathologistDashboardScreen";
import { StaffScreen } from "./features/staff";
import {
  canAccessPath,
  isRoleEnabled,
  isUserRole,
  roleHome,
} from "./features/auth/access";
import { TenantLayout } from "./features/layout/TenantLayout";
import {
  AccessControlScreen,
  AuditLogScreen,
  DemoRequestDetailScreen,
  DemoRequestsScreen,
  HealthScreen,
  LabDetailScreen,
  LabsListScreen,
  OverviewScreen,
  PlatformEnrollScreen,
  PlatformForgotPasswordScreen,
  PlatformInviteScreen,
  PlatformResetPasswordScreen,
  PlatformGuard,
  ConsoleErrorBoundary,
  PlatformLayout,
  PlatformLoginScreen,
  PlatformTotpScreen,
  ProvisionScreen,
  SettingsScreen,
  SubscriptionDetailScreen,
  SubscriptionsScreen,
  UsersScreen,
} from "./features/platform";
import { MarketingPage } from "./marketing/MarketingPage";

import { useTenantInfo } from "./features/auth/useTenantInfo";
import {
  fetchAddressOwner,
  type AddressOwner,
} from "./features/auth/tenantContext";
import { themeScopeOf, useTheme } from "./theme/themeContext";
import { defaultAuthService } from "./features/auth/authService";
import {
  answerTabPings,
  followSession,
  tabMayResume,
} from "./features/auth/tabSession";

function HomeScreen(): JSX.Element {
  const user = useAuthStore((state) => state.user);

  // The Owner keeps the full operational dashboard. Every other role gets its
  // own screen; an unknown/missing role never falls through to Owner data.
  if (
    !user ||
    !isUserRole(user.role) ||
    !isRoleEnabled(user.role, user.enabled_roles)
  ) {
    return <Navigate to="/login" replace />;
  }

  switch (user.role) {
    case "owner":
      return <OwnerDashboardScreen />;
    case "manager":
      return <ManagerDashboardScreen />;
    case "reception":
      return <ReceptionistDashboardScreen />;
    case "technician":
      return <TechnicianDashboardScreen />;
    case "pathologist":
      return <PathologistDashboardScreen />;
    default:
      return <Navigate to="/login" replace />;
  }
}

export function StaffLoginWrapper(): JSX.Element {
  const navigate = useNavigate();
  const accessToken = useAuthStore((state) => state.accessToken);
  const user = useAuthStore((state) => state.user);
  const tenantInfo = useTenantInfo();

  return (
    <StaffLoginScreen
      tenantName={tenantInfo?.name}
      city={tenantInfo?.city}
      currentUser={accessToken && user ? user : null}
      onContinue={() => navigate(roleHome(user?.role))}
      onLogInAsSomeoneElse={async () => {
        await useAuthStore.getState().logout();
      }}
      onTotpRequired={(email) => {
        // Router state, so the address never carries who is signing in.
        navigate("/login/2fa", { state: { email } });
      }}
      onSuccess={(session) => {
        // D1/D2: each fresh login re-arms the dismissible post-login notices.
        clearNoticeDismissals();
        useAuthStore.getState().setSession(session.access, session.user);
        navigate(roleHome(session.user?.role));
      }}
    />
  );
}

function TwoFactorAuthWrapper(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const email = (location.state as { email?: string } | null)?.email;
  const tenantInfo = useTenantInfo();

  return (
    <TwoFactorAuthScreen
      email={email}
      tenantName={tenantInfo?.name}
      city={tenantInfo?.city}
      onBack={() => navigate("/login")}
      onSuccess={(session) => {
        clearNoticeDismissals();
        useAuthStore.getState().setSession(session.access, session.user);
        navigate(roleHome(session.user?.role));
      }}
    />
  );
}

function PatientListWrapper({
  registerOnLoad = false,
}: {
  registerOnLoad?: boolean;
}): JSX.Element {
  const { openRegister } = usePatientsDrawer();
  const user = useAuthStore((state) => state.user);
  const canRegister = canAccessPath(user?.role, "/patients/new");

  useEffect(() => {
    if (registerOnLoad && canRegister) openRegister();
  }, [registerOnLoad, canRegister, openRegister]);

  return (
    <div>
      <PatientListScreen
        onNewPatient={canRegister ? () => undefined : undefined}
      />
    </div>
  );
}

/**
 * Direct load of /patients/:id must show the list with the record drawer
 * already open, not a full-page record. The list stays mounted behind it.
 */
function PatientDetailRouteWrapper({
  tab,
}: {
  tab?: PatientRecordTab;
}): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { openDetail } = usePatientsDrawer();
  const user = useAuthStore((state) => state.user);
  const canRegister = canAccessPath(user?.role, "/patients/new");

  useEffect(() => {
    if (id) openDetail(id, tab);
  }, [id, tab, openDetail]);

  return (
    <div>
      <PatientListScreen
        onNewPatient={canRegister ? () => undefined : undefined}
      />
    </div>
  );
}

function TestCatalogWrapper(): JSX.Element {
  const navigate = useNavigate();
  return (
    <div>
      <TestCatalogScreen onSwitchToPanels={() => navigate("/catalog/panels")} />
    </div>
  );
}

function TestPanelsWrapper(): JSX.Element {
  const navigate = useNavigate();
  return (
    <div>
      <TestPanelsScreen onSwitchToTests={() => navigate("/catalog/tests")} />
    </div>
  );
}

function InvoicesListWrapper(): JSX.Element {
  const location = useLocation();
  const { openInvoice, openNew, listRevision } = useInvoiceDrawer();
  const handledPatientRef = useRef<string | null>(null);

  // Deep link from PatientRegistrationSuccessModal ("+ Create Invoice Now"):
  // open the New Invoice drawer with that patient already selected, then
  // clean the one-shot query so closing the drawer does not re-open it.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const patientId =
      params.get("createForPatientId") || params.get("patientId");
    if (!patientId || handledPatientRef.current === patientId) return;
    handledPatientRef.current = patientId;
    openNew(patientId);
    window.history.replaceState(window.history.state, "", "/invoices");
  }, [location.search, openNew]);

  // Refresh the list behind the drawer after a create.
  return (
    <div>
      <InvoicesListScreen
        key={listRevision}
        onNewInvoice={() => openNew()}
        onSelectInvoice={(id) => openInvoice(id)}
      />
    </div>
  );
}

/**
 * Direct load of /invoices/:id shows the list with the record drawer already
 * open, exactly like /patients/:id.
 */
function InvoiceDetailRouteWrapper(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const { openInvoice, openNew } = useInvoiceDrawer();

  useEffect(() => {
    if (id) openInvoice(id);
  }, [id, openInvoice]);

  return (
    <div>
      <InvoicesListScreen
        onNewInvoice={() => openNew()}
        onSelectInvoice={(id) => openInvoice(id)}
      />
    </div>
  );
}

/**
 * Full invoice page: payment, refund and cancel live here. The record drawer
 * links to it from Record payment, so those money flows stay on one screen.
 */

/**
 * Print window for one invoice. Deliberately registered outside the tenant
 * shell (see the route list below): no sidebar, top bar, drawer or app
 * chrome, so window.print() on this route emits receipt content only.
 */
function InvoicePrintWrapper(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  return <InvoicePrintScreen invoiceId={id ?? ""} />;
}

/** Day Close is an Owner/Manager control; everyone else lands on the dashboard. */
function DayCloseRouteWrapper(): JSX.Element {
  const user = useAuthStore((state) => state.user);
  if (user?.role !== "owner" && user?.role !== "manager") {
    return <Navigate to="/" replace />;
  }
  return <DayCloseScreen />;
}

function SamplesListWrapper(): JSX.Element {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const canCollect = canAccessPath(user?.role, "/samples/collect/step1");
  return (
    <div>
      <SampleAccessioningListScreen
        onSelectSample={(id) => navigate(`/samples/${id}`)}
        onCollectNew={
          canCollect ? () => navigate("/samples/collect/step1") : undefined
        }
        onPrintLabels={(ids) => {
          if (ids.length === 1 && ids[0]) {
            navigate(`/samples/${ids[0]}/label`);
          } else if (ids.length > 1) {
            navigate(
              `/samples/labels?ids=${encodeURIComponent(ids.join(","))}`,
            );
          }
        }}
      />
    </div>
  );
}

function CollectSampleStep1Wrapper(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);

  if (user && !canAccessPath(user.role, "/samples/collect/step1")) {
    return (
      <Navigate
        to="/samples"
        replace
        state={{ error: "You do not have permission to collect samples." }}
      />
    );
  }

  const stateDraft = (
    location.state as { draft?: SampleCollectionDraft } | undefined
  )?.draft;
  const queryParams = new URLSearchParams(location.search);
  const invoiceIdParam =
    queryParams.get("invoice") ||
    queryParams.get("invoice_id") ||
    stateDraft?.invoice_id ||
    undefined;

  return (
    <div>
      <CollectSampleStep1Screen
        preselectedInvoiceId={invoiceIdParam}
        initialDraft={stateDraft}
        onCancel={() => navigate("/samples")}
        onContinue={(draft) => {
          navigate("/samples/collect/step2", { state: { draft } });
        }}
      />
    </div>
  );
}

function CollectSampleStep2Wrapper(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);

  if (user && !canAccessPath(user.role, "/samples/collect/step2")) {
    return (
      <Navigate
        to="/samples"
        replace
        state={{ error: "You do not have permission to collect samples." }}
      />
    );
  }

  const stateDraft = (
    location.state as { draft?: SampleCollectionDraft } | undefined
  )?.draft;

  if (!stateDraft) {
    return <Navigate to="/samples/collect/step1" replace />;
  }

  return (
    <div>
      <CollectSampleStep2Screen
        draft={stateDraft}
        onBack={() =>
          navigate("/samples/collect/step1", { state: { draft: stateDraft } })
        }
        onPrintLabel={(sampleId) => navigate(`/samples/${sampleId}/label`)}
        onViewDetails={(sampleId) => navigate(`/samples/${sampleId}`)}
        onCollectAnother={() => navigate("/samples/collect/step1")}
        onClose={() => navigate("/samples")}
      />
    </div>
  );
}

function SampleDetailWrapper(): JSX.Element {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  return (
    <div>
      <SampleDetailScreen
        sampleId={id || ""}
        onBack={() => navigate("/samples")}
        onPrintLabel={(sampleId) => navigate(`/samples/${sampleId}/label`)}
        onViewPatient={(patientId) => navigate(`/patients/${patientId}`)}
      />
    </div>
  );
}

function SampleLabelWrapper(): JSX.Element {
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  return (
    <div>
      <SampleLabelScreen
        sampleId={id || ""}
        onBack={() => navigate(`/samples/${id}`)}
      />
    </div>
  );
}

function SampleLabelsBulkWrapper(): JSX.Element {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const rawIds = searchParams.get("ids") || "";
  const sampleIds = rawIds
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

  return (
    <div>
      <SampleLabelScreen
        sampleIds={sampleIds}
        onBack={() => navigate("/samples")}
      />
    </div>
  );
}

function WorklistWrapper(): JSX.Element {
  return (
    <div>
      <WorklistScreen />
    </div>
  );
}

function ResultEntryWrapper(): JSX.Element {
  return (
    <div>
      <ResultEntryScreen />
    </div>
  );
}

function ApprovalsQueueWrapper(): JSX.Element {
  return (
    <div>
      <ApprovalsQueueScreen />
    </div>
  );
}

function ResultDetailWrapper(): JSX.Element {
  return (
    <div>
      <ResultDetailScreen />
    </div>
  );
}

function AmendResultWrapper(): JSX.Element {
  return (
    <div>
      <AmendResultScreen />
    </div>
  );
}

function ReportsListWrapper(): JSX.Element {
  return (
    <div>
      <ReportsListScreen />
    </div>
  );
}

function ReportDetailWrapper(): JSX.Element {
  return (
    <div>
      <ReportDetailScreen />
    </div>
  );
}

function PatientReportAccessWrapper(): JSX.Element {
  return <PatientReportAccessScreen />;
}

function LinkExpiredWrapper(): JSX.Element {
  return <LinkExpiredScreen />;
}

function ExceptionsWrapper(): JSX.Element {
  return (
    <div>
      <ExceptionsScreen />
    </div>
  );
}

/* Admin Foundation screens: no wrapper background — the shell's
   --color-bg page shows through (locked #EAECEC / dark page token).
   The old bg-slate-50 wrappers broke the locked palette in light and
   relied on the legacy dark safety net in dark mode. */

function BranchesWrapper(): JSX.Element {
  return (
    <div>
      <BranchesScreen />
    </div>
  );
}

function TenantSettingsWrapper(): JSX.Element {
  return (
    <div>
      <TenantSettingsScreen />
    </div>
  );
}

function HelpWrapper(): JSX.Element {
  return (
    <div>
      <HelpScreen />
    </div>
  );
}

function ConnectedServicesWrapper(): JSX.Element {
  return (
    <div>
      <ConnectedServicesScreen />
    </div>
  );
}

function PartnersListWrapper(): JSX.Element {
  return (
    <div>
      <PartnersListScreen />
    </div>
  );
}

function PartnerDetailWrapper(): JSX.Element {
  return (
    <div>
      <PartnerDetailScreen />
    </div>
  );
}

function RulesWrapper(): JSX.Element {
  return (
    <div>
      <RulesScreen />
    </div>
  );
}

function LedgerWrapper(): JSX.Element {
  return (
    <div>
      <LedgerScreen />
    </div>
  );
}

function PartnerDashboardWrapper(): JSX.Element {
  return (
    <div>
      <PartnerDashboardScreen />
    </div>
  );
}

function SettlementsWrapper(): JSX.Element {
  return (
    <div>
      <SettlementsScreen />
    </div>
  );
}

function SettlementDetailWrapper(): JSX.Element {
  return (
    <div>
      <SettlementDetailScreen />
    </div>
  );
}

/**
 * Platform (Super Admin) shell: guard + sidebar around a Phase 1 screen.
 * Host separation is enforced by Caddy; this is the client-side UX guard.
 */
function PlatformShell({ children }: { children: JSX.Element }): JSX.Element {
  const { pathname } = useLocation();
  return (
    <PlatformGuard>
      <PlatformLayout>
        <ConsoleErrorBoundary key={pathname}>{children}</ConsoleErrorBoundary>
      </PlatformLayout>
    </PlatformGuard>
  );
}

/**
 * Keeps <html lang/dir> and the theme correct as the user moves between the
 * tenant SPA and the apex Platform console. The platform console is
 * English-only forever and must never inherit a tenant's RTL preference.
 */
function DocumentSync(): null {
  const location = useLocation();
  const { setScope } = useTheme();
  useEffect(() => {
    applyDocumentLanguage(
      isPlatformRoute(location.pathname) ? "en" : i18n.language,
    );
    setScope(themeScopeOf(location.pathname));
  }, [location.pathname, setScope]);
  return null;
}

function App(): JSX.Element {
  // Boot gate: the access token is memory-only, so a reload must silently
  // rebuild the session from the httpOnly refresh cookie *before* any
  // protected route (and its first API call) renders. Whose address this is
  // decides which screens exist here: a lab's, the platform's, or none.
  const [address, setAddress] = useState<AddressOwner | null>(null);

  useEffect(() => answerTabPings(), []);
  useEffect(
    () =>
      useAuthStore.subscribe((state, previous) =>
        followSession(
          Boolean(state.accessToken),
          Boolean(previous.accessToken),
        ),
      ),
    [],
  );

  useEffect(() => {
    let active = true;
    const path = window.location.pathname;
    // The apex platform console has its own refresh cookie and session family;
    // restoring the staff session there only produces a spurious 401.
    const onConsole = isPlatformRoute(path);
    // Account setup and password reset never touch a session, not even a
    // restore: the person doing it is often not the one signed in on this PC.
    const isAccountRoute = /^\/(platform-)?(enroll|reset-password)\/?$/.test(
      path,
    );

    const restore = async (owner: AddressOwner): Promise<boolean> => {
      if (onConsole) {
        return Boolean(await refreshSession("platform", { silent: true }));
      }
      // No lab here, so there is no staff session to look for.
      if (owner.kind === "platform") return false;
      if (!(await tabMayResume())) {
        // The last signed-in tab was closed: end that session for good.
        await defaultAuthService.logout().catch(() => undefined);
        return false;
      }
      return Boolean(await refreshSession("staff", { silent: true }));
    };

    const boot = async (): Promise<void> => {
      const owner = await fetchAddressOwner();
      if (!active) return;
      // The console is on the platform's own address only. A lab's address
      // shows that lab's sign-in.
      if (owner.kind === "lab" && onConsole) {
        window.location.replace("/login");
        return;
      }
      if (
        owner.kind !== "nobody" &&
        !useAuthStore.getState().accessToken &&
        !isAccountRoute
      ) {
        const restored = await restore(owner).catch(() => false);
        if (!active) return;
        const isPublicRoute =
          owner.kind === "platform" ||
          onConsole ||
          path.startsWith("/login") ||
          path.startsWith("/report-access") ||
          path.startsWith("/link-expired");
        if (!restored && !isPublicRoute) {
          // No restored session on a first visit is not an expiry.
          window.location.replace("/login");
          return;
        }
      }
      setAddress(owner);
    };
    void boot();

    return () => {
      active = false;
    };
  }, []);

  if (!address) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--color-well)] text-sm text-[color:var(--color-text-muted)]">
        Restoring session…
      </div>
    );
  }

  if (address.kind === "nobody") return <AddressNotice kind="no-lab" />;

  // An unknown owner (the server could not be asked) keeps every screen.
  const labRoutes = address.kind !== "platform" && (
    <>
      {/* Unauthenticated Auth & Public Access Routes */}
      <Route path="/login" element={<StaffLoginWrapper />} />
      <Route path="/enroll" element={<EnrollScreen />} />
      <Route path="/reset-password" element={<ResetPasswordScreen />} />
      <Route path="/login/2fa" element={<TwoFactorAuthWrapper />} />
      <Route path="/login/enroll" element={<TenantEnrollScreen />} />
      <Route
        path="/report-access/:token"
        element={<PatientReportAccessWrapper />}
      />
      <Route path="/link-expired" element={<LinkExpiredWrapper />} />

      {/* Authenticated Tenant Shell */}
      <Route element={<TenantLayout />}>
        <Route path="/" element={<HomeScreen />} />
        <Route
          path="/approvals"
          element={<Navigate to="/results/approvals" replace />}
        />
        <Route
          path="/catalog"
          element={<Navigate to="/catalog/tests" replace />}
        />
        <Route
          path="/settings"
          element={<Navigate to="/settings/tenant" replace />}
        />
        <Route path="/patients" element={<PatientListWrapper />} />
        <Route path="/inbox" element={<InboxScreen />} />
        {/* The register form, the edit form and history are drawers/tabs on
              the list now; the old page addresses open that drawer. */}
        <Route
          path="/patients/new"
          element={<PatientListWrapper registerOnLoad />}
        />
        <Route path="/patients/:id" element={<PatientDetailRouteWrapper />} />
        <Route
          path="/patients/:id/edit"
          element={<PatientDetailRouteWrapper />}
        />
        <Route
          path="/patients/:id/history"
          element={<PatientDetailRouteWrapper tab="history" />}
        />
        <Route path="/catalog/tests" element={<TestCatalogWrapper />} />
        <Route path="/catalog/panels" element={<TestPanelsWrapper />} />
        <Route path="/settings/tests" element={<TestCatalogWrapper />} />
        <Route path="/settings/panels" element={<TestPanelsWrapper />} />
        <Route path="/invoices" element={<InvoicesListWrapper />} />
        {/* New invoice is a drawer; the old page route opens it. */}
        <Route
          path="/invoices/new"
          element={
            <Navigate to="/invoices" replace state={{ openNewInvoice: true }} />
          }
        />
        <Route path="/invoices/:id" element={<InvoiceDetailRouteWrapper />} />
        <Route path="/billing/day-close" element={<DayCloseRouteWrapper />} />

        {/* Samples Management Suite (Screens 16–20) */}
        <Route path="/samples" element={<SamplesListWrapper />} />
        <Route
          path="/samples/collect/step1"
          element={<CollectSampleStep1Wrapper />}
        />
        <Route
          path="/samples/collect/step2"
          element={<CollectSampleStep2Wrapper />}
        />
        <Route
          path="/samples/new"
          element={<Navigate to="/samples/collect/step1" replace />}
        />
        <Route path="/samples/labels" element={<SampleLabelsBulkWrapper />} />
        <Route path="/samples/:id" element={<SampleDetailWrapper />} />
        <Route path="/samples/:id/label" element={<SampleLabelWrapper />} />

        {/* Results Management Suite (Screens 21–25) */}
        <Route path="/worklist" element={<WorklistWrapper />} />
        <Route path="/results" element={<Navigate to="/worklist" replace />} />
        <Route
          path="/results/entry/:sampleId"
          element={<ResultEntryWrapper />}
        />
        <Route path="/results/approvals" element={<ApprovalsQueueWrapper />} />
        <Route path="/results/:id/amend" element={<AmendResultWrapper />} />
        <Route path="/results/:id" element={<ResultDetailWrapper />} />

        {/* Reports & Exceptions Suite (Screens 26–30) */}
        <Route path="/reports" element={<ReportsListWrapper />} />
        <Route path="/reports/:id" element={<ReportDetailWrapper />} />
        <Route path="/exceptions" element={<ExceptionsWrapper />} />

        {/* Settings & Referral Partners Suite (Screens 33–37) */}
        <Route path="/settings/branches" element={<BranchesWrapper />} />
        <Route path="/settings/tenant" element={<TenantSettingsWrapper />} />
        {/* Account & Security merged into Settings > Security (locked
              2026-12-01): the old deep link keeps working via redirect. */}
        <Route
          path="/settings/account"
          element={<Navigate to="/settings/tenant?tab=security" replace />}
        />
        {/* Data Export became the Settings > Data tab. */}
        <Route
          path="/settings/exports"
          element={<Navigate to="/settings/tenant?tab=data" replace />}
        />
        <Route
          path="/settings/integrations"
          element={<ConnectedServicesWrapper />}
        />
        <Route path="/settings/staff" element={<StaffScreen />} />
        <Route path="/help" element={<HelpWrapper />} />
        <Route path="/partners" element={<PartnersListWrapper />} />
        <Route path="/partners/ledger" element={<LedgerWrapper />} />
        <Route path="/partners/:id/rules" element={<RulesWrapper />} />
        <Route
          path="/partners/:id/dashboard"
          element={<PartnerDashboardWrapper />}
        />
        <Route path="/partners/:id" element={<PartnerDetailWrapper />} />

        {/* Settlements Suite (Screens 41–42) */}
        <Route path="/settlements" element={<SettlementsWrapper />} />
        <Route path="/settlements/:id" element={<SettlementDetailWrapper />} />
      </Route>

      {/* Standalone invoice print window — intentionally outside the
            tenant shell so no app chrome is ever printed. */}
      <Route path="/invoices/:id/print" element={<InvoicePrintWrapper />} />
    </>
  );

  const platformRoutes = address.kind !== "lab" && (
    <>
      {/* Platform Master Dashboard — Phase 1 (Command & Tenants) */}
      <Route
        path="/platform"
        element={<Navigate to="/platform/overview" replace />}
      />
      <Route path="/platform/login" element={<PlatformLoginScreen />} />
      <Route path="/platform/login/2fa" element={<PlatformTotpScreen />} />
      <Route
        path="/platform/forgot-password"
        element={<PlatformForgotPasswordScreen />}
      />
      {/* The operator emails link to these two. */}
      <Route path="/platform-enroll" element={<PlatformInviteScreen />} />
      <Route
        path="/platform-reset-password"
        element={<PlatformResetPasswordScreen />}
      />
      <Route
        path="/platform/enroll"
        element={
          <PlatformGuard>
            <PlatformEnrollScreen />
          </PlatformGuard>
        }
      />
      <Route
        path="/platform/overview"
        element={
          <PlatformShell>
            <OverviewScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/tenants"
        element={
          <PlatformShell>
            <LabsListScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/tenants/new"
        element={
          <PlatformShell>
            <ProvisionScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/tenants/:id"
        element={
          <PlatformShell>
            <LabDetailScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/subscriptions"
        element={
          <PlatformShell>
            <SubscriptionsScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/subscriptions/:id"
        element={
          <PlatformShell>
            <SubscriptionDetailScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/access"
        element={
          <PlatformShell>
            <AccessControlScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/access/:tenantId"
        element={
          <PlatformShell>
            <AccessControlScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/users"
        element={
          <PlatformShell>
            <UsersScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/demo-requests"
        element={
          <PlatformShell>
            <DemoRequestsScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/demo-requests/:id"
        element={
          <PlatformShell>
            <DemoRequestDetailScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/health"
        element={
          <PlatformShell>
            <HealthScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/audit"
        element={
          <PlatformShell>
            <AuditLogScreen />
          </PlatformShell>
        }
      />
      <Route
        path="/platform/settings"
        element={
          <PlatformShell>
            <SettingsScreen />
          </PlatformShell>
        }
      />
    </>
  );

  return (
    <BrowserRouter>
      <DocumentSync />
      <Routes>
        {labRoutes}
        {address.kind === "platform" && (
          <>
            <Route path="/" element={<MarketingPage />} />
            {/* Staff sign in at their own lab's address. */}
            <Route path="/login" element={<AddressNotice kind="use-lab" />} />
          </>
        )}
        {platformRoutes}

        {/* Task 14 (10 Dec 2026 audit): these are dev-only preview routes —
            import.meta.env.DEV is false in a production build, so they
            don't register and the catch-all below serves instead. */}
        {import.meta.env.DEV && (
          <>
            <Route path="/screens" element={<ScreenCatalogViewer />} />
            <Route
              path="/screens/:screenId"
              element={<ScreenCatalogViewer />}
            />
          </>
        )}
        <Route
          path="*"
          element={<NotFoundScreen onLab={address.kind !== "platform"} />}
        />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
