"use client";

import { useEffect, useState } from "react";
import { addDays, formatDisplayDate, formatDisplayTime, formatLocalDate } from "@shared/date-utils";

interface ClinicOption {
  id: string;
  name: string;
  code: string;
}

interface DoctorSlots {
  doctorId: string;
  doctorName: string;
  specialty: string;
  clinicId: string;
  clinicName: string;
  availableSlots: Array<{ startTime: string; endTime: string }>;
}

interface RescheduleModalProps {
  appointment: {
    id: string;
    bookingCode: string;
    clinicId: string;
    doctorId: string;
    appointmentDate: string;
    startTime: string;
    doctor: { name: string; specialty: string };
    clinic: { name: string };
  };
  verification?: { bookingCode: string; contact: string };
  portal?: "PATIENT" | "FRONT_DESK" | "ADMIN";
  lockedClinicId?: string;
  onClose: () => void;
  onRescheduled: (newAppointment: unknown) => void;
}

export function RescheduleModal({
  appointment,
  verification,
  portal = "PATIENT",
  lockedClinicId,
  onClose,
  onRescheduled,
}: RescheduleModalProps) {
  const today = new Date();
  const minDate = formatLocalDate(today);
  const [date, setDate] = useState(
    appointment.appointmentDate >= minDate ? appointment.appointmentDate : formatLocalDate(addDays(today, 1))
  );
  const [clinics, setClinics] = useState<ClinicOption[]>([]);
  const [selectedClinicId, setSelectedClinicId] = useState<string>(
    lockedClinicId ?? appointment.clinicId
  );
  const [availability, setAvailability] = useState<DoctorSlots[]>([]);
  const [loadedKey, setLoadedKey] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const queryKey = `${date}|${selectedClinicId}`;
  const loadingSlots = loadedKey !== queryKey;

  useEffect(() => {
    fetch("/api/clinics", { headers: { "x-portal": portal } })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.clinics)) setClinics(data.clinics);
      })
      .catch(() => {});
  }, [portal]);

  useEffect(() => {
    let active = true;
    const effectiveClinicId = lockedClinicId ?? selectedClinicId;
    const currentKey = `${date}|${effectiveClinicId}`;
    const params = new URLSearchParams({ date });
    if (effectiveClinicId) params.set("clinicId", effectiveClinicId);

    fetch(`/api/availability?${params.toString()}`, {
      headers: { "x-portal": portal },
    })
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setAvailability(Array.isArray(data.doctors) ? data.doctors : []);
        setError(null);
      })
      .catch(() => {
        if (active) setError("Unable to load open slots.");
      })
      .finally(() => {
        if (active) setLoadedKey(currentKey);
      });

    return () => {
      active = false;
    };
  }, [date, selectedClinicId, lockedClinicId, portal]);

  async function selectSlot(clinicId: string, doctorId: string, startTime: string) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/appointments/${appointment.id}/reschedule`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-portal": portal },
        body: JSON.stringify({
          clinicId,
          doctorId,
          appointmentDate: date,
          startTime,
          ...(verification ?? {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to reschedule appointment.");
        return;
      }
      onRescheduled(data.appointment);
    } catch {
      setError("Network error while rescheduling.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reschedule-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <p className="font-code text-xs text-[var(--brand-primary)]">
              Reschedule · {appointment.bookingCode}
            </p>
            <h2 id="reschedule-title" className="font-editorial mt-1 text-2xl font-medium">
              Select a new time slot
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Current: {appointment.doctor.name} at {appointment.clinic.name} on{" "}
              {formatDisplayDate(appointment.appointmentDate)} at{" "}
              {formatDisplayTime(appointment.startTime)}
            </p>
            <p className="mt-1 font-code text-[11px] text-[#7A5B14]">
              Policy: Appointments can only be rescheduled once.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] rounded border border-[var(--border-strong)] px-3 py-1 text-xs font-medium hover:bg-[var(--bg-subtle)]"
          >
            Close
          </button>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="resched-date" className="block text-xs font-medium text-[var(--text-secondary)]">
              New date
            </label>
            <input
              id="resched-date"
              type="date"
              min={minDate}
              value={date}
              onChange={(e) => {
                if (!e.target.value) return;
                setDate(e.target.value);
              }}
              className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] px-3 py-1.5 font-code text-sm"
            />
          </div>
          <div>
            <label htmlFor="resched-clinic" className="block text-xs font-medium text-[var(--text-secondary)]">
              {lockedClinicId ? "Clinic Branch" : "Branch (switch clinics if needed)"}
            </label>
            {lockedClinicId ? (
              <div
                id="resched-clinic"
                className="mt-1 flex min-h-[42px] items-center rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-1.5 text-sm font-medium"
              >
                {appointment.clinic.name}
              </div>
            ) : (
              <select
                id="resched-clinic"
                value={selectedClinicId}
                onChange={(e) => setSelectedClinicId(e.target.value)}
                className="mt-1 block w-full min-h-[42px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm"
              >
                <option value="">All Clinics</option>
                {clinics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-3 py-2 text-sm text-[var(--status-danger)]">
            {error}
          </div>
        )}

        <div className="mt-5 space-y-4">
          {loadingSlots ? (
            <p className="text-sm text-[var(--text-secondary)]">Loading available slots...</p>
          ) : availability.filter((d) => d.availableSlots.length > 0).length === 0 ? (
            <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-sm text-[var(--text-secondary)]">
              {lockedClinicId
                ? `No open slots at ${appointment.clinic.name} on ${formatDisplayDate(date)}. Try another day.`
                : `No open slots at this branch on ${formatDisplayDate(date)}. Try selecting “All Clinics” or another day.`}
            </div>
          ) : (
            availability
              .filter((d) => d.availableSlots.length > 0)
              .map((doc) => (
                <div
                  key={`${doc.clinicId}-${doc.doctorId}`}
                  className="rounded border border-[var(--border-hairline)] p-4"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold">{doc.doctorName}</span>
                      <span className="ml-2 text-xs text-[var(--text-secondary)]">
                        {doc.specialty} · {doc.clinicName}
                      </span>
                    </div>
                    <span className="font-code text-xs text-[var(--brand-primary)]">
                      {doc.availableSlots.length} open
                    </span>
                  </div>
                  <div className="mt-3 flex max-h-44 flex-wrap gap-2 overflow-y-auto pr-1">
                    {doc.availableSlots.map((slot) => {
                      const isSameCurrent =
                        doc.doctorId === appointment.doctorId &&
                        date === appointment.appointmentDate &&
                        slot.startTime === appointment.startTime;
                      return (
                        <button
                          key={slot.startTime}
                          type="button"
                          disabled={submitting || isSameCurrent}
                          onClick={() => selectSlot(doc.clinicId, doc.doctorId, slot.startTime)}
                          className="min-h-[38px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 font-code text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--brand-primary)] hover:bg-[var(--brand-tint)] disabled:opacity-45"
                        >
                          {formatDisplayTime(slot.startTime)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
          )}
        </div>
      </div>
    </div>
  );
}
