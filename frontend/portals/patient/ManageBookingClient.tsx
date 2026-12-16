"use client";

import { useState } from "react";
import { CancelModal } from "@frontend/components/CancelModal";
import { RescheduleModal } from "@frontend/components/RescheduleModal";
import { StatusBadge } from "@frontend/components/StatusBadge";
import { formatDisplayDate, formatDisplayTime } from "@shared/date-utils";
import { canRescheduleAppointment } from "@shared/types";

interface LookedUpAppointment {
  id: string;
  bookingCode: string;
  clinicId: string;
  doctorId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status: string;
  reason: string;
  clinicalNotes?: string;
  cancellationReason?: string | null;
  rescheduleCount?: number;
  rescheduledFromId?: string | null;
  reminderStatus: string;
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

export function ManageBookingClient({ initialCode }: { initialCode?: string }) {
  const [bookingCode, setBookingCode] = useState(initialCode ?? "");
  const [contact, setContact] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [appointment, setAppointment] = useState<LookedUpAppointment | null>(null);
  const [showReschedule, setShowReschedule] = useState(false);
  const [showCancel, setShowCancel] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function handleConfirmAttendance() {
    if (!appointment) return;
    setConfirming(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/appointments/${appointment.id}/confirm`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-portal": "PATIENT" },
        body: JSON.stringify({
          bookingCode: appointment.bookingCode,
          contact,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to confirm attendance.");
        return;
      }
      setAppointment(data.appointment);
      setNotice(`Attendance confirmed for ${appointment.bookingCode}.`);
    } catch {
      setError("Network error while confirming attendance.");
    } finally {
      setConfirming(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      const res = await fetch("/api/appointments/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingCode, contact }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAppointment(null);
        setError(data.error ?? "Booking not found.");
        return;
      }
      setAppointment(data.appointment);
    } catch {
      setError("Network error while looking up booking.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
          Self-Service Booking Lookup
        </p>
        <h1 className="font-editorial mt-1 text-3xl font-medium">
          Reschedule or cancel your visit
        </h1>
        <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
          Enter your booking reference code and the phone number or email address used during booking.
        </p>

        <form onSubmit={handleLookup} className="mt-5 grid gap-4 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label htmlFor="lookup-code" className="block text-xs font-medium text-[var(--text-secondary)]">
              Booking Code
            </label>
            <input
              id="lookup-code"
              type="text"
              required
              value={bookingCode}
              onChange={(e) => setBookingCode(e.target.value.toUpperCase())}
              placeholder="BK-A1B2C3"
              className="mt-1 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3 py-2 font-code text-sm"
            />
          </div>
          <div className="sm:col-span-5">
            <label htmlFor="lookup-contact" className="block text-xs font-medium text-[var(--text-secondary)]">
              Phone Number or Email
            </label>
            <input
              id="lookup-contact"
              type="text"
              required
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="(555) 401-1001 or you@example.com"
              className="mt-1 block w-full min-h-[44px] rounded border border-[var(--border-strong)] px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-3 flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[44px] rounded bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
            >
              {loading ? "Searching..." : "Find Booking"}
            </button>
          </div>
        </form>

        {error && (
          <div className="mt-4 rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-4 py-3 text-sm text-[var(--status-success)]">
            {notice}
          </div>
        )}
      </div>

      {appointment && (
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
            <div>
              <span className="font-code text-sm font-semibold text-[var(--brand-primary)]">
                {appointment.bookingCode}
              </span>
              <h2 className="mt-0.5 text-xl font-semibold">{appointment.doctor.name}</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {appointment.doctor.specialty} · {appointment.clinic.name} ({appointment.clinic.address})
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <StatusBadge status={appointment.status} />
              <StatusBadge status={appointment.reminderStatus} />
              {((appointment.rescheduleCount ?? 0) >= 1 ||
                Boolean(appointment.rescheduledFromId)) && (
                <span className="rounded border border-[#D4C7A9] bg-[#FDF8EC] px-2 py-0.5 font-code text-[11px] font-medium text-[#7A5B14]">
                  Rescheduled 1/1
                </span>
              )}
            </div>
          </div>

          <div className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
            <div>
              <div className="text-xs text-[var(--text-muted)]">Date</div>
              <div className="font-code font-medium">
                {formatDisplayDate(appointment.appointmentDate)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Time</div>
              <div className="font-code font-medium">
                {formatDisplayTime(appointment.startTime)} – {formatDisplayTime(appointment.endTime)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Patient</div>
              <div className="font-medium">{appointment.patient.fullName}</div>
            </div>
          </div>

          {appointment.reminderLogs?.[0] && (
            <div className="mt-4 rounded border border-[#BBD5DC] bg-[var(--brand-tint)] px-3.5 py-2.5 text-xs">
              <span className="font-code font-semibold text-[var(--brand-primary)]">
                [{appointment.reminderLogs[0].channel} · {appointment.reminderLogs[0].windowType}]
              </span>{" "}
              <span className="text-[var(--text-primary)]">
                {appointment.reminderLogs[0].messagePreview}
              </span>
            </div>
          )}

          {appointment.clinicalNotes && (
            <div className="mt-4 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs">
              <span className="font-code font-semibold text-[var(--brand-primary)]">
                Visit Summary:
              </span>{" "}
              <span className="text-[var(--text-primary)]">{appointment.clinicalNotes}</span>
            </div>
          )}

          {appointment.cancellationReason && (
            <div className="mt-4 rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-3.5 py-2.5 text-xs text-[var(--status-danger)]">
              Note: {appointment.cancellationReason}
            </div>
          )}

          {["BOOKED", "CHECKED_IN"].includes(appointment.status) && (
            <div className="mt-5 flex flex-wrap gap-3 border-t border-[var(--border-hairline)] pt-4">
              {appointment.status === "BOOKED" && appointment.reminderStatus !== "CONFIRMED" && (
                <button
                  type="button"
                  disabled={confirming}
                  onClick={handleConfirmAttendance}
                  className="min-h-[42px] rounded bg-[var(--status-success)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {confirming ? "Confirming..." : "Confirm Attendance"}
                </button>
              )}
              {canRescheduleAppointment(appointment) ? (
                <button
                  type="button"
                  onClick={() => setShowReschedule(true)}
                  className="min-h-[42px] rounded bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
                >
                  Reschedule Appointment
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  title="Appointments can only be rescheduled once."
                  className="min-h-[42px] cursor-not-allowed rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2 text-sm font-medium text-[var(--text-muted)]"
                >
                  Reschedule Limit Reached (1/1)
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowCancel(true)}
                className="min-h-[42px] rounded border border-[#E5B4B4] px-4 py-2 text-sm font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
              >
                Cancel Appointment
              </button>
            </div>
          )}
        </div>
      )}

      {showReschedule && appointment && (
        <RescheduleModal
          appointment={appointment}
          verification={{ bookingCode: appointment.bookingCode, contact }}
          onClose={() => setShowReschedule(false)}
          onRescheduled={(newAppt) => {
            const updated = newAppt as LookedUpAppointment;
            setShowReschedule(false);
            setBookingCode(updated.bookingCode);
            setAppointment(updated);
            setNotice(
              `Rescheduled! New booking code is ${updated.bookingCode} on ${formatDisplayDate(updated.appointmentDate)} at ${formatDisplayTime(updated.startTime)}.`
            );
          }}
        />
      )}

      {showCancel && appointment && (
        <CancelModal
          appointment={appointment}
          verification={{ bookingCode: appointment.bookingCode, contact }}
          onClose={() => setShowCancel(false)}
          onCancelled={(cancelled) => {
            const updated = cancelled as LookedUpAppointment;
            setShowCancel(false);
            setAppointment(updated);
            setNotice("Appointment cancelled and slot freed for other patients.");
          }}
        />
      )}
    </div>
  );
}
