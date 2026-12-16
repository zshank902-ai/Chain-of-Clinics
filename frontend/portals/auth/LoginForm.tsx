"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface LoginFormProps {
  portal?: "PATIENT" | "STAFF";
  nextPath?: string;
}

export function LoginForm({ portal = "PATIENT", nextPath }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isStaffPortal = portal === "STAFF";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password, portal }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Sign in failed.");
        return;
      }

      const isSafeNext =
        Boolean(nextPath) &&
        nextPath!.startsWith("/") &&
        !nextPath!.startsWith("//") &&
        (isStaffPortal
          ? nextPath!.startsWith("/admin") ||
            nextPath!.startsWith("/desk") ||
            nextPath!.startsWith("/doctor")
          : nextPath!.startsWith("/my-appointments") ||
            nextPath!.startsWith("/book") ||
            nextPath!.startsWith("/profile") ||
            nextPath!.startsWith("/manage"));
      const destination = isSafeNext ? nextPath! : data.redirectTo ?? "/";
      router.push(destination);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8">
      <div className="mb-6">
        <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
          {isStaffPortal
            ? "Clinical & Staff Portal · Meridian Clinic Network"
            : "Patient Portal · Meridian Clinic Network"}
        </p>
        <h1 className="font-editorial mt-1 text-3xl font-medium tracking-tight text-[var(--text-primary)]">
          {isStaffPortal ? "Staff & Physician Sign In" : "Patient Sign In"}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          {isStaffPortal
            ? "Authorized access for front-desk coordinators, attending physicians, and clinic administrators."
            : "Sign in to view your upcoming appointments, book visits, or manage an existing reservation."}
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="email"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Email address
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={
              isStaffPortal ? "name@meridian.clinic" : "patient@example.com"
            }
            className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
          />
        </div>

        <div>
          <label
            htmlFor="password"
            className="block text-sm font-medium text-[var(--text-primary)]"
          >
            Password
          </label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password"
            className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="mt-2 w-full min-h-[44px] rounded bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
        >
          {submitting ? "Verifying credentials..." : "Sign In"}
        </button>
      </form>

      {isStaffPortal ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4 text-sm text-[var(--text-secondary)]">
          <span>Looking to book or manage a visit?</span>
          <Link
            href="/login"
            className="font-medium text-[var(--brand-primary)] hover:underline"
          >
            Go to Patient Portal
          </Link>
        </div>
      ) : (
        <div className="mt-5 space-y-2 border-t border-[var(--border-hairline)] pt-4 text-sm text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>New patient?</span>
            <Link
              href={
                nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
                  ? `/register?next=${encodeURIComponent(nextPath)}`
                  : "/register"
              }
              className="font-medium text-[var(--brand-primary)] hover:underline"
            >
              Create a patient account
            </Link>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span>Front desk, physician, or admin?</span>
            <Link
              href="/staff/login"
              className="font-medium text-[var(--text-secondary)] hover:text-[var(--brand-primary)] hover:underline"
            >
              Staff &amp; Physician Portal
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
