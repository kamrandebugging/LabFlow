import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { ThemeToggle } from "../../components/ui/ThemeToggle";
import { useDialogFocus } from "../../lib/dialogFocus";
import { usePlatformAuthStore } from "./platformAuthStore";
import { operatorRoleLabel } from "./operatorRoles";
import { useLabSearch } from "./useLabSearch";

interface NavItem {
  name: string;
  path: string;
  icon: string;
}

const NAV_ITEMS: NavItem[] = [
  { name: "Overview", path: "/platform/overview", icon: "dashboard" },
  { name: "Labs", path: "/platform/tenants", icon: "biotech" },
  {
    name: "Subscriptions",
    path: "/platform/subscriptions",
    icon: "payments",
  },
  {
    name: "Access",
    path: "/platform/access",
    icon: "admin_panel_settings",
  },
  { name: "Users", path: "/platform/users", icon: "group" },
  {
    name: "Demo Requests",
    path: "/platform/demo-requests",
    icon: "contact_page",
  },
  {
    name: "Health",
    path: "/platform/health",
    icon: "monitor_heart",
  },
  {
    name: "Audit Log",
    path: "/platform/audit",
    icon: "receipt_long",
  },
  {
    name: "Settings",
    path: "/platform/settings",
    icon: "settings",
  },
];

function LabSearch(): JSX.Element {
  const { text, setText, submit } = useLabSearch();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k")
        return;
      // A dialog keeps the focus until it is closed.
      if (document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <form
      role="search"
      className="relative w-full min-w-0 max-w-md"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <span
        aria-hidden="true"
        className="material-symbols-outlined absolute left-space-sm top-1/2 -translate-y-1/2 text-outline text-[18px]"
      >
        search
      </span>
      <input
        ref={inputRef}
        className="w-full h-8 pl-8 pr-2 md:pr-16 bg-surface-container-low text-on-surface placeholder:text-outline border border-outline-variant/60 rounded font-body-sm text-body-sm focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
        placeholder="Search labs"
        aria-label="Search labs by name, short name or city"
        title="Search labs by name, short name or city"
        aria-keyshortcuts="Control+K"
        type="text"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <kbd className="hidden md:block absolute right-space-xs top-1/2 -translate-y-1/2 px-space-xs py-space-2xs bg-surface-container-lowest border border-outline-variant/60 rounded font-code-sm text-code-sm text-outline">
        Ctrl+K
      </kbd>
    </form>
  );
}

export function PlatformLayout({
  children,
}: {
  children: React.ReactNode;
}): JSX.Element {
  const location = useLocation();
  const navigate = useNavigate();
  const platformUser = usePlatformAuthStore((state) => state.platformUser);
  const logout = usePlatformAuthStore((state) => state.logout);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useDialogFocus<HTMLElement>(menuOpen, () =>
    setMenuOpen(false),
  );

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate("/platform/login");
  };

  return (
    <div className="bg-surface font-body-md text-on-surface antialiased min-h-screen">
      {menuOpen ? (
        <div
          aria-hidden="true"
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        />
      ) : null}

      {/* Sidebar: fixed on a desktop, folded away on a narrow screen. */}
      <aside
        ref={menuRef}
        id="console-menu"
        className={`fixed left-0 top-0 h-full w-64 overflow-y-auto bg-inverse-surface border-r border-outline-variant/40 z-50 flex flex-col justify-between select-none lg:visible lg:translate-x-0 ${
          menuOpen ? "translate-x-0" : "invisible -translate-x-full"
        }`}
      >
        <div className="flex flex-col">
          {/* Brand Header */}
          <div className="h-14 px-space-md flex items-center justify-between border-b border-white/10 bg-inverse-surface">
            <Link
              to="/platform/overview"
              className="flex items-center gap-space-sm"
            >
              <img
                src="/logo.svg"
                alt="LabFlow Platform Logo"
                className="h-8 w-8 object-contain rounded"
              />
              <span className="font-headline-sm text-headline-sm text-inverse-on-surface tracking-tight">
                LabFlow
              </span>
            </Link>
            <span className="bg-primary-container text-on-primary-container font-code-sm text-[11px] uppercase px-space-xs py-space-2xs rounded tracking-wider font-semibold">
              PLATFORM
            </span>
          </div>

          {/* Navigation Links */}
          <nav
            aria-label="Console"
            className="flex flex-col gap-space-2xs px-space-sm mt-space-sm"
          >
            {NAV_ITEMS.map((item) => {
              const isActive =
                location.pathname === item.path ||
                (item.path === "/platform/tenants" &&
                  location.pathname.startsWith("/platform/tenants"));

              return (
                <Link
                  key={item.path}
                  to={item.path}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex items-center px-space-sm py-space-xs rounded transition-colors ${
                    isActive
                      ? "bg-primary-container text-on-primary-container font-label-md shadow-sm"
                      : "text-inverse-on-surface/80 hover:bg-white/5 hover:text-inverse-on-surface"
                  }`}
                >
                  <div className="flex items-center gap-space-sm">
                    <span className="material-symbols-outlined text-[18px]">
                      {item.icon}
                    </span>
                    <span className="font-label-md text-label-md">
                      {item.name}
                    </span>
                  </div>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="p-space-md border-t border-white/10 bg-inverse-surface">
          <div className="flex items-center justify-between text-inverse-on-surface/80 font-code-sm text-code-sm">
            <span className="uppercase tracking-wider">Platform</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="lg:pl-64">
        {/* Fixed Top Bar */}
        <header className="fixed top-0 left-0 lg:left-64 right-0 h-14 bg-surface-container-lowest border-b border-outline-variant/40 z-30 flex items-center justify-between gap-space-sm px-space-md lg:px-space-xl">
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-controls="console-menu"
            onClick={() => setMenuOpen(true)}
            className="lg:hidden shrink-0 w-9 h-9 rounded flex items-center justify-center text-on-surface hover:bg-surface-container-low"
          >
            <span className="material-symbols-outlined">menu</span>
          </button>
          <LabSearch />

          <div className="flex shrink-0 items-center gap-space-sm lg:gap-space-lg">
            <ThemeToggle />
            {/* Operator User Block */}
            <div className="flex items-center gap-space-md md:border-l border-outline-variant/40 md:pl-space-lg">
              <div className="hidden md:flex flex-col text-right">
                <span className="font-title-sm text-title-sm text-on-surface">
                  {platformUser?.email.split("@")[0]}
                </span>
                <span className="font-label-sm text-label-sm text-outline">
                  {operatorRoleLabel(platformUser?.role)}
                </span>
              </div>
              <button
                onClick={handleLogout}
                type="button"
                title="Sign Out"
                aria-label="Sign out"
                className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center hover:bg-primary/90 transition-colors shadow-sm"
              >
                <span className="material-symbols-outlined text-[18px]">
                  logout
                </span>
              </button>
            </div>
          </div>
        </header>

        {/* Content Body */}
        <main className="w-full pt-14 min-h-screen bg-surface px-space-md lg:px-space-xl pb-space-lg">
          {children}
        </main>
      </div>
    </div>
  );
}
