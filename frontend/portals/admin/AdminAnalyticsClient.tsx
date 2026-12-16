"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CancelModal } from "@frontend/components/CancelModal";
import { StatusBadge } from "@frontend/components/StatusBadge";
import type { AnalyticsRange, AnalyticsSummary } from "@backend/services/analytics";
import { formatDisplayDate, formatDisplayTime } from "@shared/date-utils";

const emptySubscribe = () => () => {};

function useIsClient(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}

const RANGE_OPTIONS: Array<{ id: AnalyticsRange; label: string }> = [
  { id: "60d", label: "Past 60 Days (Baseline)" },
  { id: "30d", label: "Past 30 Days" },
  { id: "7d", label: "Past 7 Days" },
  { id: "upcoming", label: "Upcoming 14 Days" },
  { id: "all", label: "All Records" },
];

type SortField = "utilizationPct" | "noShowRatePct" | "totalAppointments";

export function AdminAnalyticsClient({
  initialData,
}: {
  initialData: AnalyticsSummary;
}) {
  const isClient = useIsClient();
  const [data, setData] = useState<AnalyticsSummary>(initialData);
  const [loading, setLoading] = useState(false);
  const [sortBy, setSortBy] = useState<SortField>("utilizationPct");
  const [sortAsc, setSortAsc] = useState(false);
  const [apptSearch, setApptSearch] = useState("");
  const [apptStatusFilter, setApptStatusFilter] = useState("");
  const [apptClinicFilter, setApptClinicFilter] = useState("");
  const [filteredBookings, setFilteredBookings] = useState<AnalyticsSummary["recentBookings"] | null>(null);
  const [searchingBookings, setSearchingBookings] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<AnalyticsSummary["recentBookings"][number] | null>(null);
  const requestSeqRef = useRef(0);
  const rangeRef = useRef<AnalyticsRange>(initialData.range);

  const changeRange = useCallback(async (range: AnalyticsRange, silent = false) => {
    rangeRef.current = range;
    const reqId = ++requestSeqRef.current;
    if (!silent) setLoading(true);
    try {
      const res = await fetch(`/api/admin/analytics?range=${range}`, {
        headers: { "x-portal": "ADMIN" },
      });
      if (res.ok && reqId === requestSeqRef.current) {
        const next: AnalyticsSummary = await res.json();
        setData(next);
      }
    } finally {
      if (!silent && reqId === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      changeRange(rangeRef.current, true);
    }, 10000);
    return () => clearInterval(timer);
  }, [changeRange]);

  const sortedDoctors = useMemo(() => {
    const copy = [...data.byDoctor];
    copy.sort((a, b) => {
      const diff = a[sortBy] - b[sortBy];
      return sortAsc ? diff : -diff;
    });
    return copy;
  }, [data.byDoctor, sortBy, sortAsc]);

  const maxHeatmapCount = useMemo(() => {
    let max = 1;
    for (const day of data.heatmap) {
      for (const h of day.hours) {
        if (h.count > max) max = h.count;
      }
    }
    return max;
  }, [data.heatmap]);

  function toggleSort(field: SortField) {
    if (sortBy === field) {
      setSortAsc((v) => !v);
    } else {
      setSortBy(field);
      setSortAsc(false);
    }
  }

  function exportUtilizationCsv() {
    const headers = [
      "Type",
      "Name",
      "Branch",
      "Specialty",
      "CapacitySlots",
      "Visits",
      "NoShows",
      "Cancelled",
      "UtilizationPct",
      "NoShowRatePct",
    ];
    const rows = [
      ...data.byClinic.map((c) => [
        "CLINIC",
        c.name,
        c.code,
        "-",
        c.capacitySlots,
        c.bookedOrCompleted,
        c.noShowCount,
        c.cancelledCount,
        c.utilizationPct,
        c.noShowRatePct,
      ]),
      ...data.byDoctor.map((d) => [
        "DOCTOR",
        d.name,
        d.clinicName,
        d.specialty,
        d.capacitySlots,
        d.totalAppointments,
        d.noShowCount,
        d.cancelledCount,
        d.utilizationPct,
        d.noShowRatePct,
      ]),
    ];
    const escapeCell = (val: string | number) => {
      const s = String(val);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      headers.join(","),
      ...rows.map((r) => r.map(escapeCell).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `meridian-utilization-${data.range}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function runAppointmentSearch(nextQ: string, nextClinic: string, nextStatus: string) {
    if (!nextQ.trim() && !nextClinic && !nextStatus) {
      setFilteredBookings(null);
      return;
    }
    setSearchingBookings(true);
    try {
      const params = new URLSearchParams();
      if (nextQ.trim()) params.set("q", nextQ.trim());
      if (nextClinic) params.set("clinicId", nextClinic);
      if (nextStatus) params.set("status", nextStatus);
      params.set("limit", "40");
      const res = await fetch(`/api/admin/appointments?${params.toString()}`, {
        headers: { "x-portal": "ADMIN" },
      });
      if (res.ok) {
        const json = await res.json();
        setFilteredBookings(json.appointments ?? []);
      }
    } finally {
      setSearchingBookings(false);
    }
  }

  const displayedBookings = filteredBookings ?? data.recentBookings;

  function heatColor(count: number): string {
    if (count === 0) return "bg-[var(--bg-canvas)] text-[var(--text-muted)]";
    const ratio = count / maxHeatmapCount;
    if (ratio >= 0.75) return "bg-[#0F4C5C] text-white";
    if (ratio >= 0.5) return "bg-[#2E6E7D] text-white";
    if (ratio >= 0.25) return "bg-[#9DC0C8] text-[#112A30]";
    return "bg-[#E6F0F2] text-[#0F4C5C]";
  }

  return (
    <div className="space-y-8">
      {/* Header & Range Switcher */}
      <div className="flex flex-col gap-4 rounded-md border border-[var(--border-hairline)] border-l-4 border-l-[#065F46] bg-[var(--bg-surface)] p-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="font-code text-xs uppercase tracking-wider text-[#065F46]">
            Chain Executive Dashboard · {data.startDate} to {data.endDate}
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-medium tracking-tight">
            Clinic Utilization &amp; No-Show Analytics
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Live bookings feed, slot utilization, and missed-visit patterns across{" "}
            {data.byClinic.length} clinics and {data.byDoctor.length} physicians.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={loading}
              onClick={() => changeRange(opt.id)}
              className={`min-h-[38px] rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                data.range === opt.id
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                  : "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            disabled={loading}
            onClick={() => changeRange(data.range)}
            className="min-h-[38px] rounded border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            {loading ? "Refreshing..." : "Refresh"}
          </button>
          <button
            type="button"
            onClick={exportUtilizationCsv}
            className="min-h-[38px] rounded border border-[var(--brand-primary)] bg-white px-3 py-1.5 text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Quick Admin Operations Bar */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Link
          href="/admin/reminders"
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--brand-primary)]"
        >
          <div className="font-code text-xs uppercase text-[var(--brand-primary)]">
            Pre-Visit Reminders
          </div>
          <div className="mt-1 text-sm font-semibold">Manage Reminder Queue &rarr;</div>
        </Link>
        <Link
          href="/admin/import"
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--brand-primary)]"
        >
          <div className="font-code text-xs uppercase text-[var(--brand-primary)]">
            CSV Data Import
          </div>
          <div className="mt-1 text-sm font-semibold">Import Patients &amp; Visit History &rarr;</div>
        </Link>
        <Link
          href="/admin/staff"
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--brand-primary)]"
        >
          <div className="font-code text-xs uppercase text-[var(--brand-primary)]">
            Staff &amp; Schedules
          </div>
          <div className="mt-1 text-sm font-semibold">
            Manage {data.byClinic.length} Clinics &amp; {data.byDoctor.length} Doctors &rarr;
          </div>
        </Link>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            Appointments in Range
          </div>
          <div className="font-code mt-1.5 text-3xl font-semibold text-[var(--text-primary)]">
            {data.kpis.totalAppointments.toLocaleString()}
          </div>
          <div className="mt-1 font-code text-xs text-[var(--text-muted)]">
            {data.kpis.completedCount.toLocaleString()} completed ·{" "}
            {data.kpis.cancelledCount.toLocaleString()} cancelled
          </div>
        </div>

        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            Realized Chain Utilization
          </div>
          <div className="font-code mt-1.5 text-3xl font-semibold text-[var(--brand-primary)]">
            {data.kpis.realizedUtilizationPct}%
          </div>
          <div className="mt-1 font-code text-xs text-[var(--text-muted)]">
            Scheduled load: {data.kpis.scheduledLoadPct}% of shift slots
          </div>
        </div>

        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            No-Show Rate (Idle Capacity)
          </div>
          <div className="font-code mt-1.5 text-3xl font-semibold text-[var(--accent-warm)]">
            {data.kpis.overallNoShowRatePct}%
          </div>
          <div className="mt-1 font-code text-xs text-[var(--text-muted)]">
            Unreminded: {data.kpis.unremindedNoShowRatePct}% · Reminded:{" "}
            {data.kpis.remindedNoShowRatePct}%
          </div>
        </div>

        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            Active Double-Booked Slots
          </div>
          <div
            className={`font-code mt-1.5 text-3xl font-semibold ${
              data.kpis.doubleBookedSlots > 0
                ? "text-[var(--status-danger)]"
                : "text-[var(--status-success)]"
            }`}
          >
            {data.kpis.doubleBookedSlots}
          </div>
          <div className="mt-1 text-xs text-[var(--text-muted)]">
            Unique-slot constraint active across all shifts
          </div>
        </div>
      </div>

      {/* LIVE RECENT BOOKINGS FEED */}
      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <p className="font-code text-xs uppercase tracking-wider text-[#065F46]">
              Live Chain Bookings Feed · Auto-Syncs Every 10s
            </p>
            <h2 className="font-editorial mt-1 text-2xl font-medium">
              Latest Patient Appointments ({displayedBookings.length})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search chain appointments"
              value={apptSearch}
              onChange={(e) => {
                const v = e.target.value;
                setApptSearch(v);
                runAppointmentSearch(v, apptClinicFilter, apptStatusFilter);
              }}
              placeholder="Search BK code, patient, doctor..."
              className="min-h-[36px] rounded border border-[var(--border-strong)] bg-white px-3 py-1 text-xs"
            />
            <select
              aria-label="Filter appointments by clinic"
              value={apptClinicFilter}
              onChange={(e) => {
                const v = e.target.value;
                setApptClinicFilter(v);
                runAppointmentSearch(apptSearch, v, apptStatusFilter);
              }}
              className="min-h-[36px] rounded border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs"
            >
              <option value="">All Branches</option>
              {data.byClinic.map((c) => (
                <option key={c.clinicId} value={c.clinicId}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter appointments by status"
              value={apptStatusFilter}
              onChange={(e) => {
                const v = e.target.value;
                setApptStatusFilter(v);
                runAppointmentSearch(apptSearch, apptClinicFilter, v);
              }}
              className="min-h-[36px] rounded border border-[var(--border-strong)] bg-white px-2.5 py-1 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="BOOKED">Booked</option>
              <option value="CHECKED_IN">Checked In</option>
              <option value="IN_PROGRESS">With Doctor</option>
              <option value="COMPLETED">Completed</option>
              <option value="NO_SHOW">No-Show</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <button
              type="button"
              disabled={loading || searchingBookings}
              onClick={() => {
                changeRange(data.range);
                if (filteredBookings !== null) {
                  runAppointmentSearch(apptSearch, apptClinicFilter, apptStatusFilter);
                }
              }}
              className="min-h-[36px] rounded border border-[#065F46] bg-[#ECFDF5] px-3 py-1.5 text-xs font-semibold text-[#065F46] hover:bg-[#D1FAE5] disabled:opacity-60"
            >
              {loading || searchingBookings ? "Syncing..." : "Sync Latest Bookings"}
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {displayedBookings.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">
              No matching appointments found.
            </p>
          ) : (
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 pr-4 font-medium">Booking Code</th>
                  <th className="py-2 pr-4 font-medium">Patient</th>
                  <th className="py-2 pr-4 font-medium">Clinic &amp; Physician</th>
                  <th className="py-2 pr-4 font-medium">Visit Slot</th>
                  <th className="py-2 pr-4 font-medium">Source</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {displayedBookings.map((appt) => (
                  <tr key={appt.id}>
                    <td className="py-2.5 pr-4 font-code text-xs font-semibold text-[#065F46]">
                      {appt.bookingCode}
                    </td>
                    <td className="py-2.5 pr-4">
                      <div className="font-medium text-[var(--text-primary)]">
                        {appt.patientName}
                      </div>
                      <div className="font-code text-[11px] text-[var(--text-muted)]">
                        {appt.patientPhone}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-xs">
                      <div className="font-medium text-[var(--text-primary)]">
                        {appt.doctorName}
                      </div>
                      <div className="text-[var(--text-secondary)]">
                        {appt.clinicName} · {appt.specialty}
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 font-code text-xs">
                      {formatDisplayDate(appt.appointmentDate)} · {formatDisplayTime(appt.startTime)}
                    </td>
                    <td className="py-2.5 pr-4">
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-code text-[10px] text-[var(--text-secondary)]">
                        {appt.source}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4">
                      <div className="flex flex-wrap gap-1.5">
                        <StatusBadge status={appt.status} />
                        <StatusBadge status={appt.reminderStatus} />
                      </div>
                    </td>
                    <td className="py-2.5 text-right">
                      {["BOOKED", "CHECKED_IN"].includes(appt.status) ? (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(appt)}
                          className="rounded border border-[#E5B4B4] px-2.5 py-1 text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)]"
                        >
                          Cancel
                        </button>
                      ) : (
                        <span className="font-code text-xs text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* SECTION 1: WHO IS BUSY (5 Clinics Bar Chart) */}
      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="border-b border-[var(--border-hairline)] pb-4">
          <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
            Branch Comparison
          </p>
          <h2 className="font-editorial mt-1 text-2xl font-medium">
            Utilization &amp; No-Show Rate by Clinic
          </h2>
        </div>

        <div className="mt-5 h-72 w-full">
          {isClient ? (
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={data.byClinic}
                margin={{ top: 10, right: 20, left: 0, bottom: 10 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E0D8" />
                <XAxis dataKey="code" tick={{ fontSize: 12, fill: "#52525B" }} />
                <YAxis unit="%" tick={{ fontSize: 12, fill: "#52525B" }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E2E0D8",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar
                  dataKey="utilizationPct"
                  name="Utilization %"
                  fill="#0F4C5C"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="noShowRatePct"
                  name="No-Show Rate %"
                  fill="#C85A17"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-[var(--text-muted)]">
              Loading chart...
            </div>
          )}
        </div>

        <div className="mt-4 overflow-x-auto border-t border-[var(--border-hairline)] pt-4">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="py-2 pr-4 font-medium">Clinic</th>
                <th className="py-2 pr-4 font-medium">Doctors</th>
                <th className="py-2 pr-4 font-medium">Shift Capacity</th>
                <th className="py-2 pr-4 font-medium">Visits</th>
                <th className="py-2 pr-4 font-medium">No-Shows</th>
                <th className="py-2 pr-4 font-medium">Cancelled</th>
                <th className="py-2 font-medium">Utilization</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] font-code">
              {data.byClinic.map((c) => (
                <tr key={c.clinicId}>
                  <td className="py-2.5 pr-4 font-sans font-medium text-[var(--text-primary)]">
                    {c.name}
                  </td>
                  <td className="py-2.5 pr-4">{c.doctorCount}</td>
                  <td className="py-2.5 pr-4">{c.capacitySlots}</td>
                  <td className="py-2.5 pr-4">{c.bookedOrCompleted}</td>
                  <td className="py-2.5 pr-4 text-[var(--accent-warm)]">
                    {c.noShowCount} ({c.noShowRatePct}%)
                  </td>
                  <td className="py-2.5 pr-4 text-[var(--text-secondary)]">
                    {c.cancelledCount}
                  </td>
                  <td className="py-2.5 font-semibold text-[var(--brand-primary)]">
                    {c.utilizationPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 2: WHEN (Day of Week x Hour Heatmap) */}
      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="border-b border-[var(--border-hairline)] pb-4">
          <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
            Schedule Density
          </p>
          <h2 className="font-editorial mt-1 text-2xl font-medium">
            Day-of-Week &times; Hour Appointment Heatmap
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Numbers in each cell show scheduled appointments (and no-shows in parentheses). Darker teal indicates peak demand.
          </p>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full border-separate border-spacing-1 text-center font-code text-xs">
            <thead>
              <tr className="text-[var(--text-secondary)]">
                <th className="px-2 py-1 text-left font-sans font-medium">Day</th>
                {data.heatmap[0]?.hours.map((h) => (
                  <th key={h.hour} className="px-2 py-1 font-medium">
                    {h.hourLabel}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.heatmap.map((row) => (
                <tr key={row.dayOfWeek}>
                  <td className="px-2 py-2 text-left font-sans font-medium text-[var(--text-primary)]">
                    {row.dayLabel}
                  </td>
                  {row.hours.map((cell) => (
                    <td
                      key={cell.hour}
                      className={`rounded px-2 py-2 ${heatColor(cell.count)}`}
                      title={`${row.dayLabel} ${cell.hourLabel}: ${cell.count} visits, ${cell.noShows} no-shows`}
                    >
                      <div className="font-semibold">{cell.count}</div>
                      {cell.noShows > 0 && (
                        <div className="text-[10px] opacity-85">({cell.noShows} NS)</div>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 3: WHY (No-Show Causes & Booking Channels) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
            Missed Visit Breakdown
          </p>
          <h2 className="font-editorial mt-1 text-2xl font-medium">
            Recorded Reasons for Missed Visits
          </h2>

          <div className="mt-4 space-y-3">
            {data.reasonsBreakdown.length === 0 ? (
              <p className="text-sm text-[var(--text-secondary)]">
                No missed or cancelled visits in this date window.
              </p>
            ) : (
              data.reasonsBreakdown.map((item) => (
                <div key={item.reason} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-primary)]">
                      {item.reason}
                    </span>
                    <span className="font-code text-[var(--text-secondary)]">
                      {item.count} ({item.sharePct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded bg-[var(--bg-subtle)]">
                    <div
                      className="h-2 rounded bg-[var(--accent-warm)]"
                      style={{ width: `${Math.min(100, item.sharePct)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
          <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
            Booking Channel Analysis
          </p>
          <h2 className="font-editorial mt-1 text-2xl font-medium">
            No-Show Rate by Booking Source
          </h2>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Attendance outcomes across online self-service, phone, and walk-in bookings.
          </p>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 font-medium">Source</th>
                  <th className="py-2 font-medium">Visits</th>
                  <th className="py-2 font-medium">No-Shows</th>
                  <th className="py-2 font-medium">No-Show %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] font-code text-xs">
                {data.bySource.map((row) => (
                  <tr key={row.source}>
                    <td className="py-3 font-semibold text-[var(--text-primary)]">
                      {row.source}
                    </td>
                    <td className="py-3">{row.total}</td>
                    <td className="py-3 text-[var(--accent-warm)]">{row.noShows}</td>
                    <td className="py-3 font-semibold">{row.noShowRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* SECTION 4: ALL 22 DOCTORS BREAKDOWN */}
      <section className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
              Physician Roster Performance
            </p>
            <h2 className="font-editorial mt-1 text-2xl font-medium">
              All {data.byDoctor.length} Physicians — Utilization &amp; Idle Impact
            </h2>
          </div>

          <div className="flex flex-wrap gap-1.5 font-code text-xs">
            {(
              [
                { field: "utilizationPct", label: "Sort: Utilization" },
                { field: "noShowRatePct", label: "Sort: No-Show %" },
                { field: "totalAppointments", label: "Sort: Volume" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.field}
                type="button"
                onClick={() => toggleSort(btn.field)}
                className={`rounded border px-2.5 py-1.5 ${
                  sortBy === btn.field
                    ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                    : "border-[var(--border-hairline)] text-[var(--text-secondary)]"
                }`}
              >
                {btn.label} {sortBy === btn.field ? (sortAsc ? "↑" : "↓") : ""}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-secondary)]">
              <tr>
                <th className="py-2.5 pr-4 font-medium">Physician</th>
                <th className="py-2.5 pr-4 font-medium">Branch</th>
                <th className="py-2.5 pr-4 font-medium">Specialty</th>
                <th className="py-2.5 pr-4 font-medium">Capacity</th>
                <th className="py-2.5 pr-4 font-medium">Booked</th>
                <th className="py-2.5 pr-4 font-medium">No-Shows</th>
                <th className="py-2.5 pr-4 font-medium">Cancelled</th>
                <th className="py-2.5 font-medium">Utilization</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {sortedDoctors.map((doc) => (
                <tr key={doc.doctorId}>
                  <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                    {doc.name}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-[var(--text-secondary)]">
                    {doc.clinicName}
                  </td>
                  <td className="py-2.5 pr-4 text-xs text-[var(--text-secondary)]">
                    {doc.specialty}
                  </td>
                  <td className="py-2.5 pr-4 font-code text-xs">{doc.capacitySlots}</td>
                  <td className="py-2.5 pr-4 font-code text-xs">{doc.totalAppointments}</td>
                  <td className="py-2.5 pr-4 font-code text-xs text-[var(--accent-warm)]">
                    {doc.noShowCount} ({doc.noShowRatePct}%)
                  </td>
                  <td className="py-2.5 pr-4 font-code text-xs text-[var(--text-secondary)]">
                    {doc.cancelledCount}
                  </td>
                  <td className="py-2.5 font-code text-xs font-semibold text-[var(--brand-primary)]">
                    {doc.utilizationPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {cancelTarget && (
        <CancelModal
          appointment={{
            id: cancelTarget.id,
            bookingCode: cancelTarget.bookingCode,
            appointmentDate: cancelTarget.appointmentDate,
            startTime: cancelTarget.startTime,
            doctor: { name: cancelTarget.doctorName },
            clinic: { name: cancelTarget.clinicName },
          }}
          portal="ADMIN"
          onClose={() => setCancelTarget(null)}
          onCancelled={async () => {
            setCancelTarget(null);
            await changeRange(data.range);
            if (filteredBookings !== null) {
              await runAppointmentSearch(apptSearch, apptClinicFilter, apptStatusFilter);
            }
          }}
        />
      )}
    </div>
  );
}
