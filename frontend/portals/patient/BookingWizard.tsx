"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { addDays, formatDisplayDate, formatDisplayTime, formatLocalDate } from "@shared/date-utils";
import type { DoctorAvailability, SlotItem } from "@backend/services/slots";

interface ClinicItem {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string;
}

interface LoggedInPatientInfo {
  fullName: string;
  phone: string;
  email: string;
}

interface ConfirmedAppointment {
  id: string;
  bookingCode: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  reason: string;
  reminderStatus?: string;
  clinic: { name: string; address: string; phone: string };
  doctor: { name: string; specialty: string };
  patient: { fullName: string; phone: string; email: string };
  reminderLogs?: Array<{
    id: string;
    channel: string;
    windowType: string;
    status: string;
    messagePreview: string;
  }>;
}

interface BookingWizardProps {
  clinics: ClinicItem[];
  specialties: string[];
  initialDate: string;
  initialClinicId?: string;
  initialDoctors: DoctorAvailability[];
  loggedInPatient: LoggedInPatientInfo;
}

export function BookingWizard({
  clinics,
  specialties,
  initialDate,
  initialClinicId = "",
  initialDoctors,
  loggedInPatient,
}: BookingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedClinicId, setSelectedClinicId] = useState<string>(initialClinicId);
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>("");

  const [doctors, setDoctors] = useState<DoctorAvailability[]>(initialDoctors);
  const [alternatives, setAlternatives] = useState<DoctorAvailability[]>(() => []);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [chosenDoctor, setChosenDoctor] = useState<DoctorAvailability | null>(null);
  const [chosenSlot, setChosenSlot] = useState<SlotItem | null>(null);

  const [reason, setReason] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflictAlternatives, setConflictAlternatives] = useState<DoctorAvailability[]>([]);
  const [confirmed, setConfirmed] = useState<ConfirmedAppointment | null>(null);

  const quickDates = useMemo(() => {
    const base = new Date();
    return Array.from({ length: 7 }, (_, i) => {
      const d = addDays(base, i);
      const iso = formatLocalDate(d);
      const label =
        i === 0
          ? "Today"
          : i === 1
          ? "Tomorrow"
          : d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
      return { iso, label };
    });
  }, []);

  async function refreshAvailability(date: string, clinicId: string, specialty: string) {
    setLoadingSlots(true);
    setError(null);
    try {
      const params = new URLSearchParams({ date });
      if (clinicId) params.set("clinicId", clinicId);
      if (specialty) params.set("specialty", specialty);

      const res = await fetch(`/api/availability?${params.toString()}`, {
        headers: { "x-portal": "PATIENT" },
      });
      const data = await res.json();
      if (res.ok) {
        const nextDoctors: DoctorAvailability[] = data.doctors ?? [];
        setDoctors(nextDoctors);
        setAlternatives(data.alternatives ?? []);
        setChosenDoctor((prev) => {
          if (!prev) return prev;
          return (
            nextDoctors.find(
              (d) => d.doctorId === prev.doctorId && d.clinicId === prev.clinicId
            ) ?? prev
          );
        });
      }
    } catch {
      setError("Could not refresh availability.");
    } finally {
      setLoadingSlots(false);
    }
  }

  async function updateFilters(date: string, clinicId: string, specialty: string) {
    if (!date) return;
    setSelectedDate(date);
    setSelectedClinicId(clinicId);
    setSelectedSpecialty(specialty);
    await refreshAvailability(date, clinicId, specialty);
  }

  function openDoctorSlots(doc: DoctorAvailability) {
    setChosenDoctor(doc);
    setChosenSlot(null);
    setConflictAlternatives([]);
    setError(null);
    setStep(2);
  }

  function pickSlotAndContinue(doc: DoctorAvailability, slot: SlotItem) {
    setChosenDoctor(doc);
    setChosenSlot(slot);
    setConflictAlternatives([]);
    setError(null);
    setStep(3);
  }

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!chosenDoctor || !chosenSlot) return;

    setSubmitting(true);
    setError(null);
    setConflictAlternatives([]);

    try {
      const payload = {
        clinicId: chosenDoctor.clinicId,
        doctorId: chosenDoctor.doctorId,
        appointmentDate: selectedDate,
        startTime: chosenSlot.startTime,
        reason: reason.trim() || "General consultation",
        source: "ONLINE" as const,
      };

      const res = await fetch("/api/appointments", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-portal": "PATIENT" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          setError("Please sign in to your patient account before booking an appointment.");
          return;
        }
        setError(data.error ?? "Unable to complete booking.");
        if (res.status === 409 && Array.isArray(data.alternatives)) {
          setConflictAlternatives(data.alternatives);
          await refreshAvailability(selectedDate, selectedClinicId, selectedSpecialty);
        }
        return;
      }

      setConfirmed(data.appointment);
      setStep(4);
    } catch {
      setError("Network error while confirming appointment.");
    } finally {
      setSubmitting(false);
    }
  }

  function resetWizard() {
    setConfirmed(null);
    setChosenDoctor(null);
    setChosenSlot(null);
    setReason("");
    setError(null);
    setConflictAlternatives([]);
    setStep(1);
    refreshAvailability(selectedDate, selectedClinicId, selectedSpecialty);
  }

  const totalOpenSlots = doctors.reduce((sum, d) => sum + d.availableSlots.length, 0);

  return (
    <div className="space-y-6">
      {/* Progress Indicator */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
        <div>
          <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
            Online Appointment Scheduling
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-medium tracking-tight">
            {step === 4 ? "Appointment Confirmed" : "Book a clinic visit"}
          </h1>
        </div>

        <ol className="flex items-center gap-2 font-code text-xs">
          {[
            { num: 1, label: "Physician" },
            { num: 2, label: "Time Slot" },
            { num: 3, label: "Confirm" },
          ].map((item) => {
            const active = step === item.num;
            const done = step > item.num;
            return (
              <li
                key={item.num}
                className={`rounded border px-2.5 py-1 ${
                  active
                    ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                    : done
                    ? "border-[var(--status-success)] bg-[var(--status-success-bg)] text-[var(--status-success)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                }`}
              >
                {item.num}. {item.label}
              </li>
            );
          })}
        </ol>
      </div>

      {/* STEP 1: Clinic / Specialty / Date & Open Slots Preview */}
      {step === 1 && (
        <div className="space-y-6">
          <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4">
            {/* Quick Date Strip */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  1. Pick a day
                </span>
                <input
                  type="date"
                  aria-label="Custom date"
                  min={initialDate}
                  value={selectedDate}
                  onChange={(e) => updateFilters(e.target.value, selectedClinicId, selectedSpecialty)}
                  className="rounded border border-[var(--border-strong)] px-2.5 py-1 font-code text-xs"
                />
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {quickDates.map((d) => (
                  <button
                    key={d.iso}
                    type="button"
                    onClick={() => updateFilters(d.iso, selectedClinicId, selectedSpecialty)}
                    className={`min-h-[38px] rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                      selectedDate === d.iso
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                        : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Clinic & Specialty Filters */}
            <div className="grid gap-4 border-t border-[var(--border-hairline)] pt-4 md:grid-cols-12">
              <div className="md:col-span-8">
                <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  2. Filter by clinic branch
                </span>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => updateFilters(selectedDate, "", selectedSpecialty)}
                    className={`min-h-[38px] rounded border px-3 py-1.5 text-xs font-medium ${
                      selectedClinicId === ""
                        ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]"
                    }`}
                  >
                    All Clinics
                  </button>
                  {clinics.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => updateFilters(selectedDate, c.id, selectedSpecialty)}
                      className={`min-h-[38px] rounded border px-3 py-1.5 text-xs font-medium ${
                        selectedClinicId === c.id
                          ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                          : "border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-4">
                <label
                  htmlFor="specialty-select"
                  className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]"
                >
                  Specialty
                </label>
                <select
                  id="specialty-select"
                  value={selectedSpecialty}
                  onChange={(e) => updateFilters(selectedDate, selectedClinicId, e.target.value)}
                  className="mt-2 block w-full min-h-[38px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
                >
                  <option value="">All Specialties</option>
                  {specialties.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>
              Showing <strong className="font-code text-[var(--text-primary)]">{doctors.length}</strong>{" "}
              physicians scheduled on {formatDisplayDate(selectedDate)}
            </span>
            <span className="font-code">
              {totalOpenSlots} open slots available
            </span>
          </div>

          {loadingSlots ? (
            <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
              Checking live slot availability across clinics...
            </div>
          ) : doctors.length === 0 || totalOpenSlots === 0 ? (
            <div className="space-y-4">
              <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  No remaining slots match this filter on {formatDisplayDate(selectedDate)}
                </h2>
                <p className="mt-1 text-sm text-[var(--text-secondary)]">
                  Try clearing filters, choosing tomorrow, or picking one of the nearby clinic openings below.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(selectedClinicId || selectedSpecialty) && (
                    <button
                      type="button"
                      onClick={() => updateFilters(selectedDate, "", "")}
                      className="min-h-[40px] rounded border border-[var(--border-strong)] bg-white px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Clear Filters
                    </button>
                  )}
                  {quickDates[1] && selectedDate === initialDate && (
                    <button
                      type="button"
                      onClick={() => updateFilters(quickDates[1].iso, selectedClinicId, selectedSpecialty)}
                      className="min-h-[40px] rounded bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
                    >
                      View Tomorrow&apos;s Slots ({quickDates[1].label})
                    </button>
                  )}
                </div>
              </div>

              {alternatives.length > 0 && (
                <div className="rounded-md border border-[#E6C9B5] bg-[var(--accent-warm-tint)] p-5">
                  <p className="font-code text-xs uppercase tracking-wider text-[var(--accent-warm)]">
                    Cross-Clinic Availability Found
                  </p>
                  <h3 className="mt-1 text-base font-semibold text-[var(--text-primary)]">
                    Open slots at other Meridian branches on {formatDisplayDate(selectedDate)}
                  </h3>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    {alternatives.map((alt) => (
                      <div
                        key={`alt-${alt.clinicId}-${alt.doctorId}`}
                        className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
                      >
                        <div className="font-semibold text-sm">{alt.doctorName}</div>
                        <div className="text-xs text-[var(--text-secondary)]">
                          {alt.specialty} · {alt.clinicName}
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {alt.availableSlots.slice(0, 4).map((slot) => (
                            <button
                              key={slot.startTime}
                              type="button"
                              onClick={() => pickSlotAndContinue(alt, slot)}
                              className="min-h-[36px] rounded border border-[var(--brand-primary)] px-2.5 py-1 font-code text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                            >
                              {formatDisplayTime(slot.startTime)}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {doctors.map((doc) => (
                <div
                  key={`${doc.clinicId}-${doc.doctorId}`}
                  className="flex flex-col justify-between rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <span className="font-code text-[11px] uppercase tracking-wide text-[var(--brand-primary)]">
                          {doc.clinicName}
                        </span>
                        <h2 className="mt-0.5 text-lg font-semibold text-[var(--text-primary)]">
                          {doc.doctorName}
                        </h2>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {doc.specialty} · {doc.slotDurationMin} min visit
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded border px-2 py-0.5 font-code text-xs ${
                          doc.availableSlots.length > 0
                            ? "border-[#BFE0D0] bg-[var(--status-success-bg)] text-[var(--status-success)]"
                            : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-muted)]"
                        }`}
                      >
                        {doc.availableSlots.length} open
                      </span>
                    </div>

                    {doc.bio && (
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">{doc.bio}</p>
                    )}
                  </div>

                  <div className="mt-4 border-t border-[var(--border-hairline)] pt-3">
                    {doc.availableSlots.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {doc.availableSlots.slice(0, 4).map((slot) => (
                          <button
                            key={slot.startTime}
                            type="button"
                            onClick={() => pickSlotAndContinue(doc, slot)}
                            className="min-h-[38px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1 font-code text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                          >
                            {formatDisplayTime(slot.startTime)}
                          </button>
                        ))}
                        {doc.availableSlots.length > 4 && (
                          <button
                            type="button"
                            onClick={() => openDoctorSlots(doc)}
                            className="min-h-[38px] px-2 text-xs font-medium text-[var(--brand-primary)] hover:underline"
                          >
                            All {doc.availableSlots.length} times &rarr;
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-[var(--text-muted)]">
                          Fully booked for {formatDisplayDate(selectedDate)}.
                        </p>
                        {selectedClinicId && (
                          <button
                            type="button"
                            onClick={() => updateFilters(selectedDate, "", doc.specialty)}
                            className="text-xs font-medium text-[var(--brand-primary)] hover:underline"
                          >
                            Check other clinics ({doc.specialty}) &rarr;
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* STEP 2: Full Slot Selection for Chosen Physician */}
      {step === 2 && chosenDoctor && (
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
            <div>
              <p className="font-code text-xs text-[var(--brand-primary)]">
                {chosenDoctor.clinicName} · {chosenDoctor.clinicAddress}
              </p>
              <h2 className="font-editorial mt-1 text-2xl font-medium">
                {chosenDoctor.doctorName} ({chosenDoctor.specialty})
              </h2>
              <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
                Available {chosenDoctor.slotDurationMin}-minute slots on{" "}
                {formatDisplayDate(selectedDate)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(1)}
              className="min-h-[40px] rounded border border-[var(--border-strong)] px-3.5 py-1.5 text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              &larr; Change Physician
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
            {chosenDoctor.availableSlots.map((slot) => (
              <button
                key={slot.startTime}
                type="button"
                onClick={() => pickSlotAndContinue(chosenDoctor, slot)}
                className="min-h-[44px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 font-code text-sm font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
              >
                {formatDisplayTime(slot.startTime)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* STEP 3: Patient Details & Final Confirmation */}
      {step === 3 && chosenDoctor && chosenSlot && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-4">
              <h2 className="font-editorial text-2xl font-medium">
                Confirm patient details
              </h2>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-xs font-medium text-[var(--brand-primary)] hover:underline"
              >
                Change time
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]"
              >
                {error}
              </div>
            )}

            {conflictAlternatives.length > 0 && (
              <div className="mt-4 rounded border border-[#E6C9B5] bg-[var(--accent-warm-tint)] p-4">
                <p className="text-xs font-semibold text-[var(--accent-warm)]">
                  Nearby openings on {formatDisplayDate(selectedDate)}:
                </p>
                <div className="mt-2 space-y-2">
                  {conflictAlternatives.map((alt) => (
                    <div
                      key={`c-${alt.clinicId}-${alt.doctorId}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded bg-white p-2.5 text-xs"
                    >
                      <span>
                        <strong>{alt.doctorName}</strong> ({alt.clinicName})
                      </span>
                      <div className="flex gap-1.5">
                        {alt.availableSlots.slice(0, 3).map((s) => (
                          <button
                            key={s.startTime}
                            type="button"
                            onClick={() => pickSlotAndContinue(alt, s)}
                            className="rounded border border-[var(--brand-primary)] px-2 py-1 font-code text-[11px] text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                          >
                            {formatDisplayTime(s.startTime)}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleConfirmBooking} className="mt-5 space-y-4">
              <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-sm">
                <div className="font-code text-xs uppercase text-[var(--brand-primary)]">
                  Signed-In Patient Profile
                </div>
                <div className="mt-1 font-semibold">{loggedInPatient.fullName}</div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {loggedInPatient.email} · {loggedInPatient.phone}
                </div>
              </div>

              <div>
                <label htmlFor="bk-reason" className="block text-sm font-medium">
                  Reason for visit <span className="text-[var(--text-muted)]">(optional)</span>
                </label>
                <input
                  id="bk-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g., Annual checkup, follow-up, cough"
                  className="mt-1 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3.5 py-2 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded bg-[var(--brand-primary)] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {submitting ? "Confirming visit..." : "Confirm Appointment"}
              </button>
            </form>
          </div>

          <aside className="lg:col-span-5">
            <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-3">
              <p className="font-code text-xs uppercase tracking-wider text-[var(--text-muted)]">
                Visit Summary
              </p>
              <div className="text-lg font-semibold text-[var(--text-primary)]">
                {chosenDoctor.doctorName}
              </div>
              <div className="text-sm text-[var(--text-secondary)]">
                {chosenDoctor.specialty}
              </div>
              <div className="border-t border-[var(--border-hairline)] pt-3 text-sm space-y-1.5">
                <div>
                  <span className="text-[var(--text-muted)]">Clinic:</span>{" "}
                  <strong>{chosenDoctor.clinicName}</strong>
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {chosenDoctor.clinicAddress}
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Date:</span>{" "}
                  <strong className="font-code">{formatDisplayDate(selectedDate)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Time:</span>{" "}
                  <strong className="font-code">
                    {formatDisplayTime(chosenSlot.startTime)} – {formatDisplayTime(chosenSlot.endTime)}
                  </strong>
                </div>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* STEP 4: Confirmation Ticket */}
      {step === 4 && confirmed && (
        <div className="rounded-md border border-[#BFE0D0] bg-[var(--bg-surface)] p-6 sm:p-8 max-w-2xl">
          <div className="inline-flex rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-2.5 py-1 font-code text-xs font-medium text-[var(--status-success)]">
            BOOKING CONFIRMED
          </div>
          <h2 className="font-editorial mt-3 text-3xl font-medium">
            Confirmed with {confirmed.doctor.name}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Keep your booking reference below if you need to reschedule or cancel. We will send a reminder 24 hours before your visit.
          </p>

          <div className="mt-6 grid gap-4 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-5 sm:grid-cols-2">
            <div>
              <div className="text-xs text-[var(--text-muted)]">Booking Code</div>
              <div className="font-code mt-0.5 text-2xl font-semibold text-[var(--brand-primary)]">
                {confirmed.bookingCode}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Date &amp; Time</div>
              <div className="font-code mt-0.5 text-base font-medium">
                {formatDisplayDate(confirmed.appointmentDate)} · {formatDisplayTime(confirmed.startTime)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Clinic Branch</div>
              <div className="mt-0.5 text-sm font-medium">{confirmed.clinic.name}</div>
              <div className="text-xs text-[var(--text-secondary)]">{confirmed.clinic.address}</div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Patient</div>
              <div className="mt-0.5 text-sm font-medium">{confirmed.patient.fullName}</div>
              <div className="text-xs text-[var(--text-secondary)]">{confirmed.patient.phone}</div>
            </div>
          </div>

          {confirmed.reminderLogs?.[0] && (
            <div className="mt-4 rounded border border-[#BBD5DC] bg-[var(--brand-tint)] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-code font-semibold uppercase tracking-wider text-[var(--brand-primary)]">
                  Simulated {confirmed.reminderLogs[0].channel} Reminder ({confirmed.reminderLogs[0].windowType})
                </span>
                <span className="rounded border border-[#BBD5DC] bg-white px-2 py-0.5 font-code text-[11px] font-medium text-[var(--brand-primary)]">
                  {confirmed.reminderLogs[0].status}
                </span>
              </div>
              <p className="mt-1.5 text-[var(--text-primary)]">
                {confirmed.reminderLogs[0].messagePreview}
              </p>
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              href="/my-appointments"
              className="min-h-[44px] rounded bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
            >
              View My Appointments
            </Link>
            <button
              type="button"
              onClick={resetWizard}
              className="min-h-[44px] rounded border border-[var(--border-strong)] px-4 py-2.5 text-sm font-medium hover:bg-[var(--bg-subtle)]"
            >
              Book Another Visit
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
