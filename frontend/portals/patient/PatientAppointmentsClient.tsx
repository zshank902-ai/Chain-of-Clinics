"use client";

import Link from "next/link";
import { useState } from "react";
import { CancelModal } from "@frontend/components/CancelModal";
import { RescheduleModal } from "@frontend/components/RescheduleModal";
import { StatusBadge } from "@frontend/components/StatusBadge";
import { formatDisplayDate, formatDisplayTime } from "@shared/date-utils";
import { canRescheduleAppointment } from "@shared/types";

export interface PatientAppointmentItem {
  id: string;
  bookingCode: string;
  clinicId: string;
  doctorId: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status: string;
  source: string;
  reason: string;
  clinicalNotes?: string;
  cancellationReason: string | null;
  rescheduleCount?: number;
  rescheduledFromId?: string | null;
  reminderStatus: string;
  clinic: { name: string; address: string; phone: string };
  doctor: { name: string; specialty: string };
  reminderLogs?: Array<{
    id: string;
    channel: string;
    windowType: string;
    status: string;
    messagePreview: string;
  }>;
}

export function PatientAppointmentsClient({
  initialAppointments,
}: {
  initialAppointments: PatientAppointmentItem[];
}) {
  const [appointments, setAppointments] = useState(initialAppointments);
  const [rescheduleTarget, setRescheduleTarget] = useState<PatientAppointmentItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PatientAppointmentItem | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reloadAppointments() {
    const res = await fetch("/api/appointments", {
      headers: { "x-portal": "PATIENT" },
    });
    if (res.ok) {
      const data = await res.json();
      setAppointments(data.appointments ?? []);
    }
  }

  async function handleConfirmAttendance(appt: PatientAppointmentItem) {
    setConfirmingId(appt.id);
    setBanner(null);
    setError(null);
    try {
      const res = await fetch(`/api/appointments/${appt.id}/confirm`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "x-portal": "PATIENT" },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to confirm attendance.");
        return;
      }
      setBanner(`Attendance confirmed for ${appt.bookingCode}.`);
      await reloadAppointments();
    } catch {
      setError("Network error while confirming attendance.");
    } finally {
      setConfirmingId(null);
    }
  }

  const upcoming = appointments.filter((a) =>
    ["BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(a.status)
  );
  const history = appointments.filter(
    (a) => !["BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(a.status)
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
        <div>
          <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
            Patient Portal
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-medium">
            My Appointments
          </h1>
        </div>
        <Link
          href="/book"
          className="inline-flex min-h-[44px] items-center rounded bg-[var(--brand-primary)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
        >
          + Book New Visit
        </Link>
      </div>

      {banner && (
        <div className="rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-4 py-3 text-sm text-[var(--status-success)]">
          {banner}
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

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Upcoming Visits ({upcoming.length})
        </h2>

        {upcoming.length === 0 ? (
          <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
            You have no upcoming appointments scheduled.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {upcoming.map((appt) => (
              <div
                key={appt.id}
                className="flex flex-col justify-between rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-code text-xs font-semibold text-[var(--brand-primary)]">
                      {appt.bookingCode}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <StatusBadge status={appt.status} />
                      <StatusBadge status={appt.reminderStatus} />
                      {((appt.rescheduleCount ?? 0) >= 1 || Boolean(appt.rescheduledFromId)) && (
                        <span className="rounded border border-[#D4C7A9] bg-[#FDF8EC] px-2 py-0.5 font-code text-[11px] font-medium text-[#7A5B14]">
                          Rescheduled 1/1
                        </span>
                      )}
                    </div>
                  </div>
                  <h3 className="mt-2 text-lg font-semibold text-[var(--text-primary)]">
                    {appt.doctor.name}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {appt.doctor.specialty} · {appt.clinic.name}
                  </p>

                  <div className="mt-3 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-code text-xs">
                    {formatDisplayDate(appt.appointmentDate)} · {formatDisplayTime(appt.startTime)} –{" "}
                    {formatDisplayTime(appt.endTime)}
                  </div>

                  {appt.reason && (
                    <p className="mt-2 text-xs text-[var(--text-secondary)]">
                      Reason: {appt.reason}
                    </p>
                  )}

                  {appt.reminderLogs?.[0] && (
                    <div className="mt-3 rounded border border-[#BBD5DC] bg-[var(--brand-tint)] px-3 py-2 text-xs">
                      <span className="font-code font-semibold text-[var(--brand-primary)]">
                        [{appt.reminderLogs[0].channel} · {appt.reminderLogs[0].windowType}]
                      </span>{" "}
                      <span className="text-[var(--text-primary)]">
                        {appt.reminderLogs[0].messagePreview}
                      </span>
                    </div>
                  )}
                </div>

                {["BOOKED", "CHECKED_IN"].includes(appt.status) && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border-hairline)] pt-3">
                    {appt.status === "BOOKED" && appt.reminderStatus !== "CONFIRMED" && (
                      <button
                        type="button"
                        disabled={confirmingId === appt.id}
                        onClick={() => handleConfirmAttendance(appt)}
                        className="min-h-[38px] rounded bg-[var(--status-success)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        {confirmingId === appt.id ? "Confirming..." : "Confirm Attendance"}
                      </button>
                    )}
                    {canRescheduleAppointment(appt) ? (
                      <button
                        type="button"
                        onClick={() => setRescheduleTarget(appt)}
                        className="min-h-[38px] rounded border border-[var(--border-strong)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                      >
                        Reschedule
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        title="Appointments can only be rescheduled once."
                        className="min-h-[38px] cursor-not-allowed rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-muted)]"
                      >
                        Reschedule Limit Reached (1/1)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setCancelTarget(appt)}
                      className="min-h-[38px] rounded border border-[#E5B4B4] px-3 py-1.5 text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                    >
                      Cancel Visit
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Past &amp; Closed Visits ({history.length})
        </h2>

        {history.length === 0 ? (
          <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-secondary)]">
            No historical visits recorded.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Code</th>
                  <th className="px-4 py-2.5 font-medium">Date &amp; Time</th>
                  <th className="px-4 py-2.5 font-medium">Physician</th>
                  <th className="px-4 py-2.5 font-medium">Branch</th>
                  <th className="px-4 py-2.5 font-medium">Notes</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {history.map((appt) => (
                  <tr key={appt.id}>
                    <td className="px-4 py-2.5 font-code text-xs">{appt.bookingCode}</td>
                    <td className="px-4 py-2.5 font-code text-xs">
                      {appt.appointmentDate} · {formatDisplayTime(appt.startTime)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium">{appt.doctor.name}</div>
                      <div className="text-xs text-[var(--text-muted)]">{appt.doctor.specialty}</div>
                    </td>
                    <td className="px-4 py-2.5 text-xs">{appt.clinic.name}</td>
                    <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                      {appt.clinicalNotes || appt.cancellationReason || "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={appt.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {rescheduleTarget && (
        <RescheduleModal
          appointment={rescheduleTarget}
          onClose={() => setRescheduleTarget(null)}
          onRescheduled={async (newAppt) => {
            const created = newAppt as PatientAppointmentItem;
            setRescheduleTarget(null);
            setBanner(
              `Appointment rescheduled to ${formatDisplayDate(created.appointmentDate)} at ${formatDisplayTime(created.startTime)} (New code: ${created.bookingCode}).`
            );
            await reloadAppointments();
          }}
        />
      )}

      {cancelTarget && (
        <CancelModal
          appointment={cancelTarget}
          onClose={() => setCancelTarget(null)}
          onCancelled={async () => {
            setCancelTarget(null);
            setBanner("Appointment cancelled and slot released.");
            await reloadAppointments();
          }}
        />
      )}
    </div>
  );
}
