import { prisma } from "./db";
import { getAvailableSlots } from "./slots";
import { ROLES, type SessionPayload } from "@shared/types";

export class DeskAccessError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 403) {
    super(message);
    this.name = "DeskAccessError";
    this.statusCode = statusCode;
  }
}

export async function getDeskQueueData(params: {
  user: SessionPayload;
  date: string;
  requestedClinicId?: string | null;
}) {
  const { user, date, requestedClinicId } = params;
  const isFrontDesk = user.role === ROLES.FRONT_DESK;

  if (isFrontDesk) {
    if (!user.clinicId) {
      throw new DeskAccessError(
        "Front Desk account is not assigned to a clinic branch.",
        403
      );
    }
    if (requestedClinicId && requestedClinicId !== user.clinicId) {
      throw new DeskAccessError(
        "Front Desk users can only view their assigned clinic branch.",
        403
      );
    }
  }

  const clinics = await prisma.clinic.findMany({
    where: {
      isActive: true,
      ...(isFrontDesk ? { id: user.clinicId! } : {}),
    },
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      address: true,
      phone: true,
      openTime: true,
      closeTime: true,
    },
  });

  const activeClinic = isFrontDesk
    ? clinics[0]
    : clinics.find((c) => c.id === requestedClinicId) ??
      clinics.find((c) => c.id === user.clinicId) ??
      clinics[0];

  if (!activeClinic) {
    throw new DeskAccessError("No active clinic found for this account.", 404);
  }

  const [appointments, allClinicSlots] = await Promise.all([
    prisma.appointment.findMany({
      where: {
        clinicId: activeClinic.id,
        appointmentDate: date,
      },
      include: {
        doctor: {
          select: { id: true, name: true, specialty: true, slotDurationMin: true },
        },
        patient: {
          select: { id: true, fullName: true, phone: true, email: true },
        },
      },
      orderBy: [{ startTime: "asc" }, { createdAt: "asc" }],
    }),
    getAvailableSlots({
      date,
      ...(isFrontDesk ? { clinicId: activeClinic.id } : {}),
      includePastToday: true,
    }),
  ]);

  const counts = {
    total: appointments.filter((a) => a.status !== "RESCHEDULED").length,
    booked: appointments.filter((a) => a.status === "BOOKED").length,
    checkedIn: appointments.filter((a) => a.status === "CHECKED_IN").length,
    inProgress: appointments.filter((a) => a.status === "IN_PROGRESS").length,
    completed: appointments.filter((a) => a.status === "COMPLETED").length,
    noShow: appointments.filter((a) => a.status === "NO_SHOW").length,
    cancelled: appointments.filter((a) => a.status === "CANCELLED").length,
  };

  return {
    date,
    clinic: activeClinic,
    homeClinicId: user.clinicId,
    allClinics: clinics,
    counts,
    appointments,
    currentClinicSlots: allClinicSlots.filter(
      (d) => d.clinicId === activeClinic.id
    ),
    otherClinicsSlots: isFrontDesk
      ? []
      : allClinicSlots.filter(
          (d) => d.clinicId !== activeClinic.id && d.availableSlots.length > 0
        ),
    syncedAt: new Date().toISOString(),
  };
}
