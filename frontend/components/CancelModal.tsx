"use client";

import { useState } from "react";
import { formatDisplayDate, formatDisplayTime } from "@shared/date-utils";

interface CancelModalProps {
  appointment: {
    id: string;
    bookingCode: string;
    appointmentDate: string;
    startTime: string;
    doctor: { name: string };
    clinic: { name: string };
  };
  verification?: { bookingCode: string; contact: string };
  portal?: "PATIENT" | "FRONT_DESK" | "ADMIN";
  onClose: () => void;
  onCancelled: (updated: unknown) => void;
}

const QUICK_REASONS = [
  "Schedule conflict",
  "Symptoms resolved",
  "Booked different clinic/time",
  "Transportation issue",
];

export function CancelModal({
  appointment,
  verification,
  portal = "PATIENT",
  onClose,
  onCancelled,
}: CancelModalProps) {
  const [reason, setReason] = useState("Schedule conflict");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirmCancel() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/appointments/${appointment.id}/cancel`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-portal": portal },
        body: JSON.stringify({
          reason,
          ...(verification ?? {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to cancel appointment.");
        return;
      }
      onCancelled(data.appointment);
    } catch {
      setError("Network error while cancelling.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-title"
    >
      <div className="w-full max-w-md rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6">
        <p className="font-code text-xs text-[var(--status-danger)]">
          Cancel Visit · {appointment.bookingCode}
        </p>
        <h2 id="cancel-title" className="font-editorial mt-1 text-2xl font-medium">
          Confirm appointment cancellation
        </h2>
        <p className="mt-2 text-sm text-[var(--text-secondary)]">
          Cancelling frees {formatDisplayTime(appointment.startTime)} on{" "}
          {formatDisplayDate(appointment.appointmentDate)} with {appointment.doctor.name} at{" "}
          {appointment.clinic.name} so another patient can take the slot.
        </p>

        <div className="mt-4">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            Reason for cancellation
          </label>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={`rounded border px-2.5 py-1 text-xs ${
                  reason === r
                    ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                    : "border-[var(--border-hairline)] text-[var(--text-secondary)]"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional note"
            className="mt-2 block w-full min-h-[40px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-sm"
          />
        </div>

        {error && (
          <div className="mt-3 rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger)]">
            {error}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded border border-[var(--border-strong)] px-4 py-2 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            Keep Appointment
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handleConfirmCancel}
            className="min-h-[40px] rounded bg-[var(--status-danger)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            {submitting ? "Cancelling..." : "Cancel Appointment"}
          </button>
        </div>
      </div>
    </div>
  );
}
