"use client";

import { useMemo, useState } from "react";
import { StatusBadge } from "@frontend/components/StatusBadge";
import { formatDisplayDate, formatDisplayTime } from "@shared/date-utils";

interface ReminderAppointment {
  id: string;
  bookingCode: string;
  appointmentDate: string;
  startTime: string;
  reminderStatus: string;
  clinic: { name: string };
  doctor: { name: string; specialty: string };
  patient: { fullName: string; phone: string; email: string };
}

interface ReminderLogItem {
  id: string;
  channel: string;
  windowType: string;
  status: string;
  messagePreview: string;
  sentAt: string | null;
  appointment: {
    bookingCode: string;
    appointmentDate: string;
    startTime: string;
    patient: { fullName: string };
    clinic: { name: string };
  };
}

export interface RemindersPayload {
  smtpConfigured?: boolean;
  upcomingAppointments: ReminderAppointment[];
  logs: ReminderLogItem[];
  stats: {
    totalUpcoming: number;
    pendingSend: number;
    sent: number;
    confirmed: number;
    due24h?: number;
    due2h?: number;
  };
}

export function RemindersClient({
  initialData,
}: {
  initialData: RemindersPayload;
}) {
  const [data, setData] = useState<RemindersPayload>(initialData);
  const [channel, setChannel] = useState<"SMS" | "EMAIL">("SMS");
  const [windowType, setWindowType] = useState<"24H" | "2H">("24H");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const res = await fetch("/api/admin/reminders", {
      headers: { "x-portal": "ADMIN" },
    });
    if (res.ok) {
      setData(await res.json());
    }
  }

  async function runBatch() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-portal": "ADMIN" },
        body: JSON.stringify({ action: "RUN_BATCH", channel, windowType }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to process reminder batch.");
        return;
      }
      setNotice(json.message);
      await reload();
    } catch {
      setError("Network error while running reminder batch.");
    } finally {
      setBusy(false);
    }
  }

  async function runAutomatedDue() {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-portal": "ADMIN" },
        body: JSON.stringify({ action: "RUN_DUE", channel: "AUTO" }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to process automated 24h/2h reminders.");
        return;
      }
      setNotice(json.message);
      await reload();
    } catch {
      setError("Network error while running automated reminder check.");
    } finally {
      setBusy(false);
    }
  }

  async function simulateResponse(
    appointmentId: string,
    action: "SIMULATE_CONFIRM" | "SIMULATE_CANCEL"
  ) {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/admin/reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-portal": "ADMIN" },
        body: JSON.stringify({ action, appointmentId }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Unable to record simulated reply.");
        return;
      }
      setNotice(
        action === "SIMULATE_CONFIRM"
          ? "Patient confirmation recorded."
          : "Patient cancelled via reminder — slot released."
      );
      await reload();
    } catch {
      setError("Network error while recording simulated reply.");
    } finally {
      setBusy(false);
    }
  }

  const filteredUpcoming = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.upcomingAppointments;
    return data.upcomingAppointments.filter(
      (a) =>
        a.bookingCode.toLowerCase().includes(q) ||
        a.patient.fullName.toLowerCase().includes(q) ||
        a.doctor.name.toLowerCase().includes(q) ||
        a.clinic.name.toLowerCase().includes(q) ||
        a.reminderStatus.toLowerCase().includes(q)
    );
  }, [data.upcomingAppointments, search]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return data.logs;
    return data.logs.filter(
      (l) =>
        l.messagePreview.toLowerCase().includes(q) ||
        l.appointment.bookingCode.toLowerCase().includes(q) ||
        l.appointment.patient.fullName.toLowerCase().includes(q) ||
        l.status.toLowerCase().includes(q)
    );
  }, [data.logs, search]);

  const dueTotal = (data.stats.due24h ?? 0) + (data.stats.due2h ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[var(--border-hairline)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
              Attendance &amp; Reminders · 24h / 2h Dispatch
            </p>
            <span
              className={`rounded border px-2 py-0.5 font-code text-[11px] font-medium ${
                data.smtpConfigured
                  ? "border-[#BFE0D0] bg-[var(--status-success-bg)] text-[var(--status-success)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
              }`}
            >
              {data.smtpConfigured
                ? "SMTP Email Enabled"
                : "Local Dispatch Log (Optional SMTP Ready)"}
            </span>
          </div>
          <h1 className="font-editorial mt-1 text-3xl font-medium">
            Pre-Appointment Reminders Console
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Run automated 24h/2h due-window checks or manual reminder batches, and track patient attendance confirmations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={runAutomatedDue}
            className="min-h-[42px] rounded border border-[#065F46] bg-[#ECFDF5] px-4 py-2 text-xs font-semibold text-[#065F46] hover:bg-[#D1FAE5] disabled:opacity-60"
          >
            Run Automated 24h/2h Due Check ({dueTotal} due)
          </button>
          <select
            aria-label="Reminder channel"
            value={channel}
            onChange={(e) => setChannel(e.target.value as "SMS" | "EMAIL")}
            className="min-h-[42px] rounded border border-[var(--border-strong)] bg-white px-3 py-2 font-code text-xs"
          >
            <option value="SMS">SMS Channel</option>
            <option value="EMAIL">Email Channel</option>
          </select>
          <select
            aria-label="Reminder window"
            value={windowType}
            onChange={(e) => setWindowType(e.target.value as "24H" | "2H")}
            className="min-h-[42px] rounded border border-[var(--border-strong)] bg-white px-3 py-2 font-code text-xs"
          >
            <option value="24H">24h Before Visit</option>
            <option value="2H">2h Before Visit</option>
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={runBatch}
            className="min-h-[42px] rounded bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-60"
          >
            {busy ? "Processing..." : `Run Reminder Batch (${data.stats.pendingSend} pending)`}
          </button>
        </div>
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

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Upcoming Booked", value: data.stats.totalUpcoming },
          { label: "Pending Send", value: data.stats.pendingSend },
          { label: "Due Now (24h / 2h)", value: dueTotal },
          { label: "Sent (Awaiting Reply)", value: data.stats.sent },
          { label: "Confirmed by Patient", value: data.stats.confirmed },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3"
          >
            <div className="text-xs text-[var(--text-secondary)]">{kpi.label}</div>
            <div className="font-code mt-1 text-2xl font-semibold">{kpi.value}</div>
          </div>
        ))}
      </div>

      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-semibold">
            Upcoming Appointments Queue ({filteredUpcoming.length})
          </h2>
          <input
            type="search"
            aria-label="Filter reminders"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search patient, BK code, clinic, or status..."
            className="min-h-[38px] w-full rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm sm:w-72"
          />
        </div>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="py-2 pr-4 font-medium">Code</th>
                <th className="py-2 pr-4 font-medium">Visit Date/Time</th>
                <th className="py-2 pr-4 font-medium">Patient</th>
                <th className="py-2 pr-4 font-medium">Branch &amp; Physician</th>
                <th className="py-2 pr-4 font-medium">Reminder</th>
                <th className="py-2 text-right font-medium">Patient Reply</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {filteredUpcoming.slice(0, 40).map((appt) => (
                <tr key={appt.id}>
                  <td className="py-2.5 pr-4 font-code text-xs text-[var(--brand-primary)]">
                    {appt.bookingCode}
                  </td>
                  <td className="py-2.5 pr-4 font-code text-xs">
                    {formatDisplayDate(appt.appointmentDate)} · {formatDisplayTime(appt.startTime)}
                  </td>
                  <td className="py-2.5 pr-4">
                    <div className="font-medium">{appt.patient.fullName}</div>
                    <div className="font-code text-[11px] text-[var(--text-muted)]">
                      {appt.patient.phone}
                    </div>
                  </td>
                  <td className="py-2.5 pr-4 text-xs">
                    <div>{appt.doctor.name}</div>
                    <div className="text-[var(--text-muted)]">{appt.clinic.name}</div>
                  </td>
                  <td className="py-2.5 pr-4">
                    <StatusBadge status={appt.reminderStatus} />
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      {appt.reminderStatus !== "CONFIRMED" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => simulateResponse(appt.id, "SIMULATE_CONFIRM")}
                          className="rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-2.5 py-1 text-xs font-medium text-[var(--status-success)] hover:opacity-90"
                        >
                          Confirm
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => simulateResponse(appt.id, "SIMULATE_CANCEL")}
                        className="rounded border border-[#E5B4B4] px-2.5 py-1 text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                      >
                        Cancel &amp; Free Slot
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
        <h2 className="text-base font-semibold">Dispatch Log ({filteredLogs.length})</h2>
        <div className="mt-3 space-y-2">
          {filteredLogs.slice(0, 35).map((log) => (
            <div
              key={log.id}
              className="flex flex-col gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <span className="font-code font-semibold text-[var(--brand-primary)]">
                  [{log.channel} · {log.windowType}]
                </span>{" "}
                <span className="text-[var(--text-primary)]">{log.messagePreview}</span>
              </div>
              <StatusBadge status={log.status} />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
