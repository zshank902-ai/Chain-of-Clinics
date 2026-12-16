"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CancelModal } from "@frontend/components/CancelModal";
import { RescheduleModal } from "@frontend/components/RescheduleModal";
import { StatusBadge } from "@frontend/components/StatusBadge";
import { formatDisplayDate, formatDisplayTime } from "@shared/date-utils";
import type { DoctorAvailability } from "@backend/services/slots";
import { canRescheduleAppointment } from "@shared/types";
import { WalkInBookingModal } from "./WalkInBookingModal";

export interface DeskAppointmentRow {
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
  rescheduleCount?: number;
  rescheduledFromId?: string | null;
  reminderStatus: string;
  doctor: { id: string; name: string; specialty: string; slotDurationMin: number };
  patient: { id: string; fullName: string; phone: string; email: string };
}

export interface DeskQueuePayload {
  date: string;
  clinic: {
    id: string;
    code: string;
    name: string;
    address: string;
    phone: string;
    openTime: string;
    closeTime: string;
  };
  homeClinicId: string | null;
  allClinics: Array<{
    id: string;
    code: string;
    name: string;
    address: string;
    phone: string;
    openTime: string;
    closeTime: string;
  }>;
  counts: {
    total: number;
    booked: number;
    checkedIn: number;
    inProgress: number;
    completed: number;
    noShow: number;
    cancelled: number;
  };
  appointments: DeskAppointmentRow[];
  currentClinicSlots: DoctorAvailability[];
  otherClinicsSlots: DoctorAvailability[];
  syncedAt: string;
}

type QueueTab = "ACTIVE" | "ALL" | "CHECKED_IN" | "BOOKED" | "COMPLETED" | "CLOSED";

export function DeskBoardClient({
  initialData,
}: {
  initialData: DeskQueuePayload;
}) {
  const [data, setData] = useState<DeskQueuePayload>(initialData);
  const [selectedClinicId, setSelectedClinicId] = useState(initialData.clinic.id);
  const [selectedDate, setSelectedDate] = useState(initialData.date);
  const [activeTab, setActiveTab] = useState<QueueTab>("ACTIVE");
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showCurrentSlots, setShowCurrentSlots] = useState(false);
  const [showOtherClinics, setShowOtherClinics] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<DeskAppointmentRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<DeskAppointmentRow | null>(null);
  const [preselectedTarget, setPreselectedTarget] = useState<{
    clinicId: string;
    doctorId: string;
    startTime: string;
  } | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const portalHeader = initialData.allClinics.length > 1 ? "ADMIN" : "FRONT_DESK";

  const fetchQueue = useCallback(
    async (clinicId: string, date: string) => {
      const reqId = ++requestSeqRef.current;
      setRefreshing(true);
      try {
        const params = new URLSearchParams({ clinicId, date });
        const res = await fetch(`/api/desk/queue?${params.toString()}`, {
          headers: { "x-portal": portalHeader },
        });
        if (res.ok && reqId === requestSeqRef.current) {
          const payload: DeskQueuePayload = await res.json();
          setData(payload);
        }
      } finally {
        if (reqId === requestSeqRef.current) {
          setRefreshing(false);
        }
      }
    },
    [portalHeader]
  );

  // Auto-refresh polling every 10s for real-time clinic tablet sync
  useEffect(() => {
    const timer = setInterval(() => {
      fetchQueue(selectedClinicId, selectedDate);
    }, 10000);
    return () => clearInterval(timer);
  }, [fetchQueue, selectedClinicId, selectedDate]);

  async function handleStatusUpdate(appointmentId: string, status: string) {
    setBusyId(appointmentId);
    setBanner(null);
    setError(null);
    try {
      const res = await fetch(`/api/desk/appointments/${appointmentId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-portal": portalHeader,
        },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error ?? "Unable to update appointment status.");
        return;
      }
      await fetchQueue(selectedClinicId, selectedDate);
    } catch {
      setError("Network error while updating queue status.");
    } finally {
      setBusyId(null);
    }
  }

  function openWalkInForSlot(clinicId: string, doctorId: string, startTime: string) {
    setPreselectedTarget({ clinicId, doctorId, startTime });
    setModalOpen(true);
  }

  const filteredAppointments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.appointments.filter((appt) => {
      if (appt.status === "RESCHEDULED") return false;
      if (activeTab === "ACTIVE" && !["BOOKED", "CHECKED_IN", "IN_PROGRESS"].includes(appt.status)) {
        return false;
      }
      if (activeTab === "CHECKED_IN" && appt.status !== "CHECKED_IN") return false;
      if (activeTab === "BOOKED" && appt.status !== "BOOKED") return false;
      if (activeTab === "COMPLETED" && appt.status !== "COMPLETED") return false;
      if (activeTab === "CLOSED" && !["NO_SHOW", "CANCELLED"].includes(appt.status)) {
        return false;
      }

      if (!q) return true;
      return (
        appt.patient.fullName.toLowerCase().includes(q) ||
        appt.doctor.name.toLowerCase().includes(q) ||
        appt.bookingCode.toLowerCase().includes(q) ||
        appt.patient.phone.toLowerCase().includes(q)
      );
    });
  }, [data.appointments, activeTab, search]);

  const otherClinicsGrouped = useMemo(() => {
    const map = new Map<
      string,
      { clinicId: string; clinicName: string; clinicAddress: string; doctors: DoctorAvailability[] }
    >();
    for (const doc of data.otherClinicsSlots) {
      let group = map.get(doc.clinicId);
      if (!group) {
        group = {
          clinicId: doc.clinicId,
          clinicName: doc.clinicName,
          clinicAddress: doc.clinicAddress,
          doctors: [],
        };
        map.set(doc.clinicId, group);
      }
      group.doctors.push(doc);
    }
    return Array.from(map.values());
  }, [data.otherClinicsSlots]);

  const canSwitchClinics = data.allClinics.length > 1;
  const totalCurrentClinicSlots = data.currentClinicSlots.reduce(
    (sum, d) => sum + d.availableSlots.length,
    0
  );

  const totalOtherClinicSlots = canSwitchClinics
    ? data.otherClinicsSlots.reduce((sum, d) => sum + d.availableSlots.length, 0)
    : 0;

  const syncedTimeLabel = useMemo(() => {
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
    <div className="space-y-5">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 rounded-md border border-[var(--border-hairline)] border-l-4 border-l-[#C85A17] bg-[var(--bg-surface)] p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-code text-xs uppercase tracking-wider text-[#C85A17]">
              Front Desk Live Queue
            </span>
            <span className="rounded bg-[#FDF4ED] px-2 py-0.5 font-code text-[11px] font-medium text-[#9A3412]">
              {data.clinic.code} Reception
            </span>
            <span className="font-code text-[11px] text-[var(--text-muted)]">
              Synced {syncedTimeLabel} {refreshing ? "· updating..." : ""}
            </span>
          </div>
          <h1 className="font-editorial mt-1 text-2xl font-medium sm:text-3xl">
            {data.clinic.name}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {data.clinic.address} · {formatDisplayDate(data.date)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canSwitchClinics && (
            <select
              aria-label="Switch clinic view"
              value={selectedClinicId}
              onChange={(e) => {
                const nextId = e.target.value;
                setSelectedClinicId(nextId);
                fetchQueue(nextId, selectedDate);
              }}
              className="min-h-[44px] rounded border border-[var(--border-strong)] bg-white px-3 py-2 text-sm font-medium"
            >
              {data.allClinics.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}

          <input
            aria-label="Queue date"
            type="date"
            value={selectedDate}
            onChange={(e) => {
              const nextDate = e.target.value;
              if (!nextDate) return;
              setSelectedDate(nextDate);
              fetchQueue(selectedClinicId, nextDate);
            }}
            className="min-h-[44px] rounded border border-[var(--border-strong)] bg-white px-3 py-2 font-code text-sm"
          />

          <button
            type="button"
            onClick={() => fetchQueue(selectedClinicId, selectedDate)}
            className="min-h-[44px] rounded border border-[var(--border-strong)] bg-white px-3.5 py-2 text-sm font-medium hover:bg-[var(--bg-subtle)]"
          >
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setShowCurrentSlots((v) => !v)}
            className={`min-h-[44px] rounded border px-3.5 py-2 text-sm font-medium transition-colors ${
              showCurrentSlots
                ? "border-[var(--brand-primary)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                : "border-[var(--border-strong)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            }`}
          >
            Open Slots Here ({totalCurrentClinicSlots})
          </button>

          {canSwitchClinics && (
            <button
              type="button"
              onClick={() => setShowOtherClinics((v) => !v)}
              className={`min-h-[44px] rounded border px-3.5 py-2 text-sm font-medium transition-colors ${
                showOtherClinics
                  ? "border-[var(--accent-warm)] bg-[var(--accent-warm-tint)] text-[var(--accent-warm)]"
                  : "border-[var(--border-strong)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              Other Clinics Free ({totalOtherClinicSlots})
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setPreselectedTarget(null);
              setModalOpen(true);
            }}
            className="min-h-[44px] rounded bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-primary-hover)]"
          >
            + Walk-In / Phone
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

      {/* Current Branch Available & Freed Slots Panel */}
      {showCurrentSlots && (
        <section
          aria-label="Open slots at this clinic"
          className="rounded-md border border-[#BBD5DC] bg-[var(--brand-tint)] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#BBD5DC] pb-3">
            <div>
              <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
                Live Branch Slot Capacity
              </p>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Open &amp; freed slots at {data.clinic.name} on {formatDisplayDate(data.date)}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowCurrentSlots(false)}
              className="min-h-[36px] rounded border border-[#BBD5DC] bg-white px-3 py-1 text-xs font-medium"
            >
              Hide Panel
            </button>
          </div>

          {totalCurrentClinicSlots === 0 ? (
            <p className="mt-3 text-sm text-[var(--text-secondary)]">
              No remaining open slots at {data.clinic.name} on {formatDisplayDate(data.date)}.
            </p>
          ) : (
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {data.currentClinicSlots
                .filter((doc) => doc.availableSlots.length > 0)
                .map((doc) => (
                  <div
                    key={doc.doctorId}
                    className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--text-primary)]">{doc.doctorName}</span>
                      <span className="text-[var(--text-muted)]">
                        {doc.specialty} · {doc.availableSlots.length} open
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {doc.availableSlots.map((slot) => (
                        <button
                          key={slot.startTime}
                          type="button"
                          onClick={() =>
                            openWalkInForSlot(doc.clinicId, doc.doctorId, slot.startTime)
                          }
                          className="min-h-[34px] rounded border border-[var(--brand-primary)] px-2.5 py-1 font-code text-xs font-medium text-[var(--brand-primary)] hover:bg-[var(--brand-tint)]"
                        >
                          {formatDisplayTime(slot.startTime)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}

      {/* Cross-Clinic Free Slots Panel */}
      {canSwitchClinics && showOtherClinics && (
        <section
          aria-label="Other clinics free today"
          className="rounded-md border border-[#E6C9B5] bg-[var(--accent-warm-tint)] p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6C9B5] pb-3">
            <div>
              <p className="font-code text-xs uppercase tracking-wider text-[var(--accent-warm)]">
                Cross-Clinic Overflow Visibility
              </p>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Open slots at the other {otherClinicsGrouped.length} clinics on{" "}
                {formatDisplayDate(data.date)}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowOtherClinics(false)}
              className="min-h-[36px] rounded border border-[#D8B29A] bg-white px-3 py-1 text-xs font-medium"
            >
              Hide Panel
            </button>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {otherClinicsGrouped.map((branch) => (
              <div
                key={branch.clinicId}
                className="rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4"
              >
                <div className="font-semibold text-sm text-[var(--text-primary)]">
                  {branch.clinicName}
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  {branch.clinicAddress}
                </div>
                <div className="mt-3 space-y-2.5">
                  {branch.doctors.map((doc) => (
                    <div
                      key={doc.doctorId}
                      className="border-t border-[var(--border-hairline)] pt-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">{doc.doctorName}</span>
                        <span className="text-[var(--text-muted)]">{doc.specialty}</span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {doc.availableSlots.slice(0, 5).map((slot) => (
                          <button
                            key={slot.startTime}
                            type="button"
                            onClick={() =>
                              openWalkInForSlot(doc.clinicId, doc.doctorId, slot.startTime)
                            }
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
            ))}
          </div>
        </section>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Booked", value: data.counts.booked, tone: "text-[var(--text-primary)]" },
          { label: "Checked In", value: data.counts.checkedIn, tone: "text-[var(--status-success)]" },
          { label: "With Doctor", value: data.counts.inProgress, tone: "text-[var(--brand-primary)]" },
          { label: "Completed", value: data.counts.completed, tone: "text-[var(--text-secondary)]" },
          {
            label: "No-Show / Cancelled",
            value: data.counts.noShow + data.counts.cancelled,
            tone: "text-[var(--status-danger)]",
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3"
          >
            <div className="text-xs text-[var(--text-secondary)]">{kpi.label}</div>
            <div className={`font-code mt-1 text-2xl font-semibold ${kpi.tone}`}>
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "ACTIVE", label: "Active Queue" },
              { id: "CHECKED_IN", label: `Checked In (${data.counts.checkedIn})` },
              { id: "BOOKED", label: `Booked (${data.counts.booked})` },
              { id: "COMPLETED", label: `Completed (${data.counts.completed})` },
              { id: "CLOSED", label: "No-Show / Cancelled" },
              { id: "ALL", label: `All (${data.counts.total})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[40px] rounded border px-3 py-1.5 text-xs font-medium ${
                activeTab === tab.id
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white"
                  : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          aria-label="Filter queue"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search patient, doctor, or BK code..."
          className="min-h-[40px] w-full rounded border border-[var(--border-strong)] bg-white px-3 py-1.5 text-sm sm:w-64"
        />
      </div>

      {/* Tablet-Friendly Queue Cards/List */}
      <div className="space-y-2.5">
        {filteredAppointments.length === 0 ? (
          <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            No appointments match this filter at {data.clinic.name} on {formatDisplayDate(data.date)}.
          </div>
        ) : (
          filteredAppointments.map((appt) => {
            const isBusy = busyId === appt.id;
            return (
              <div
                key={appt.id}
                className="flex flex-col gap-4 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 md:flex-row md:items-center md:justify-between"
              >
                <div className="grid flex-1 gap-3 sm:grid-cols-12 sm:items-center">
                  <div className="sm:col-span-3">
                    <div className="font-code text-base font-semibold text-[var(--text-primary)]">
                      {formatDisplayTime(appt.startTime)}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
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
                      {appt.patient.phone}
                    </div>
                    {appt.reason && (
                      <div className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {appt.reason}
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-3">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {appt.doctor.name}
                    </div>
                    <div className="text-xs text-[var(--text-secondary)]">
                      {appt.doctor.specialty}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 sm:col-span-2">
                    <StatusBadge status={appt.status} />
                    <StatusBadge status={appt.reminderStatus} />
                    {((appt.rescheduleCount ?? 0) >= 1 ||
                      Boolean(appt.rescheduledFromId)) && (
                      <span className="rounded border border-[#D4C7A9] bg-[#FDF8EC] px-2 py-0.5 font-code text-[11px] font-medium text-[#7A5B14]">
                        Rescheduled 1/1
                      </span>
                    )}
                  </div>
                </div>

                {/* 44px+ Tap-Friendly Queue Actions */}
                <div className="flex flex-wrap items-center gap-2">
                  {appt.status === "BOOKED" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStatusUpdate(appt.id, "CHECKED_IN")}
                      className="min-h-[44px] rounded bg-[var(--status-success)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      Check In
                    </button>
                  )}

                  {appt.status === "CHECKED_IN" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStatusUpdate(appt.id, "IN_PROGRESS")}
                      className="min-h-[44px] rounded bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-hover)] disabled:opacity-50"
                    >
                      Start Visit
                    </button>
                  )}

                  {(appt.status === "BOOKED" || appt.status === "CHECKED_IN") && (
                    <>
                      {canRescheduleAppointment(appt) ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setRescheduleTarget(appt)}
                          className="min-h-[44px] rounded border border-[var(--border-strong)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                        >
                          Reschedule
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          title="Only one reschedule is allowed per appointment."
                          className="min-h-[44px] cursor-not-allowed rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-muted)]"
                        >
                          Reschedule Used (1/1)
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStatusUpdate(appt.id, "NO_SHOW")}
                        className="min-h-[44px] rounded border border-[#E5B4B4] px-3 py-2 text-xs font-medium text-[var(--status-danger)] hover:bg-[var(--status-danger-bg)] disabled:opacity-50"
                      >
                        No-Show
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setCancelTarget(appt)}
                        className="min-h-[44px] rounded border border-[var(--border-strong)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    </>
                  )}

                  {appt.status === "IN_PROGRESS" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStatusUpdate(appt.id, "COMPLETED")}
                      className="min-h-[44px] rounded bg-[var(--status-success)] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      Complete Visit
                    </button>
                  )}

                  {appt.status === "NO_SHOW" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleStatusUpdate(appt.id, "CHECKED_IN")}
                      className="min-h-[44px] rounded border border-[#BFE0D0] bg-[var(--status-success-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--status-success)] hover:opacity-90 disabled:opacity-50"
                    >
                      Check In (Late)
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {modalOpen && (
        <WalkInBookingModal
          date={selectedDate}
          defaultClinicId={selectedClinicId}
          allClinics={data.allClinics}
          allAvailableDoctors={
            canSwitchClinics
              ? [...data.currentClinicSlots, ...data.otherClinicsSlots]
              : data.currentClinicSlots
          }
          preselectedTarget={preselectedTarget}
          onClose={() => {
            setModalOpen(false);
            setPreselectedTarget(null);
          }}
          onCreated={async (code, clinicName) => {
            setModalOpen(false);
            setPreselectedTarget(null);
            setBanner(`Booked ${code} at ${clinicName}.`);
            await fetchQueue(selectedClinicId, selectedDate);
          }}
        />
      )}

      {rescheduleTarget && (
        <RescheduleModal
          appointment={{
            ...rescheduleTarget,
            clinic: { name: data.clinic.name },
          }}
          portal={portalHeader}
          lockedClinicId={canSwitchClinics ? undefined : data.clinic.id}
          onClose={() => setRescheduleTarget(null)}
          onRescheduled={async (newAppt) => {
            const updated = newAppt as {
              bookingCode: string;
              appointmentDate: string;
              startTime: string;
            };
            setRescheduleTarget(null);
            setBanner(
              `Rescheduled to ${updated.bookingCode} on ${formatDisplayDate(updated.appointmentDate)} at ${formatDisplayTime(updated.startTime)}.`
            );
            await fetchQueue(selectedClinicId, selectedDate);
          }}
        />
      )}

      {cancelTarget && (
        <CancelModal
          appointment={{
            ...cancelTarget,
            clinic: { name: data.clinic.name },
          }}
          portal={portalHeader}
          onClose={() => setCancelTarget(null)}
          onCancelled={async () => {
            const code = cancelTarget.bookingCode;
            setCancelTarget(null);
            setBanner(`Cancelled ${code} and released slot.`);
            await fetchQueue(selectedClinicId, selectedDate);
          }}
        />
      )}
    </div>
  );
}
