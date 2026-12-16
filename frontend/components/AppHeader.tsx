import Link from "next/link";
import { ROLE_HOME_PATH, ROLE_LABELS, ROLES, type Role, type SessionPayload } from "@shared/types";
import { SignOutButton } from "./SignOutButton";

interface AppHeaderProps {
  user: SessionPayload | null;
  activePath?: string;
  portalMode?: "PATIENT" | "STAFF";
}

interface PortalTheme {
  topBorder: string;
  brandBg: string;
  pillClasses: string;
  activeNavClasses: string;
  portalSubtitle: string;
  badgeText: string;
}

function getPortalTheme(role: Role | undefined, isStaffPortal: boolean): PortalTheme {
  if (role === ROLES.ADMIN) {
    return {
      topBorder: "border-t-4 border-t-[#065F46]",
      brandBg: "border-[#064E3B] bg-[#065F46]",
      pillClasses: "border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]",
      activeNavClasses: "bg-[#ECFDF5] text-[#065F46]",
      portalSubtitle: "Chain Administration · Network Control",
      badgeText: "Admin Portal",
    };
  }
  if (role === ROLES.FRONT_DESK) {
    return {
      topBorder: "border-t-4 border-t-[#C85A17]",
      brandBg: "border-[#9A3412] bg-[#C85A17]",
      pillClasses: "border-[#F3C8A8] bg-[#FDF4ED] text-[#9A3412]",
      activeNavClasses: "bg-[#FDF4ED] text-[#9A3412]",
      portalSubtitle: "Front Desk · Branch Reception",
      badgeText: "Reception Desk",
    };
  }
  if (role === ROLES.DOCTOR) {
    return {
      topBorder: "border-t-4 border-t-[#3730A3]",
      brandBg: "border-[#312E81] bg-[#3730A3]",
      pillClasses: "border-[#C7D2FE] bg-[#EEF2FF] text-[#3730A3]",
      activeNavClasses: "bg-[#EEF2FF] text-[#3730A3]",
      portalSubtitle: "Physician Workspace · Clinical Day",
      badgeText: "Doctor Portal",
    };
  }
  if (isStaffPortal) {
    return {
      topBorder: "border-t-4 border-t-[#334155]",
      brandBg: "border-[#1E293B] bg-[#334155]",
      pillClasses: "border-[#CBD5E1] bg-[#F1F5F9] text-[#334155]",
      activeNavClasses: "bg-[#F1F5F9] text-[#0F172A]",
      portalSubtitle: "Clinical & Staff Portal",
      badgeText: "Staff Login",
    };
  }
  return {
    topBorder: "border-t-4 border-t-[#0F4C5C]",
    brandBg: "border-[#0B3945] bg-[var(--brand-primary)]",
    pillClasses: "border-[#BBD5DC] bg-[var(--brand-tint)] text-[var(--brand-primary)]",
    activeNavClasses: "bg-[var(--brand-tint)] text-[var(--brand-primary)]",
    portalSubtitle: "Patient Portal",
    badgeText: "Patient Portal",
  };
}

export function AppHeader({ user, activePath, portalMode }: AppHeaderProps) {
  const isStaffPortal =
    portalMode === "STAFF" ||
    Boolean(user && user.role !== "PATIENT") ||
    Boolean(
      activePath &&
        (activePath.startsWith("/staff") ||
          activePath.startsWith("/admin") ||
          activePath.startsWith("/desk") ||
          activePath.startsWith("/doctor"))
    );

  const theme = getPortalTheme(user?.role, isStaffPortal);
  const navItems: Array<{ href: string; label: string }> = [];

  if (!isStaffPortal && user?.role === "PATIENT") {
    navItems.push(
      { href: "/book", label: "Book Visit" },
      { href: "/my-appointments", label: "My Appointments" },
      { href: "/manage", label: "Manage Booking" },
      { href: "/profile", label: "Profile" }
    );
  } else if (!isStaffPortal && !user) {
    navItems.push({ href: "/manage", label: "Manage Booking" });
  }
  if (user?.role === "FRONT_DESK") {
    navItems.push({ href: "/desk", label: "Front Desk Queue" });
  }
  if (user?.role === "DOCTOR") {
    navItems.push({ href: "/doctor", label: "My Day" });
  }
  if (user?.role === "ADMIN") {
    navItems.push(
      { href: "/admin", label: "Analytics" },
      { href: "/admin/reminders", label: "Reminders" },
      { href: "/admin/import", label: "CSV Import" },
      { href: "/admin/staff", label: "Clinics & Staff" }
    );
  }

  return (
    <header
      className={`border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] ${theme.topBorder}`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href={
              user
                ? ROLE_HOME_PATH[user.role]
                : isStaffPortal
                  ? "/staff/login"
                  : "/"
            }
            className="flex items-center gap-2.5 text-[var(--text-primary)]"
          >
            <span
              className={`flex h-8 w-8 items-center justify-center rounded border text-white shadow-xs ${theme.brandBg}`}
            >
              <svg
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
                className="h-4 w-4"
              >
                <path
                  d="M10 3.5V16.5M3.5 10H16.5"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="flex flex-col leading-tight">
              <span className="flex items-center gap-2">
                <span className="font-editorial text-lg font-medium tracking-tight">
                  Meridian Clinics
                </span>
                <span
                  className={`hidden rounded border px-1.5 py-0.5 font-code text-[10px] font-semibold uppercase sm:inline-block ${theme.pillClasses}`}
                >
                  {theme.badgeText}
                </span>
              </span>
              <span className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                {theme.portalSubtitle}
              </span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Primary">
            {navItems.map((item) => {
              const isActive = activePath === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${
                    isActive
                      ? theme.activeNavClasses
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <div className="hidden text-right sm:block">
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  {user.name}
                </div>
                <div className="font-code text-[11px] uppercase tracking-wide text-[var(--text-muted)]">
                  {ROLE_LABELS[user.role]}
                </div>
              </div>
              <SignOutButton
                redirectTo={isStaffPortal ? "/staff/login" : "/login"}
                role={user.role}
              />
            </>
          ) : isStaffPortal ? (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="inline-flex min-h-[40px] items-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
              >
                Patient Portal
              </Link>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/staff/login"
                className="hidden min-h-[40px] items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] sm:inline-flex"
              >
                Staff Portal
              </Link>
              <Link
                href="/register"
                className="inline-flex min-h-[40px] items-center rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
              >
                Register
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-[40px] items-center rounded bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--brand-primary-hover)]"
              >
                Patient Sign In
              </Link>
            </div>
          )}
        </div>
      </div>

      {navItems.length > 1 && (
        <nav
          className="flex gap-1 overflow-x-auto border-t border-[var(--border-hairline)] px-4 py-2 md:hidden"
          aria-label="Mobile Navigation"
        >
          {navItems.map((item) => {
            const isActive = activePath === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap rounded px-3 py-1.5 text-sm font-medium ${
                  isActive
                    ? theme.activeNavClasses
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </header>
  );
}
