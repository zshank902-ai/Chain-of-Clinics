"use client";

import { useState } from "react";
import { formatDisplayDate, formatDisplayTime, formatLocalDate } from "@shared/date-utils";
import type { DoctorAvailability } from "@backend/services/slots";
import {
  isValidPersonName,
  isValidPhoneDigits,
  PERSON_NAME_ERROR,
  PHONE_DIGITS_ERROR,
  sanitizePersonNameInput,
  sanitizePhoneInput,
} from "@shared/validation";

interface PatientSuggestion {
  id: string;
  fullName: string;
  phone: string;
  email: string;
}

interface WalkInBookingModalProps {
  date: string;
  defaultClinicId: string;
  allClinics: Array<{ id: string; name: string; code: string }>;
  allAvailableDoctors: DoctorAvailability[];
  preselectedTarget?: {
    clinicId: string;
    doctorId: string;
    startTime: string;
  } | null;
  onClose: () => void;
  onCreated: (bookingCode: string, clinicName: string) => void;
}

export function WalkInBookingModal({
  date,
  defaultClinicId,
  allClinics,
  allAvailableDoctors,
  preselectedTarget,
  onClose,
  onCreated,
}: WalkInBookingModalProps) {
  const [source, setSource] = useState<"WALK_IN" | "PHONE">("WALK_IN");
  const [clinicId, setClinicId] = useState(
    preselectedTarget?.clinicId ?? defaultClinicId
  );

  const clinicDoctors = allAvailableDoctors.filter(
    (d) => d.clinicId === clinicId && d.availableSlots.length > 0
  );

  const [doctorId, setDoctorId] = useState(
    preselectedTarget?.doctorId ?? clinicDoctors[0]?.doctorId ?? ""
  );

  const activeDoc =
    clinicDoctors.find((d) => d.doctorId === doctorId) ?? clinicDoctors[0] ?? null;

  const [startTime, setStartTime] = useState(
    preselectedTarget?.startTime ?? activeDoc?.availableSlots[0]?.startTime ?? ""
  );
  const effectiveStartTime = activeDoc?.availableSlots.some(
    (s) => s.startTime === startTime
  )
    ? startTime
    : activeDoc?.availableSlots[0]?.startTime ?? "";

  // Patient search or quick entry
  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PatientSuggestion[]>([]);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("Walk-in consultation");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearchPatients(value: string) {
    setSearchQuery(value);
    if (value.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    try {
      const res = await fetch(`/api/desk/patients?q=${encodeURIComponent(value.trim())}`);
      if (res.ok) {
        const data = await res.json();
        setSuggestions(data.patients ?? []);
      }
    } catch {
      // ignore transient search errors
    }
  }

  function applySuggestion(p: PatientSuggestion) {
    setFullName(sanitizePersonNameInput(p.fullName));
    setPhone(sanitizePhoneInput(p.phone));
    setEmail(p.email);
    setSearchQuery("");
    setSuggestions([]);
  }

  function handleClinicChange(nextClinicId: string) {
    setClinicId(nextClinicId);
    const nextDoctors = allAvailableDoctors.filter(
      (d) => d.clinicId === nextClinicId && d.availableSlots.length > 0
    );
    const firstDoc = nextDoctors[0];
    setDoctorId(firstDoc?.doctorId ?? "");
    setStartTime(firstDoc?.availableSlots[0]?.startTime ?? "");
  }

  function handleDoctorChange(nextDoctorId: string) {
    setDoctorId(nextDoctorId);
    const nextDoc = clinicDoctors.find((d) => d.doctorId === nextDoctorId);
    setStartTime(nextDoc?.availableSlots[0]?.startTime ?? "");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeDoc || !effectiveStartTime) {
      setError("Select an open doctor slot first.");
      return;
    }
    if (!isValidPersonName(fullName)) {
      setError(PERSON_NAME_ERROR);
      return;
    }
    if (!isValidPhoneDigits(phone)) {
      setError(PHONE_DIGITS_ERROR);
      return;
    }

    setSubmitting(true);
    setError(null);

    const digits = phone.replace(/\D/g, "") || "guest";
    const nameSlug =
      fullName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 16) || "patient";
    const effectiveEmail =
      email.trim() || `walkin.${digits}.${nameSlug}@walkin.clinicchain.local`;

    try {
      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-portal": "FRONT_DESK" },
        body: JSON.stringify({
          clinicId,
          doctorId: activeDoc.doctorId,
          appointmentDate: date,
          startTime: effectiveStartTime,
          source,
          allowPastToday: date === formatLocalDate(new Date()),
          reason: reason.trim() || "Walk-in consultation",
          patient: {
            fullName: fullName.trim(),
            phone: phone.trim(),
            email: effectiveEmail,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to create booking.");
        return;
      }

      const clinicName =
        allClinics.find((c) => c.id === clinicId)?.name ?? activeDoc.clinicName;
      onCreated(data.appointment.bookingCode, clinicName);
    } catch {
      setError("Network error while creating booking.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="walkin-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
              Front Desk Intake · {formatDisplayDate(date)}
            </p>
            <h2 id="walkin-modal-title" className="font-editorial mt-1 text-2xl font-medium">
              Add Walk-In or Phone Booking
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded border border-[var(--border-strong)] px-3.5 py-1.5 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            Close
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Source Toggle */}
          <div className="flex gap-2">
            {(["WALK_IN", "PHONE"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSource(mode)}
                className={`min-h-[42px] flex-1 rounded border px-4 py-2 font-code text-xs font-medium ${
                  source === mode
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                }`}
              >
                {mode === "WALK_IN" ? "Walk-In Patient" : "Phone Call Booking"}
              </button>
            ))}
          </div>

          {/* Existing Patient Search */}
          <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <label htmlFor="patient-lookup" className="block text-xs font-medium text-[var(--text-secondary)]">
              Find existing patient (name, phone, or email)
            </label>
            <input
              id="patient-lookup"
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchPatients(e.target.value)}
              placeholder="Type at least 2 characters to search imported patients..."
              className="mt-1.5 block w-full min-h-[42px] rounded border border-[var(--border-strong)] bg-white px-3 py-2 text-sm"
            />
            {suggestions.length > 0 && (
              <ul className="mt-2 max-h-40 divide-y divide-[var(--border-hairline)] overflow-y-auto rounded border border-[var(--border-hairline)] bg-white">
                {suggestions.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => applySuggestion(p)}
                      className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[var(--brand-tint)]"
                    >
                      <span className="font-medium text-[var(--text-primary)]">{p.fullName}</span>
                      <span className="font-code text-[var(--text-secondary)]">
                        {p.phone} · {p.email}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Patient Fields */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="wi-name" className="block text-xs font-medium">
                Patient Name
              </label>
              <input
                id="wi-name"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={fullName}
                onChange={(e) => setFullName(sanitizePersonNameInput(e.target.value))}
                placeholder="Full name (letters only)"
                className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="wi-phone" className="block text-xs font-medium">
                Phone
              </label>
              <input
                id="wi-phone"
                type="tel"
                inputMode="numeric"
                required
                minLength={10}
                pattern="[0-9]{10,15}"
                title="Enter 10 to 15 digits (numbers only)"
                value={phone}
                onChange={(e) => setPhone(sanitizePhoneInput(e.target.value))}
                placeholder="5554012233"
                className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-sm"
              />
            </div>
            <div>
              <label htmlFor="wi-email" className="block text-xs font-medium">
                Email <span className="text-[var(--text-muted)]">(optional)</span>
              </label>
              <input
                id="wi-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="patient@example.com"
                className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
              />
            </div>
          </div>

          {/* Branch, Doctor, Slot */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wi-clinic" className="block text-xs font-medium">
                {allClinics.length > 1
                  ? "Clinic Branch (Cross-Clinic Booking Supported)"
                  : "Clinic Branch"}
              </label>
              {allClinics.length > 1 ? (
                <select
                  id="wi-clinic"
                  value={clinicId}
                  onChange={(e) => handleClinicChange(e.target.value)}
                  className="mt-1 block w-full min-h-[44px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
                >
                  {allClinics.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <div
                  id="wi-clinic"
                  className="mt-1 flex min-h-[44px] items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)]"
                >
                  {allClinics[0]?.name ?? activeDoc?.clinicName ?? "Assigned Branch"}
                </div>
              )}
            </div>
            <div>
              <label htmlFor="wi-doctor" className="block text-xs font-medium">
                Physician with Open Slots
              </label>
              <select
                id="wi-doctor"
                value={activeDoc?.doctorId ?? ""}
                onChange={(e) => handleDoctorChange(e.target.value)}
                className="mt-1 block w-full min-h-[44px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
              >
                {clinicDoctors.length === 0 ? (
                  <option value="">No open slots at this branch</option>
                ) : (
                  clinicDoctors.map((d) => (
                    <option key={d.doctorId} value={d.doctorId}>
                      {d.doctorName} ({d.specialty} · {d.availableSlots.length} open)
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {activeDoc && activeDoc.availableSlots.length > 0 && (
            <div>
              <span className="block text-xs font-medium text-[var(--text-secondary)]">
                Select Open Slot
              </span>
              <div className="mt-2 flex max-h-44 flex-wrap gap-2 overflow-y-auto pr-1">
                {activeDoc.availableSlots.map((slot) => (
                  <button
                    key={slot.startTime}
                    type="button"
                    onClick={() => setStartTime(slot.startTime)}
                    className={`min-h-[40px] rounded border px-3 py-1.5 font-code text-xs font-medium ${
                      effectiveStartTime === slot.startTime
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                        : "border-[var(--border-strong)] bg-white text-[var(--text-primary)] hover:bg-[var(--brand-tint)]"
                    }`}
                  >
                    {formatDisplayTime(slot.startTime)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label htmlFor="wi-reason" className="block text-xs font-medium">
              Visit Reason
            </label>
            <input
              id="wi-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
            />
          </div>

          {error && (
            <div className="rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--status-danger)]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded border border-[var(--border-strong)] px-4 py-2 text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !activeDoc || !effectiveStartTime}
              className="min-h-[44px] rounded bg-[var(--brand-primary)] px-5 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-55"
            >
              {submitting ? "Booking slot..." : "Confirm & Add to Queue"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
