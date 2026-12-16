"use client";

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

interface PatientProfileData {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  dateOfBirth: string | null;
  source: string;
}

export function ProfileClient({
  initialPatient,
}: {
  initialPatient: PatientProfileData;
}) {
  const router = useRouter();
  const [fullName, setFullName] = useState(
    sanitizePersonNameInput(initialPatient.fullName)
  );
  const [phone, setPhone] = useState(sanitizePhoneInput(initialPatient.phone));
  const [dateOfBirth, setDateOfBirth] = useState(initialPatient.dateOfBirth ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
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
    if (newPassword && !isValidPasswordInput(newPassword)) {
      setError(PASSWORD_ERROR);
      return;
    }

    setSaving(true);

    try {
      const res = await fetch("/api/patient/profile", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-portal": "PATIENT",
        },
        body: JSON.stringify({
          fullName,
          phone,
          dateOfBirth,
          ...(newPassword
            ? { currentPassword, newPassword }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to save profile.");
        return;
      }

      setFullName(data.patient.fullName);
      setPhone(data.patient.phone);
      setDateOfBirth(data.patient.dateOfBirth ?? "");
      setCurrentPassword("");
      setNewPassword("");
      setNotice(
        data.passwordUpdated
          ? "Profile and password updated successfully."
          : "Profile details updated successfully."
      );
      router.refresh();
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--border-hairline)] pb-4">
        <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
          Patient Account Settings
        </p>
        <h1 className="font-editorial mt-1 text-3xl font-medium">
          My Patient Profile
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Keep your contact information current for appointment reminders and front-desk check-in.
        </p>
      </div>

      {notice && (
        <div className="rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-4 py-3 text-sm text-[var(--status-success)]">
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]"
        >
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-name" className="block text-sm font-medium">
              Full name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={fullName}
              onChange={(e) => setFullName(sanitizePersonNameInput(e.target.value))}
              className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
            />
          </div>

          <div>
            <label htmlFor="prof-email" className="block text-sm font-medium">
              Email address
            </label>
            <input
              id="prof-email"
              type="email"
              disabled
              value={initialPatient.email}
              className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 font-code text-sm text-[var(--text-muted)]"
            />
          </div>

          <div>
            <label htmlFor="prof-phone" className="block text-sm font-medium">
              Phone number
            </label>
            <input
              id="prof-phone"
              type="tel"
              inputMode="numeric"
              required
              minLength={10}
              pattern="[0-9]{10,15}"
              title="Enter 10 to 15 digits (numbers only)"
              value={phone}
              onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
              className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 font-code text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
            />
          </div>

          <div>
            <label htmlFor="prof-dob" className="block text-sm font-medium">
              Date of birth
            </label>
            <input
              id="prof-dob"
              type="date"
              min="1900-01-01"
              max={formatLocalDate(new Date())}
              value={dateOfBirth}
              onChange={(e) => setDateOfBirth(e.target.value)}
              className="mt-1.5 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 font-code text-sm outline-none focus:border-[var(--brand-primary)] focus:ring-1 focus:ring-[var(--brand-primary)]"
            />
          </div>
        </div>

        <div className="border-t border-[var(--border-hairline)] pt-5">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Change Password <span className="font-normal text-[var(--text-muted)]">(optional)</span>
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="prof-cur-pw" className="block text-xs font-medium text-[var(--text-secondary)]">
                Current password
              </label>
              <input
                id="prof-cur-pw"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Required to set a new password"
                className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>

            <div>
              <label htmlFor="prof-new-pw" className="block text-xs font-medium text-[var(--text-secondary)]">
                New password (min 8 chars)
              </label>
              <input
                id="prof-new-pw"
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Leave blank to keep current password"
                className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--border-hairline)] pt-4">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {saving ? "Saving changes..." : "Save Profile Changes"}
          </button>
        </div>
      </form>
    </div>
  );
}
