import { prisma } from "./db";
import { getDayOfWeek } from "@shared/date-utils";

export async function getDoctorDayData(doctorId: string, date: string) {
  const dow = getDayOfWeek(date);

  const [doctor, schedules, appointments] = await Promise.all([
    prisma.doctor.findUnique({
      where: { id: doctorId },
      include: {
        clinic: { select: { id: true, name: true, code: true, address: true } },
      },
    }),
    prisma.doctorSchedule.findMany({
      where: {
        doctorId,
        dayOfWeek: dow,
        isActive: true,
        clinic: { isActive: true },
      },
      include: {
        clinic: { select: { id: true, name: true } },
      },
      orderBy: { startTime: "asc" },
    }),
    prisma.appointment.findMany({
      where: {
        doctorId,
        appointmentDate: date,
        status: { not: "RESCHEDULED" },
      },
      include: {
        clinic: { select: { id: true, name: true } },
        patient: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            dateOfBirth: true,
          },
        },
      },
      orderBy: [{ startTime: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  if (!doctor) {
    return null;
  }

  const patientIds = Array.from(new Set(appointments.map((a) => a.patientId)));
  const historyAgg =
    patientIds.length > 0
      ? await prisma.appointment.groupBy({
          by: ["patientId", "status"],
          where: {
            patientId: { in: patientIds },
            status: { in: ["COMPLETED", "NO_SHOW"] },
          },
          _count: { _all: true },
        })
      : [];

  const statsMap = new Map<string, { completedCount: number; noShowCount: number }>();
  for (const row of historyAgg) {
    const entry = statsMap.get(row.patientId) ?? {
      completedCount: 0,
      noShowCount: 0,
    };
    if (row.status === "COMPLETED") entry.completedCount += row._count._all;
    if (row.status === "NO_SHOW") entry.noShowCount += row._count._all;
    statsMap.set(row.patientId, entry);
  }

  const enrichedAppointments = appointments.map((a) => ({
    ...a,
    patientStats: statsMap.get(a.patientId) ?? {
      completedCount: 0,
      noShowCount: 0,
    },
  }));

  const summary = {
    total: enrichedAppointments.filter((a) => a.status !== "CANCELLED").length,
    waitingNow: enrichedAppointments.filter((a) => a.status === "CHECKED_IN").length,
    inProgress: enrichedAppointments.filter((a) => a.status === "IN_PROGRESS").length,
    remaining: enrichedAppointments.filter((a) => a.status === "BOOKED").length,
    completed: enrichedAppointments.filter((a) => a.status === "COMPLETED").length,
    noShow: enrichedAppointments.filter((a) => a.status === "NO_SHOW").length,
  };

  return {
    date,
    doctor,
    schedule: schedules[0] ?? null,
    schedules,
    summary,
    appointments: enrichedAppointments,
    syncedAt: new Date().toISOString(),
  };
}
