"use client";

import { useEffect, useState } from "react";
import { StatusBadge } from "@frontend/components/StatusBadge";
import { formatDisplayDate, formatDisplayTime } from "@shared/date-utils";

interface PatientHistoryPayload {
  patient: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    dateOfBirth: string | null;
    source: string;
  };
  stats: {
    totalVisits: number;
    completed: number;
    noShows: number;
    cancelled: number;
  };
  visits: Array<{
    id: string;
    bookingCode: string;
    appointmentDate: string;
    startTime: string;
    status: string;
    source: string;
    reason: string;
    clinicalNotes?: string;
    cancellationReason: string | null;
    clinic: { name: string };
    doctor: { name: string; specialty: string };
  }>;
}

export function PatientHistoryDrawer({
  patientId,
  patientName,
  onClose,
}: {
  patientId: string;
  patientName: string;
  onClose: () => void;
}) {
  const [payload, setPayload] = useState<PatientHistoryPayload | null>(null);
  const [loadedForId, setLoadedForId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  const loading = loadedForId !== patientId;

  useEffect(() => {
    let active = true;
    fetch(`/api/doctor/patients/${patientId}/history`, {
      headers: { "x-portal": "DOCTOR" },
    })
      .then(async (res) => {
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setError(data.error ?? "Unable to load patient history.");
          setPayload(null);
        } else {
          setPayload(data);
          setError(null);
        }
      })
      .catch(() => {
        if (active) setError("Network error while loading history.");
      })
      .finally(() => {
        if (active) setLoadedForId(patientId);
      });

    return () => {
      active = false;
    };
  }, [patientId]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-drawer-title"
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] px-6 py-5">
          <div>
            <p className="font-code text-xs uppercase tracking-wider text-[var(--brand-primary)]">
              Patient Chart &amp; Visit History
            </p>
            <h2 id="history-drawer-title" className="font-editorial mt-1 text-2xl font-medium">
              {patientName}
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

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading ? (
            <p className="text-sm text-[var(--text-secondary)]">Loading patient visit records...</p>
          ) : error ? (
            <div className="rounded border border-[#E5B4B4] bg-[var(--status-danger-bg)] px-4 py-3 text-sm text-[var(--status-danger)]">
              {error}
            </div>
          ) : payload ? (
            <>
              <div className="rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-sm space-y-1">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-code text-xs text-[var(--text-secondary)]">
                    {payload.patient.phone} · {payload.patient.email}
                  </span>
                  <span className="rounded bg-white px-2 py-0.5 font-code text-[11px] border border-[var(--border-hairline)]">
                    Record Source: {payload.patient.source}
                  </span>
                </div>
                {payload.patient.dateOfBirth && (
                  <div className="font-code text-xs text-[var(--text-muted)]">
                    DOB: {payload.patient.dateOfBirth}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded border border-[var(--border-hairline)] p-3">
                  <div className="text-xs text-[var(--text-secondary)]">Total Visits</div>
                  <div className="font-code mt-1 text-xl font-semibold">
                    {payload.stats.totalVisits}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-hairline)] p-3">
                  <div className="text-xs text-[var(--text-secondary)]">Completed</div>
                  <div className="font-code mt-1 text-xl font-semibold text-[var(--status-success)]">
                    {payload.stats.completed}
                  </div>
                </div>
                <div className="rounded border border-[var(--border-hairline)] p-3">
                  <div className="text-xs text-[var(--text-secondary)]">Prior No-Shows</div>
                  <div className="font-code mt-1 text-xl font-semibold text-[var(--status-danger)]">
                    {payload.stats.noShows}
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  Chronological Visit Log (Across All 5 Clinics)
                </h3>

                {payload.visits.map((v) => (
                  <div
                    key={v.id}
                    className="rounded border border-[var(--border-hairline)] p-3.5 text-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-code text-xs font-medium">
                        {formatDisplayDate(v.appointmentDate)} · {formatDisplayTime(v.startTime)}
                      </span>
                      <StatusBadge status={v.status} />
                    </div>
                    <div className="mt-1.5 text-xs font-medium text-[var(--text-primary)]">
                      {v.doctor.name} ({v.doctor.specialty}) · {v.clinic.name}
                    </div>
                    {v.reason && (
                      <div className="mt-1 text-xs text-[var(--text-secondary)]">
                        Visit reason: {v.reason}
                      </div>
                    )}
                    {v.clinicalNotes && (
                      <div className="mt-1 rounded bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]">
                        <span className="font-semibold">Clinical note:</span> {v.clinicalNotes}
                      </div>
                    )}
                    {v.cancellationReason && (
                      <div className="mt-1 text-xs text-[var(--status-danger)]">
                        Note: {v.cancellationReason}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
