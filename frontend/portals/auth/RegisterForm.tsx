"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatLocalDate } from "@shared/date-utils";
import {
  DOB_RANGE_ERROR,
  isValidDateOfBirth,
  isValidPasswordInput,
  isValidPersonName,
  isValidPhoneDigits,
  PASSWORD_ERROR,
  PERSON_NAME_ERROR,
  PHONE_DIGITS_ERROR,
  sanitizePersonNameInput,
  sanitizePhoneInput,
} from "@shared/validation";

export function RegisterForm({ nextPath }: { nextPath?: string }) {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const safeNext =
    Boolean(nextPath) &&
    nextPath!.startsWith("/") &&
    !nextPath!.startsWith("//") &&
    (nextPath!.startsWith("/book") ||
      nextPath!.startsWith("/my-appointments") ||
      nextPath!.startsWith("/manage"))
      ? nextPath!
      : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!isValidPersonName(fullName)) {
      setError(PERSON_NAME_ERROR);
      return;
    }
    if (!isValidPhoneDigits(phone)) {
      setError(PHONE_DIGITS_ERROR);
      return;
    }
    if (!isValidDateOfBirth(dateOfBirth)) {
      setError(DOB_RANGE_ERROR);
      return;
    }
    if (!isValidPasswordInput(password)) {
      setError(PASSWORD_ERROR);
      return;
    }

    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, email, phone, dateOfBirth, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Registration failed.");
        return;
      }

      router.push(safeNext ?? data.redirectTo ?? "/my-appointments");
      router.refresh();
    } catch {
      setError("Network error while creating your account.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 sm:p-8">
      <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
        Patient Portal · Registration
      </p>
      <h1 className="font-editorial mt-1 text-3xl font-medium tracking-tight text-[var(--text-primary)]">
        Create your patient profile
      </h1>
      <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
        Create an account to sign in, book appointments across our clinics, and manage upcoming visits.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="fullName" className="block text-sm font-medium">
            Full name
          </label>
          <input
            id="fullName"
            type="text"
            required
            minLength={2}
            maxLength={80}
            value={fullName}
            onChange={(e) => setFullName(sanitizePersonNameInput(e.target.value))}
            placeholder="Sara Jenkins (letters only)"
            className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="phone" className="block text-sm font-medium">
              Phone number
            </label>
            <input
              id="phone"
              type="tel"
              inputMode="numeric"
              required
              minLength={10}
              pattern="[0-9]{10,15}"
              title="Enter 10 to 15 digits (numbers only)"
              value={phone}
              onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
              placeholder="5554012233 (numbers only)"
              className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 font-code text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
            />
          </div>

          <div>
            <label htmlFor="dob" className="block text-sm font-medium">
              Date of birth <span className="text-[var(--text-muted)]">(optional)</span>
            </label>
            <input
              id="dob"
              type="date"
              min="1900-01-01"
              max={formatLocalDate(new Date())}
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="email" className="block text-sm font-medium">
            Email address
          </label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
          />
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Minimum 8 characters"
            className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[44px] rounded bg-[var(--brand-primary)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
        >
          {submitting ? "Creating account..." : "Create Account & Continue"}
        </button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4 text-sm text-[var(--text-secondary)]">
        <span>Already have a patient account?</span>
        <Link
          href={safeNext ? `/login?next=${encodeURIComponent(safeNext)}` : "/login"}
          className="font-medium text-[var(--brand-primary)] hover:underline"
        >
          Patient Sign In
        </Link>
      </div>
    </div>
  );
}
