import { prisma } from "./db";
import {
  addDays,
  formatLocalDate,
  generateTimeSlots,
  getDayOfWeek,
  parseLocalDate,
} from "@shared/date-utils";

export type AnalyticsRange = "7d" | "30d" | "60d" | "upcoming" | "all";

export interface AnalyticsSummary {
  range: AnalyticsRange;
  startDate: string;
  endDate: string;
  kpis: {
    totalAppointments: number;
    completedCount: number;
    noShowCount: number;
    cancelledCount: number;
    scheduledLoadPct: number;
    realizedUtilizationPct: number;
    overallNoShowRatePct: number;
    unremindedNoShowRatePct: number;
    remindedNoShowRatePct: number;
    doubleBookedSlots: number;
  };
  byClinic: Array<{
    clinicId: string;
    code: string;
    name: string;
    doctorCount: number;
    capacitySlots: number;
    bookedOrCompleted: number;
    completedCount: number;
    noShowCount: number;
    cancelledCount: number;
    utilizationPct: number;
    noShowRatePct: number;
  }>;
  byDoctor: Array<{
    doctorId: string;
    name: string;
    specialty: string;
    clinicName: string;
    capacitySlots: number;
    totalAppointments: number;
    completedCount: number;
    noShowCount: number;
    cancelledCount: number;
    utilizationPct: number;
    noShowRatePct: number;
  }>;
  heatmap: Array<{
    dayOfWeek: number;
    dayLabel: string;
    hours: Array<{
      hour: number;
      hourLabel: string;
      count: number;
      noShows: number;
    }>;
  }>;
  reasonsBreakdown: Array<{
    reason: string;
    count: number;
    sharePct: number;
  }>;
  bySource: Array<{
    source: string;
    total: number;
    noShows: number;
    noShowRatePct: number;
  }>;
  recentBookings: Array<{
    id: string;
    bookingCode: string;
    appointmentDate: string;
    startTime: string;
    endTime: string;
    status: string;
    source: string;
    reminderStatus: string;
    reason: string;
    createdAt: string;
    clinicName: string;
    clinicCode: string;
    doctorName: string;
    specialty: string;
    patientName: string;
    patientPhone: string;
  }>;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function resolveDateBounds(range: AnalyticsRange): {
  startDate: string;
  endDate: string;
} {
  const today = new Date();
  if (range === "7d") {
    return {
      startDate: formatLocalDate(addDays(today, -7)),
      endDate: formatLocalDate(addDays(today, -1)),
    };
  }
  if (range === "30d") {
    return {
      startDate: formatLocalDate(addDays(today, -30)),
      endDate: formatLocalDate(addDays(today, -1)),
    };
  }
  if (range === "60d") {
    return {
      startDate: formatLocalDate(addDays(today, -60)),
      endDate: formatLocalDate(addDays(today, -1)),
    };
  }
  if (range === "upcoming") {
    return {
      startDate: formatLocalDate(today),
      endDate: formatLocalDate(addDays(today, 14)),
    };
  }
  return {
    startDate: formatLocalDate(addDays(today, -60)),
    endDate: formatLocalDate(addDays(today, 14)),
  };
}

export async function computeAdminAnalytics(
  range: AnalyticsRange = "60d"
): Promise<AnalyticsSummary> {
  let { startDate, endDate } = resolveDateBounds(range);
  if (range === "all") {
    const bounds = await prisma.appointment.aggregate({
      where: {
        status: { not: "RESCHEDULED" },
        clinic: { isActive: true },
        doctor: { isActive: true },
      },
      _min: { appointmentDate: true },
      _max: { appointmentDate: true },
    });
    if (bounds._min.appointmentDate && bounds._max.appointmentDate) {
      startDate = bounds._min.appointmentDate;
      endDate = bounds._max.appointmentDate;
    }
  }

  const [clinics, doctors, schedules, appointments, duplicateGroups, recentRows] =
    await Promise.all([
      prisma.clinic.findMany({
        where: { isActive: true },
        orderBy: { code: "asc" },
      }),
      prisma.doctor.findMany({
        where: { isActive: true },
        include: { clinic: { select: { name: true } } },
        orderBy: { name: "asc" },
      }),
      prisma.doctorSchedule.findMany({
        where: {
          isActive: true,
          clinic: { isActive: true },
          doctor: { isActive: true },
        },
      }),
      prisma.appointment.findMany({
        where: {
          appointmentDate: { gte: startDate, lte: endDate },
          status: { not: "RESCHEDULED" },
          clinic: { isActive: true },
          doctor: { isActive: true },
        },
        select: {
          clinicId: true,
          doctorId: true,
          appointmentDate: true,
          startTime: true,
          status: true,
          source: true,
          reminderStatus: true,
          cancellationReason: true,
        },
      }),
      prisma.$queryRaw<Array<{ cnt: bigint }>>`
        SELECT COUNT(*) as cnt
        FROM (
          SELECT "doctorId", "appointmentDate", "startTime"
          FROM "Appointment"
          WHERE "status" NOT IN ('CANCELLED', 'RESCHEDULED')
          GROUP BY "doctorId", "appointmentDate", "startTime"
          HAVING COUNT(*) > 1
        ) AS dup
      `,
      prisma.appointment.findMany({
        where: {
          status: { not: "RESCHEDULED" },
          clinic: { isActive: true },
          doctor: { isActive: true },
        },
        include: {
          clinic: { select: { name: true, code: true } },
          doctor: { select: { name: true, specialty: true } },
          patient: { select: { fullName: true, phone: true } },
        },
        orderBy: [{ createdAt: "desc" }],
        take: 15,
      }),
    ]);

  const doubleBookedSlots = Number(duplicateGroups[0]?.cnt ?? 0);

  // Build capacity map by clinic and doctor over [startDate, endDate]
  const doctorMap = new Map(doctors.map((d) => [d.id, d]));
  const scheduleSlotsByDoctorDow = new Map<string, number>();
  for (const s of schedules) {
    const doc = doctorMap.get(s.doctorId);
    if (!doc) continue;
    const slotCount = generateTimeSlots(
      s.startTime,
      s.endTime,
      doc.slotDurationMin
    ).length;
    const key = `${s.doctorId}|${s.clinicId}|${s.dayOfWeek}`;
    scheduleSlotsByDoctorDow.set(
      key,
      (scheduleSlotsByDoctorDow.get(key) ?? 0) + slotCount
    );
  }

  const clinicCapacity = new Map<string, number>();
  const doctorCapacity = new Map<string, number>();

  const cursorStart = parseLocalDate(startDate);
  const cursorEnd = parseLocalDate(endDate);
  for (
    let d = new Date(cursorStart);
    d <= cursorEnd;
    d = addDays(d, 1)
  ) {
    const dow = d.getDay();
    for (const s of schedules) {
      if (s.dayOfWeek !== dow) continue;
      const cap =
        scheduleSlotsByDoctorDow.get(`${s.doctorId}|${s.clinicId}|${dow}`) ?? 0;
      clinicCapacity.set(s.clinicId, (clinicCapacity.get(s.clinicId) ?? 0) + cap);
      doctorCapacity.set(s.doctorId, (doctorCapacity.get(s.doctorId) ?? 0) + cap);
    }
  }

  // Aggregate appointments
  let totalAppointments = 0;
  let completedCount = 0;
  let noShowCount = 0;
  let cancelledCount = 0;
  let occupiedCount = 0; // non-cancelled, non-no-show
  let unremindedTotal = 0;
  let unremindedNoShows = 0;
  let remindedTotal = 0;
  let remindedNoShows = 0;

  const clinicStats = new Map<
    string,
    { bookedOrCompleted: number; completed: number; noShows: number; cancelled: number }
  >();
  const doctorStats = new Map<
    string,
    { total: number; completed: number; noShows: number; cancelled: number; occupied: number }
  >();
  const sourceStats = new Map<string, { total: number; noShows: number }>();
  const reasonStats = new Map<string, number>();

  // Determine dynamic hour bounds (at least 08..17, expanding if visits exist earlier/later)
  let minHour = 8;
  let maxHour = 17;
  for (const appt of appointments) {
    if (appt.status === "CANCELLED") continue;
    const h = Number(appt.startTime.slice(0, 2));
    if (Number.isInteger(h) && h >= 0 && h <= 23) {
      if (h < minHour) minHour = h;
      if (h > maxHour) maxHour = h;
    }
  }
  const hourSpan = maxHour - minHour + 1;

  // Day-of-week x Hour
  const heatmapGrid = Array.from({ length: 7 }, (_, dow) => ({
    dayOfWeek: dow,
    dayLabel: DAY_LABELS[dow],
    hours: Array.from({ length: hourSpan }, (_, idx) => {
      const hour = minHour + idx;
      return {
        hour,
        hourLabel: `${String(hour).padStart(2, "0")}:00`,
        count: 0,
        noShows: 0,
      };
    }),
  }));

  for (const appt of appointments) {
    totalAppointments++;
    if (appt.status === "COMPLETED") completedCount++;
    if (appt.status === "NO_SHOW") noShowCount++;
    if (appt.status === "CANCELLED") cancelledCount++;
    if (
      ["BOOKED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"].includes(appt.status)
    ) {
      occupiedCount++;
    }

    if (appt.status !== "CANCELLED") {
      if (appt.reminderStatus === "NONE") {
        unremindedTotal++;
        if (appt.status === "NO_SHOW") unremindedNoShows++;
      } else {
        remindedTotal++;
        if (appt.status === "NO_SHOW") remindedNoShows++;
      }
    }

    const cStat = clinicStats.get(appt.clinicId) ?? {
      bookedOrCompleted: 0,
      completed: 0,
      noShows: 0,
      cancelled: 0,
    };
    if (appt.status !== "CANCELLED") cStat.bookedOrCompleted++;
    if (appt.status === "COMPLETED") cStat.completed++;
    if (appt.status === "NO_SHOW") cStat.noShows++;
    if (appt.status === "CANCELLED") cStat.cancelled++;
    clinicStats.set(appt.clinicId, cStat);

    const dStat = doctorStats.get(appt.doctorId) ?? {
      total: 0,
      completed: 0,
      noShows: 0,
      cancelled: 0,
      occupied: 0,
    };
    if (appt.status !== "CANCELLED") dStat.total++;
    if (appt.status === "COMPLETED") dStat.completed++;
    if (appt.status === "NO_SHOW") dStat.noShows++;
    if (appt.status === "CANCELLED") dStat.cancelled++;
    if (
      ["BOOKED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"].includes(appt.status)
    ) {
      dStat.occupied++;
    }
    doctorStats.set(appt.doctorId, dStat);

    const sStat = sourceStats.get(appt.source) ?? { total: 0, noShows: 0 };
    if (appt.status !== "CANCELLED") sStat.total++;
    if (appt.status === "NO_SHOW") sStat.noShows++;
    sourceStats.set(appt.source, sStat);

    if (appt.status === "NO_SHOW" || appt.status === "CANCELLED") {
      const reason =
        appt.cancellationReason?.trim() ||
        (appt.status === "NO_SHOW" ? "No reason recorded" : "Cancelled without note");
      reasonStats.set(reason, (reasonStats.get(reason) ?? 0) + 1);
    }

    if (appt.status !== "CANCELLED") {
      const dow = getDayOfWeek(appt.appointmentDate);
      const hour = Number(appt.startTime.slice(0, 2));
      const hourSlot = heatmapGrid[dow]?.hours.find((h) => h.hour === hour);
      if (hourSlot) {
        hourSlot.count++;
        if (appt.status === "NO_SHOW") hourSlot.noShows++;
      }
    }
  }

  const totalCapacity = Array.from(clinicCapacity.values()).reduce(
    (sum, n) => sum + n,
    0
  );
  const nonCancelledTotal = totalAppointments - cancelledCount;

  const byClinic = clinics.map((c) => {
    const cap = clinicCapacity.get(c.id) ?? 0;
    const st = clinicStats.get(c.id) ?? {
      bookedOrCompleted: 0,
      completed: 0,
      noShows: 0,
      cancelled: 0,
    };
    const docCount = doctors.filter((d) => d.clinicId === c.id).length;
    return {
      clinicId: c.id,
      code: c.code,
      name: c.name,
      doctorCount: docCount,
      capacitySlots: cap,
      bookedOrCompleted: st.bookedOrCompleted,
      completedCount: st.completed,
      noShowCount: st.noShows,
      cancelledCount: st.cancelled,
      utilizationPct:
        cap > 0
          ? Number((((st.bookedOrCompleted - st.noShows) / cap) * 100).toFixed(1))
          : 0,
      noShowRatePct:
        st.bookedOrCompleted > 0
          ? Number(((st.noShows / st.bookedOrCompleted) * 100).toFixed(1))
          : 0,
    };
  });

  const byDoctor = doctors
    .map((d) => {
      const cap = doctorCapacity.get(d.id) ?? 0;
      const st = doctorStats.get(d.id) ?? {
        total: 0,
        completed: 0,
        noShows: 0,
        cancelled: 0,
        occupied: 0,
      };
      return {
        doctorId: d.id,
        name: d.name,
        specialty: d.specialty,
        clinicName: d.clinic.name,
        capacitySlots: cap,
        totalAppointments: st.total,
        completedCount: st.completed,
        noShowCount: st.noShows,
        cancelledCount: st.cancelled,
        utilizationPct:
          cap > 0 ? Number(((st.occupied / cap) * 100).toFixed(1)) : 0,
        noShowRatePct:
          st.total > 0 ? Number(((st.noShows / st.total) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => b.utilizationPct - a.utilizationPct);

  const totalMissed = noShowCount + cancelledCount;
  const reasonsBreakdown = Array.from(reasonStats.entries())
    .map(([reason, count]) => ({
      reason,
      count,
      sharePct:
        totalMissed > 0 ? Number(((count / totalMissed) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const bySource = Array.from(sourceStats.entries())
    .map(([source, st]) => ({
      source,
      total: st.total,
      noShows: st.noShows,
      noShowRatePct:
        st.total > 0 ? Number(((st.noShows / st.total) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.total - a.total);

  return {
    range,
    startDate,
    endDate,
    kpis: {
      totalAppointments,
      completedCount,
      noShowCount,
      cancelledCount,
      scheduledLoadPct:
        totalCapacity > 0
          ? Number(((nonCancelledTotal / totalCapacity) * 100).toFixed(1))
          : 0,
      realizedUtilizationPct:
        totalCapacity > 0
          ? Number(((occupiedCount / totalCapacity) * 100).toFixed(1))
          : 0,
      overallNoShowRatePct:
        nonCancelledTotal > 0
          ? Number(((noShowCount / nonCancelledTotal) * 100).toFixed(1))
          : 0,
      unremindedNoShowRatePct:
        unremindedTotal > 0
          ? Number(((unremindedNoShows / unremindedTotal) * 100).toFixed(1))
          : 0,
      remindedNoShowRatePct:
        remindedTotal > 0
          ? Number(((remindedNoShows / remindedTotal) * 100).toFixed(1))
          : 0,
      doubleBookedSlots,
    },
    byClinic,
    byDoctor,
    heatmap: heatmapGrid,
    reasonsBreakdown,
    bySource,
    recentBookings: recentRows.map((row) => ({
      id: row.id,
      bookingCode: row.bookingCode,
      appointmentDate: row.appointmentDate,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.status,
      source: row.source,
      reminderStatus: row.reminderStatus,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      clinicName: row.clinic.name,
      clinicCode: row.clinic.code,
      doctorName: row.doctor.name,
      specialty: row.doctor.specialty,
      patientName: row.patient.fullName,
      patientPhone: row.patient.phone,
    })),
  };
}
