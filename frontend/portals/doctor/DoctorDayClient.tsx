"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StatusBadge } from "@frontend/components/StatusBadge";
import { addDays, formatDisplayDate, formatDisplayTime, formatLocalDate } from "@shared/date-utils";
import { PatientHistoryDrawer } from "./PatientHistoryDrawer";

export interface DoctorAppointmentRow {
  id: string;
  bookingCode: string;
  appointmentDate: string;
  startTime: string;
  endTime: string;
  status: string;
  source: string;
  reason: string;
  clinicalNotes?: string;
  cancellationReason?: string | null;
  reminderStatus: string;
  clinic: { id: string; name: string };
  patient: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    dateOfBirth: string | null;
  };
  patientStats: {
    completedCount: number;
    noShowCount: number;
  };
}

export interface DoctorDayPayload {
  date: string;
  doctor: {
    id: string;
    name: string;
    specialty: string;
    slotDurationMin: number;
    clinic: { id: string; name: string; code: string; address: string };
  };
  schedule: {
    startTime: string;
    endTime: string;
    clinic: { id: string; name: string };
  } | null;
  schedules?: Array<{
    startTime: string;
    endTime: string;
    clinic: { id: string; name: string };
  }>;
  summary: {
    total: number;
    waitingNow: number;
    inProgress: number;
    remaining: number;
    completed: number;
    noShow: number;
  };
  appointments: DoctorAppointmentRow[];
  syncedAt: string;
}

export function DoctorDayClient({
  initialData,
}: {
  initialData: DoctorDayPayload;
}) {
  const [data, setData] = useState<DoctorDayPayload>(initialData);
  const [selectedDate, setSelectedDate] = useState(initialData.date);
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const [historyTarget, setHistoryTarget] = useState<{
    patientId: string;
    patientName: string;
  } | null>(null);
  const [noteTarget, setNoteTarget] = useState<DoctorAppointmentRow | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const todayStr = formatLocalDate(new Date());
  const tomorrowStr = formatLocalDate(addDays(new Date(), 1));

  const fetchDay = useCallback(async (date: string) => {
    const reqId = ++requestSeqRef.current;
    setRefreshing(true);
    try {
      const res = await fetch(`/api/doctor/day?date=${encodeURIComponent(date)}`, {
        headers: { "x-portal": "DOCTOR" },
      });
      if (res.ok && reqId === requestSeqRef.current) {
        const payload: DoctorDayPayload = await res.json();
        setData(payload);
      }
    } finally {
      if (reqId === requestSeqRef.current) {
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      fetchDay(selectedDate);
    }, 10000);
    return () => clearInterval(timer);
  }, [fetchDay, selectedDate]);

  async function updateStatus(
    appointmentId: string,
    status: "IN_PROGRESS" | "COMPLETED" | "NO_SHOW"
  ) {
    setBusyId(appointmentId);
    setError(null);
    setBanner(null);
    try {
      const res = await fetch(`/api/doctor/appointments/${appointmentId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-portal": "DOCTOR",
        },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error ?? "Unable to update consultation status.");
        return;
      }
      await fetchDay(selectedDate);
    } catch {
      setError("Network error while updating consultation status.");
    } finally {
      setBusyId(null);
    }
  }

  function openNoteEditor(appt: DoctorAppointmentRow) {
    setNoteTarget(appt);
    setNoteDraft(
      appt.status === "NO_SHOW"
        ? appt.cancellationReason ?? ""
        : appt.clinicalNotes ?? ""
    );
  }

  async function saveClinicalNote(markCompleted = false) {
    if (!noteTarget) return;
    setSavingNote(true);
    setError(null);
    setBanner(null);
    try {
      const payload =
        noteTarget.status === "NO_SHOW"
          ? { status: "NO_SHOW" as const, note: noteDraft.trim() }
          : {
              ...(markCompleted ? { status: "COMPLETED" as const } : {}),
              clinicalNotes: noteDraft.trim(),
            };
      const res = await fetch(`/api/doctor/appointments/${noteTarget.id}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-portal": "DOCTOR",
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error ?? "Unable to save encounter note.");
        return;
      }
      setBanner(
        markCompleted
          ? `Saved clinical note and completed visit for ${noteTarget.patient.fullName}.`
          : `Saved encounter note for ${noteTarget.patient.fullName}.`
      );
      setNoteTarget(null);
      setNoteDraft("");
      await fetchDay(selectedDate);
    } catch {
      setError("Network error while saving encounter note.");
    } finally {
      setSavingNote(false);
    }
  }

  const filteredAppointments = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.appointments;
    return data.appointments.filter(
      (a) =>
        a.patient.fullName.toLowerCase().includes(q) ||
        a.bookingCode.toLowerCase().includes(q) ||
        a.reason.toLowerCase().includes(q)
    );
  }, [data.appointments, search]);

  const waitingPatients = useMemo(
    () => data.appointments.filter((a) => a.status === "CHECKED_IN"),
    [data.appointments]
  );

  const syncedLabel = useMemo(() => {
    try {
      return new Date(data.syncedAt).toLocaleTimeString("en-US", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    } catch {
      return "just now";
    }
  }, [data.syncedAt]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-md border border-[var(--border-hairline)] border-l-4 border-l-[#3730A3] bg-[var(--bg-surface)] p-5 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-code text-xs uppercase tracking-wider text-[#3730A3]">
              Physician Daily Schedule
            </span>
            <span className="rounded bg-[#EEF2FF] px-2 py-0.5 font-code text-[11px] font-medium text-[#3730A3]">
              Doctor Workspace
            </span>
            <span className="font-code text-[11px] text-[var(--text-muted)]">
              Synced {syncedLabel} {refreshing ? "· updating..." : ""}
            </span>
          </div>
          <h1 className="font-editorial mt-1 text-3xl font-medium">
            {data.doctor.name}
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {data.doctor.specialty} ·{" "}
            {(() => {
              const shifts =
                data.schedules && data.schedules.length > 0
                  ? data.schedules
                  : data.schedule
                  ? [data.schedule]
                  : [];
              if (shifts.length === 0) {
                return `${data.doctor.clinic.name} · No shift scheduled on this date`;
              }
              return shifts
                .map(
                  (s) =>
                    `${s.clinic.name} (${formatDisplayTime(s.startTime)} – ${formatDisplayTime(s.endTime)})`
                )
                .join(" · ");
            })()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedDate(todayStr);
              fetchDay(todayStr);
            }}
            className={`min-h-[42px] rounded border px-3.5 py-2 text-xs font-medium ${
              selectedDate === todayStr
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                : "border-[var(--border-strong)] bg-white"
            }`}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedDate(tomorrowStr);
              fetchDay(tomorrowStr);
            }}
            className={`min-h-[42px] rounded border px-3.5 py-2 text-xs font-medium ${
              selectedDate === tomorrowStr
                ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                : "border-[var(--border-strong)] bg-white"
            }`}
          >
            Tomorrow
          </button>
          <input
            aria-label="Select physician day"
            type="date"
            value={selectedDate}
            onChange={(e) => {
              if (!e.target.value) return;
              setSelectedDate(e.target.value);
              fetchDay(e.target.value);
            }}
            className="min-h-[42px] rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 font-code text-sm"
          />
          <button
            type="button"
            onClick={() => fetchDay(selectedDate)}
            className="min-h-[42px] rounded border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            Refresh
          </button>
        </div>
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

      {/* Waiting in Lobby Highlight */}
      {waitingPatients.length > 0 && (
        <section
          aria-label="Patients checked in and waiting"
          className="rounded-md border border-[#BFE0D0] bg-[var(--status-success-bg)] p-4 sm:p-5"
        >
          <div className="font-code text-xs uppercase tracking-wider text-[var(--status-success)]">
            Ready in Waiting Area ({waitingPatients.length})
          </div>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {waitingPatients.map((appt) => (
              <div
                key={`waiting-${appt.id}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#BFE0D0] bg-white p-3.5"
              >
                <div>
                  <div className="font-code text-xs font-semibold text-[var(--brand-primary)]">
                    {formatDisplayTime(appt.startTime)} · {appt.bookingCode}
                  </div>
                  <div className="text-sm font-semibold">{appt.patient.fullName}</div>
                  <div className="text-xs text-[var(--text-secondary)]">{appt.reason}</div>
                </div>
                <button
                  type="button"
                  disabled={busyId === appt.id}
                  onClick={() => updateStatus(appt.id, "IN_PROGRESS")}
                  className="min-h-[42px] rounded bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
                >
                  Start Consultation
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Total Scheduled", value: data.summary.total, tone: "text-[var(--text-primary)]" },
          { label: "Checked In (Lobby)", value: data.summary.waitingNow, tone: "text-[var(--status-success)]" },
          { label: "In Consultation", value: data.summary.inProgress, tone: "text-[var(--brand-primary)]" },
          { label: "Completed", value: data.summary.completed, tone: "text-[var(--text-secondary)]" },
          { label: "No-Show", value: data.summary.noShow, tone: "text-[var(--status-danger)]" },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3"
          >
            <div className="text-xs text-[var(--text-secondary)]">{stat.label}</div>
            <div className={`font-code mt-1 text-2xl font-semibold ${stat.tone}`}>
              {stat.value}
            </div>
          </div>
        ))}
      </div>

      {/* Chronological Timeline */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Schedule for {formatDisplayDate(data.date)}
          </h2>
          <input
            type="search"
            aria-label="Filter assigned appointments"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter your patients or BK code..."
            className="min-h-[38px] w-full rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm sm:w-64"
          />
        </div>

        {filteredAppointments.length === 0 ? (
          <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            {data.appointments.length === 0
              ? `No appointments scheduled for ${formatDisplayDate(data.date)}.`
              : "No matching appointments found in your schedule."}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredAppointments.map((appt) => {
              const isBusy = busyId === appt.id;
              return (
                <div
                  key={appt.id}
                  className="flex flex-col gap-4 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="grid flex-1 gap-3 sm:grid-cols-12 sm:items-center">
                    <div className="sm:col-span-3">
                      <div className="font-code text-base font-semibold">
                        {formatDisplayTime(appt.startTime)} – {formatDisplayTime(appt.endTime)}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="font-code text-xs text-[var(--brand-primary)]">
                          {appt.bookingCode}
                        </span>
                        <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-code text-[10px] text-[var(--text-secondary)]">
                          {appt.source}
                        </span>
                      </div>
                    </div>

                    <div className="sm:col-span-4">
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {appt.patient.fullName}
                      </div>
                      <div className="font-code text-xs text-[var(--text-secondary)]">
                        {appt.patientStats.completedCount} prior visits ·{" "}
                        <span
                          className={
                            appt.patientStats.noShowCount > 0
                              ? "text-[var(--status-danger)] font-medium"
                              : ""
                          }
                        >
                          {appt.patientStats.noShowCount} no-shows
                        </span>
                      </div>
                    </div>

                    <div className="sm:col-span-3">
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        {appt.reason || "General consultation"}
                      </div>
                      <div className="text-xs text-[var(--text-muted)]">{appt.clinic.name}</div>
                      {appt.clinicalNotes && (
                        <div className="mt-1 rounded bg-[var(--bg-canvas)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
                          Note: {appt.clinicalNotes}
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <StatusBadge status={appt.status} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setHistoryTarget({
                          patientId: appt.patient.id,
                          patientName: appt.patient.fullName,
                        })
                      }
                      className="min-h-[42px] rounded border border-[var(--border-strong)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                    >
                      Patient History
                    </button>

                    {!["CANCELLED", "RESCHEDULED"].includes(appt.status) && (
                      <button
                        type="button"
                        onClick={() => openNoteEditor(appt)}
                        className="min-h-[42px] rounded border border-[#C7D2FE] bg-[#EEF2FF] px-3.5 py-2 text-xs font-medium text-[#3730A3] hover:opacity-90"
                      >
                        {appt.clinicalNotes ? "Edit Note" : "Clinical Note"}
                      </button>
                    )}

                    {(appt.status === "BOOKED" || appt.status === "CHECKED_IN") && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => updateStatus(appt.id, "IN_PROGRESS")}
                          className="min-h-[42px] rounded bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
                        >
                          Start Consultation
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => updateStatus(appt.id, "NO_SHOW")}
                          className="min-h-[42px] rounded border border-[#E5B4B4] px-3 py-2 text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] disabled:opacity-50"
                        >
                          No-Show
                        </button>
                      </>
                    )}

                    {appt.status === "IN_PROGRESS" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateStatus(appt.id, "COMPLETED")}
                        className="min-h-[42px] rounded bg-[var(--status-success)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        Complete Visit
                      </button>
                    )}

                    {appt.status === "NO_SHOW" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => updateStatus(appt.id, "IN_PROGRESS")}
                        className="min-h-[42px] rounded border border-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary)] hover:bg-[var(--brand-tint)] disabled:opacity-50"
                      >
                        Start Consultation
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {historyTarget && (
        <PatientHistoryDrawer
          patientId={historyTarget.patientId}
          patientName={historyTarget.patientName}
          onClose={() => setHistoryTarget(null)}
        />
      )}

      {noteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clinical-note-title"
        >
          <div className="w-full max-w-lg rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-[var(--border-hairline)] pb-3">
              <div>
                <p className="font-code text-xs uppercase text-[#3730A3]">
                  {noteTarget.status === "NO_SHOW" ? "No-Show Note" : "Clinical Encounter Note"} ·{" "}
                  {noteTarget.bookingCode}
                </p>
                <h2 id="clinical-note-title" className="font-editorial mt-1 text-2xl font-medium">
                  {noteTarget.patient.fullName}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setNoteTarget(null)}
                className="rounded border border-[var(--border-strong)] px-3 py-1 text-xs font-medium"
              >
                Close
              </button>
            </div>

            <div>
              <label htmlFor="doc-clinical-note" className="block text-xs font-medium text-[var(--text-secondary)]">
                {noteTarget.status === "NO_SHOW"
                  ? "Reason / follow-up note"
                  : "Assessment, guidance, and follow-up plan"}
              </label>
              <textarea
                id="doc-clinical-note"
                rows={4}
                maxLength={2000}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Enter consultation findings, care plan, or follow-up instructions..."
                className="mt-1.5 block w-full rounded border border-[var(--border-strong)] p-3 text-sm outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNoteTarget(null)}
                className="min-h-[40px] rounded border border-[var(--border-strong)] px-4 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingNote}
                onClick={() => saveClinicalNote(false)}
                className="min-h-[40px] rounded bg-[var(--brand-primary)] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
              >
                {savingNote ? "Saving..." : "Save Note"}
              </button>
              {noteTarget.status === "IN_PROGRESS" && (
                <button
                  type="button"
                  disabled={savingNote}
                  onClick={() => saveClinicalNote(true)}
                  className="min-h-[40px] rounded bg-[var(--status-success)] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
                >
                  Save &amp; Complete Visit
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
