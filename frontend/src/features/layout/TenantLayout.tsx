import type { ReactElement } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";

import { useAuthStore } from "../auth/authStore";
import {
  canAccessPath,
  isRoleEnabled,
  navForRole,
  needsTotpEnrolment,
  roleHome,
  type NavItem,
} from "../auth/access";
import {
  dismissNotice,
  isNoticeDismissed,
  type PostLoginNoticeKind,
} from "../auth/postLoginNotice";
import { fetchTenantContext, getSubdomainTenant } from "../auth/tenantContext";
import { ForcedPasswordChangeScreen } from "../auth/ForcedPasswordChangeScreen";
import { StepUpDialog } from "../auth/StepUpDialog";
import { PostLoginNotice } from "../../components/ui/PostLoginNotice";
import { useTheme } from "../../theme/themeContext";
import { partnersService } from "../partners/partnersService";
import { TriageBadge } from "../../components/ui/triage";
import { worstTone } from "../reports/exceptionModel";
import {
  refreshExceptions,
  resetExceptionsFeed,
  useExceptionsFeed,
} from "../reports/exceptionsFeed";
import { clearNotifications } from "../results/resultsNotifications";
import { resultsService } from "../results/resultsService";
import { LanguageSwitcher } from "../../components/LanguageSwitcher";
import { ResultsNotificationBell } from "../results/ResultsNotificationBell";
import { revealThemeChange } from "../../lib/motion";
import { queryClient } from "../../lib/queryClient";
import { inboxService } from "../inbox/inboxService";
import { LIST_POLL_MS } from "../inbox/inboxTime";
import { PatientsDrawerProvider } from "../patients/PatientDrawerHost";
import { InvoiceDrawerProvider } from "../billing/InvoiceDrawerHost";
import { FeatureOff, LabStatusBanner } from "./LabNotice";
import { switchedOffFeature, useLabStatus } from "./labStatus";
import { PageTransition } from "./PageTransition";
import { useOnline } from "./useOnline";
import styles from "./TenantLayout.module.css";

const DESK_PATHS = [
  "/",
  "/patients",
  "/inbox",
  "/invoices",
  "/samples",
  "/worklist",
  "/results/approvals",
  "/exceptions",
];

const cx = (...names: Array<string | false | undefined>): string =>
  names.filter(Boolean).join(" ");

const CONTROL_PATHS = [
  "/catalog",
  "/settings/staff",
  "/reports",
  "/settings/tenant",
  "/settings",
  "/settlements",
  "/billing/day-close",
  "/partners",
  "/settings/branches",
  "/settings/integrations",
];

export function TenantLayout(): ReactElement {
  const { t } = useTranslation(["common", "auth"]);
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((state) => state.user);
  const accessToken = useAuthStore((state) => state.accessToken);
  const logout = useAuthStore((state) => state.logout);
  const canCreateInvoice =
    user?.role === "owner" ||
    user?.role === "manager" ||
    user?.role === "reception";
  const { resolved, setPreference } = useTheme();

  const [tenantName, setTenantName] = useState<string | null>(null);
  const [tenantCity, setTenantCity] = useState<string>("");
  const [noticeDismissedLocally, setNoticeDismissedLocally] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const online = useOnline();
  const [badges, setBadges] = useState({
    pendingApprovals: 0,
    draftSettlements: 0,
  });
  const { data: exceptions } = useExceptionsFeed();

  const displayName = useMemo(() => {
    return user?.display_name || user?.name || user?.email || t("role.staff");
  }, [user, t]);

  const userInitials = useMemo(() => {
    const source = displayName.trim();
    const parts = source.split(/\s+/);
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }, [displayName]);

  const userRole = useMemo(() => {
    if (!user?.role) return t("role.staff");
    return t(`role.${user.role}`);
  }, [user?.role, t]);

  const labStatus = useLabStatus(true);
  const settlementsOn = labStatus?.features?.settlements !== false;
  const offFeature = switchedOffFeature(location.pathname, labStatus);

  const navigation = useMemo(() => {
    const nav = navForRole(user?.role, user?.enabled_roles);
    const isOn = (item: NavItem) => !switchedOffFeature(item.to, labStatus);
    return {
      operations: nav.operations.filter(isOn),
      management: nav.management.filter(isOn),
    };
  }, [user?.role, user?.enabled_roles, labStatus]);

  const canReadInbox = navigation.operations.some(
    (item) => item.to === "/inbox",
  );
  const { data: inbox } = useQuery(
    {
      queryKey: ["inbox", "summary"],
      queryFn: ({ signal }) => inboxService.summary(signal),
      enabled: Boolean(accessToken) && canReadInbox,
      refetchInterval: LIST_POLL_MS,
    },
    queryClient,
  );
  const inboxUnread = canReadInbox ? (inbox?.unread ?? 0) : 0;

  // Group permitted items Veyla-style: DESK (daily work) vs CONTROLS (config)
  const deskNav = useMemo(() => {
    const all = [...navigation.operations, ...navigation.management];
    return DESK_PATHS.map((path) =>
      all.find((item) => item.to === path),
    ).filter((item): item is NavItem => Boolean(item));
  }, [navigation]);

  const controlsNav = useMemo(() => {
    const all = [...navigation.operations, ...navigation.management];
    return CONTROL_PATHS.map((path) =>
      all.find((item) => item.to === path),
    ).filter((item): item is NavItem => Boolean(item));
  }, [navigation]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    void fetchTenantContext().then((info) => {
      if (!active) return;
      setTenantName(info?.name || getSubdomainTenant()?.name || "LabFlow");
      setTenantCity(info?.city || "");
    });

    const loadBadges = async () => {
      if (!accessToken) return;

      const roleEnabled = isRoleEnabled(user?.role, user?.enabled_roles);
      const canReadApprovals =
        roleEnabled && (user?.role === "owner" || user?.role === "pathologist");
      const canReadSettlements =
        settlementsOn &&
        roleEnabled &&
        (user?.role === "owner" || user?.role === "manager");
      // Shared with the bell and the Exceptions page, so all three agree.
      if (roleEnabled) void refreshExceptions();

      try {
        const [approvalsRes, stRes] = await Promise.allSettled([
          canReadApprovals
            ? resultsService.getApprovalsQueue(controller.signal)
            : Promise.resolve(null),
          canReadSettlements
            ? partnersService.getSettlements({
                status: "draft",
                signal: controller.signal,
              })
            : Promise.resolve(null),
        ]);

        let pendingApprovals = 0;
        if (approvalsRes.status === "fulfilled" && approvalsRes.value) {
          pendingApprovals = approvalsRes.value.length;
        }

        let draftSettlements = 0;
        if (stRes.status === "fulfilled" && stRes.value?.results) {
          draftSettlements = stRes.value.results.length;
        }

        if (active) {
          setBadges({ pendingApprovals, draftSettlements });
        }
      } catch {
        // Silent catch for resilience
      }
    };

    void loadBadges();

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    location.pathname,
    accessToken,
    user?.role,
    user?.enabled_roles,
    settlementsOn,
  ]);

  // The next person on this computer must not see this person's patients.
  useEffect(
    () => () => {
      resetExceptionsFeed();
      clearNotifications();
    },
    [user?.id],
  );

  // Escape closes the off-canvas menu and hands focus back to its button.
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setIsMobileMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isMobileMenuOpen]);

  // Circular reveal theme toggle — the shared helper owns the View
  // Transition, the clip-path origin and the reduced-motion fallback.
  const toggleTheme = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
      const next = resolved === "dark" ? "light" : "dark";
      revealThemeChange(
        { clientX: event.clientX, clientY: event.clientY },
        () => setPreference(next),
      );
    },
    [resolved, setPreference],
  );

  // Compute breadcrumb label
  const breadcrumb = useMemo(() => {
    const p = location.pathname;
    const desk = t("nav.section_desk");
    const controls = t("nav.section_controls");
    if (p === "/") return { section: desk, page: t("nav.home") };
    if (p.startsWith("/patients"))
      return { section: desk, page: t("nav.patients") };
    if (p.startsWith("/inbox")) return { section: desk, page: t("nav.inbox") };
    if (p.startsWith("/invoices"))
      return { section: desk, page: t("nav.invoices") };
    if (p.startsWith("/billing"))
      return { section: controls, page: t("nav.day_close") };
    if (p.startsWith("/samples"))
      return { section: desk, page: t("nav.samples") };
    if (p.startsWith("/worklist"))
      return { section: desk, page: t("nav.worklist") };
    // Task 21: result entry belongs to the worklist, not Approvals.
    if (p.startsWith("/results/entry"))
      return { section: desk, page: t("nav.worklist") };
    if (p.startsWith("/results"))
      return { section: desk, page: t("nav.approvals") };
    if (p.startsWith("/exceptions"))
      return { section: desk, page: t("nav.exceptions") };
    if (p.startsWith("/reports"))
      return { section: controls, page: t("nav.reports") };
    if (p.startsWith("/catalog"))
      return { section: controls, page: t("nav.catalog") };
    if (p.startsWith("/settings/staff"))
      return { section: controls, page: t("nav.staff") };
    if (p.startsWith("/settings/branches"))
      return { section: controls, page: t("nav.branches") };
    if (p.startsWith("/settings/integrations"))
      return { section: controls, page: t("nav.integrations") };
    if (p.startsWith("/help")) {
      const helpTab = new URLSearchParams(location.search).get("tab");
      const base = t("nav.help");
      // G-84: show the real tab label ("Contact us"), never the raw
      // lowercase query value ("contact").
      const tabLabel =
        helpTab === "contact"
          ? t("help:tab_contact")
          : helpTab === "whatsnew"
            ? t("help:tab_whatsnew")
            : helpTab === "guides"
              ? t("help:tab_guides")
              : null;
      return {
        section: desk,
        page: tabLabel ? `${base} / ${tabLabel}` : base,
      };
    }
    if (p.startsWith("/settings")) {
      // Desk / Settings / [Tab] per the locked breadcrumb (no invented
      // "Trust & Safety desk" label). Tab names resolve through settings ns.
      const tab = new URLSearchParams(location.search).get("tab");
      const base = t("nav.settings");
      return {
        section: desk,
        page: tab ? `${base} / ${t(`settings:screen.tab_${tab}`, base)}` : base,
      };
    }
    if (p.startsWith("/settlements"))
      return { section: controls, page: t("nav.settlements") };
    if (p.startsWith("/partners"))
      return { section: controls, page: t("nav.partners") };
    return { section: desk, page: t("nav.overview") };
  }, [location.pathname, location.search, t]);

  if (!accessToken || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!isRoleEnabled(user.role, user.enabled_roles)) {
    return <Navigate to="/login" replace />;
  }

  if (user && !canAccessPath(user.role, location.pathname)) {
    return <Navigate to={roleHome(user.role)} replace />;
  }

  // 10 Dec 2026 decision (replaces old D1/D2): a temp password and, for
  // Owner/Manager, missing TOTP enrolment are hard blocks, not a dismissible
  // notice — the backend rejects every other route while either is true.
  if (user.must_change_password) {
    return <ForcedPasswordChangeScreen />;
  }
  if (needsTotpEnrolment(user.role, user.totp_enabled)) {
    return <Navigate to="/login/enroll" replace />;
  }

  const handleLogout = async (): Promise<void> => {
    await logout();
    navigate("/login", { replace: true });
  };

  // Reaching here means must_change_password is false and, if TOTP is
  // mandatory for this role, it's already enrolled — so a remaining missing
  // enrolment is for an optional-TOTP role and stays a dismissible reminder.
  const noticeKind: PostLoginNoticeKind | null = !user.totp_enabled
    ? "totp"
    : null;
  const showNotice =
    noticeKind !== null &&
    !noticeDismissedLocally &&
    !isNoticeDismissed(noticeKind, user.id);

  const isLinkActive = (to: string) => {
    if (to === "/") {
      return location.pathname === "/";
    }
    if (to === "/settings") {
      return (
        location.pathname === "/settings" ||
        location.pathname === "/settings/tenant"
      );
    }
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  // The off-canvas menu always shows labels; collapsing is a desktop choice.
  const collapsed = isSidebarCollapsed && !isMobileMenuOpen;

  const badgeFor = (
    to: string,
  ): { count: number; label: string; tone?: string } | null => {
    if (to === "/inbox" && inboxUnread > 0) {
      return {
        count: inboxUnread,
        label: t("topbar.badge_inbox", { count: inboxUnread }),
        tone: styles.badgeAttention,
      };
    }
    if (to === "/results/approvals" && badges.pendingApprovals > 0) {
      return {
        count: badges.pendingApprovals,
        label: t("topbar.badge_approvals", { count: badges.pendingApprovals }),
        tone: styles.badgeAttention,
      };
    }
    if (to === "/settlements" && badges.draftSettlements > 0) {
      return {
        count: badges.draftSettlements,
        label: t("topbar.badge_settlements", {
          count: badges.draftSettlements,
        }),
      };
    }
    return null;
  };

  const renderNavLink = (item: NavItem): ReactElement => {
    const active = isLinkActive(item.to);
    const label = t(`nav.${item.labelKey}`);
    const badge = badgeFor(item.to);
    return (
      <Link
        key={item.to}
        to={item.to}
        title={collapsed ? label : undefined}
        aria-label={collapsed ? label : undefined}
        aria-current={active ? "page" : undefined}
        onClick={() => setIsMobileMenuOpen(false)}
        className={cx(styles.navLink, active && styles.navLinkActive)}
      >
        <span
          aria-hidden="true"
          className={cx("material-symbols-outlined", styles.icon)}
        >
          {item.icon}
        </span>
        {collapsed ? null : <span className={styles.navText}>{label}</span>}
        {item.to === "/exceptions" && exceptions ? (
          <TriageBadge
            count={exceptions.counts.total}
            tone={worstTone(exceptions.counts)}
            label={t("topbar.badge_exceptions", {
              count: exceptions.counts.total,
            })}
            className={collapsed ? styles.triageBadgeCollapsed : undefined}
          />
        ) : null}
        {badge ? (
          <span title={badge.label} className={cx(styles.badge, badge.tone)}>
            {badge.count}
          </span>
        ) : null}
      </Link>
    );
  };

  const renderNavSection = (
    label: string,
    items: NavItem[],
  ): ReactElement | null =>
    items.length === 0 ? null : (
      <div className={styles.navSection}>
        {collapsed ? null : <p className={styles.navLabel}>{label}</p>}
        <nav aria-label={label} className={styles.nav}>
          {items.map(renderNavLink)}
        </nav>
      </div>
    );

  const themeLabel =
    resolved === "dark"
      ? t("topbar.theme_to_light")
      : t("topbar.theme_to_dark");
  const collapseLabel = isSidebarCollapsed
    ? t("topbar.expand_sidebar")
    : t("topbar.collapse_sidebar");

  return (
    <div data-app-shell className={styles.shell}>
      {isMobileMenuOpen ? (
        <div
          aria-hidden="true"
          data-print-hide
          className={cx(styles.scrim, "lg:hidden")}
          onClick={() => setIsMobileMenuOpen(false)}
        />
      ) : null}

      <aside
        id="tenant-sidebar"
        data-print-hide
        className={cx(
          styles.sidebar,
          collapsed && styles.collapsed,
          isMobileMenuOpen && styles.sidebarOpen,
        )}
      >
        <div className={styles.brand}>
          <Link
            to="/"
            className={styles.brandLink}
            title={t("topbar.dashboard_title")}
            onClick={() => setIsMobileMenuOpen(false)}
          >
            <span className={styles.brandMark}>
              <svg
                aria-hidden="true"
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 3h6" />
                <path d="M10 3v6l-4.5 9.5A1.8 1.8 0 0 0 7.1 21h9.8a1.8 1.8 0 0 0 1.6-2.5L14 9V3" />
              </svg>
            </span>
            {collapsed ? null : (
              <span className={styles.brandText}>
                <span
                  dir="auto"
                  className={styles.brandName}
                  title={tenantName ?? undefined}
                >
                  {tenantName ?? "LabFlow"}
                </span>
                <span className={styles.brandTag}>{t("topbar.workspace")}</span>
              </span>
            )}
          </Link>

          <button
            type="button"
            onClick={() => setIsSidebarCollapsed((prev) => !prev)}
            aria-label={collapseLabel}
            title={collapseLabel}
            className={cx(styles.iconButton, styles.collapseButton)}
          >
            <span
              aria-hidden="true"
              className={cx(
                "material-symbols-outlined rtl:-scale-x-100",
                styles.icon,
              )}
            >
              {isSidebarCollapsed ? "chevron_right" : "chevron_left"}
            </span>
          </button>
        </div>

        <div className={styles.navScroll}>
          {renderNavSection(t("nav.section_desk"), deskNav)}
          {renderNavSection(t("nav.section_controls"), controlsNav)}
        </div>

        <div className={styles.sidebarFoot}>
          {renderNavLink({ to: "/help", labelKey: "help", icon: "help" })}

          <div className={styles.account}>
            <span className={styles.avatar} aria-hidden="true">
              {userInitials}
            </span>
            {collapsed ? null : (
              <div className={styles.accountText}>
                <p
                  dir="auto"
                  className={styles.accountName}
                  title={displayName}
                >
                  {displayName}
                </p>
                <p className={styles.accountRole}>{userRole}</p>
              </div>
            )}
            <button
              onClick={() => void handleLogout()}
              type="button"
              title={t("topbar.logout")}
              aria-label={t("topbar.logout")}
              className={styles.iconButton}
            >
              <span
                aria-hidden="true"
                className={cx(
                  "material-symbols-outlined rtl:-scale-x-100",
                  styles.icon,
                )}
              >
                logout
              </span>
            </button>
          </div>
        </div>
      </aside>

      <div className={styles.workspace}>
        <header data-print-hide className={styles.topbar}>
          <div className={styles.topStart}>
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setIsMobileMenuOpen((open) => !open)}
              className={cx(styles.iconButton, styles.menuButton)}
              aria-label={t("topbar.toggle_nav")}
              aria-expanded={isMobileMenuOpen}
              aria-controls="tenant-sidebar"
            >
              <span
                aria-hidden="true"
                className={cx("material-symbols-outlined", styles.icon)}
              >
                menu
              </span>
            </button>

            <nav
              aria-label={t("topbar.breadcrumb")}
              className={styles.breadcrumb}
            >
              <span className={styles.breadcrumbSection}>
                {breadcrumb.section}
                <span aria-hidden="true">{" / "}</span>
              </span>
              <span className={styles.breadcrumbPage}>{breadcrumb.page}</span>
            </nav>
          </div>

          <div className={styles.topEnd}>
            {/* Reflects the browser's real connection, not a fixed label. */}
            <span
              role="status"
              className={cx(
                styles.chip,
                styles.statusChip,
                !online && styles.offline,
              )}
            >
              <span aria-hidden="true" className={styles.statusDot} />
              <span>
                {online ? t("topbar.status_live") : t("topbar.status_offline")}
              </span>
            </span>

            <div className={styles.lang}>
              <LanguageSwitcher compact />
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={themeLabel}
              title={themeLabel}
              className={cx(styles.iconButton, styles.themeButton)}
            >
              <span
                aria-hidden="true"
                className={cx("material-symbols-outlined", styles.icon)}
              >
                {resolved === "dark" ? "light_mode" : "dark_mode"}
              </span>
            </button>

            <ResultsNotificationBell />

            {/* Shown only once the real lab name has loaded (G-69). */}
            {tenantName ? (
              <span className={cx(styles.chip, styles.tenantChip)}>
                <bdi className={styles.chipName}>{tenantName}</bdi>
                {tenantCity ? (
                  <bdi className={styles.chipMeta}>{tenantCity}</bdi>
                ) : null}
              </span>
            ) : null}

            {/* Only roles that can create an invoice see it (task 19). */}
            {canCreateInvoice ? (
              <button
                type="button"
                onClick={() =>
                  navigate("/invoices", { state: { openNewInvoice: true } })
                }
                aria-label={t("topbar.new_invoice")}
                title={t("topbar.new_invoice")}
                className={styles.newButton}
              >
                <span aria-hidden="true">+</span>
                <span className={styles.newLabel}>{t("topbar.new")}</span>
              </button>
            ) : null}
          </div>
        </header>

        <LabStatusBanner status={labStatus} />

        {/* Only the content area animates on navigation. */}
        <main data-app-main className={styles.content}>
          <PatientsDrawerProvider>
            <InvoiceDrawerProvider>
              {offFeature ? (
                <FeatureOff feature={offFeature} />
              ) : (
                <PageTransition />
              )}
            </InvoiceDrawerProvider>
          </PatientsDrawerProvider>
        </main>
      </div>

      <StepUpDialog />

      {/* Dismissible Post-Login Notice: optional-TOTP role reminder only.
          must_change_password and mandatory-TOTP are hard blocks above. */}
      {showNotice && noticeKind === "totp" && (
        <PostLoginNotice
          title={t("topbar.notice_totp_title")}
          body={t("topbar.notice_totp_body")}
          primaryLabel={t("topbar.notice_totp_action")}
          onPrimary={() => {
            dismissNotice("totp", user.id);
            setNoticeDismissedLocally(true);
            navigate("/settings/tenant?tab=security");
          }}
          onDismiss={() => {
            dismissNotice("totp", user.id);
            setNoticeDismissedLocally(true);
          }}
        />
      )}
    </div>
  );
}
