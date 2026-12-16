import crypto from "node:crypto";
import { prisma } from "./db";
import {
  formatLocalDate,
  generateTimeSlots,
  getCurrentHHMM,
  getDayOfWeek,
  intervalsOverlap,
} from "@shared/date-utils";
import { findCrossClinicAlternatives, type DoctorAvailability } from "./slots";
import {
  MAX_RESCHEDULES_PER_APPOINTMENT,
  type AppointmentSource,
  type SessionPayload,
} from "@shared/types";

export class SlotConflictError extends Error {
  statusCode = 409;
  alternatives: DoctorAvailability[];

  constructor(message: string, alternatives: DoctorAvailability[] = []) {
    super(message);
    this.name = "SlotConflictError";
    this.alternatives = alternatives;
  }
}

export class BookingRuleError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "BookingRuleError";
    this.statusCode = statusCode;
  }
}

function generateBookingCode(): string {
  return `BK-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function isBookingCodeUniqueError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; meta?: { target?: unknown } };
  const target = Array.isArray(e.meta?.target)
    ? e.meta.target.join(",")
    : typeof e.meta?.target === "string"
    ? e.meta.target
    : "";
  if (target.includes("bookingCode") || target.includes("Appointment_bookingCode_key")) {
    return true;
  }
  if (typeof e.message === "string") {
    return (
      e.message.includes("Appointment_bookingCode_key") ||
      e.message.includes("Appointment.bookingCode")
    );
  }
  return false;
}

export function isRescheduledFromUniqueError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string; meta?: { target?: unknown } };
  const target = Array.isArray(e.meta?.target)
    ? e.meta.target.join(",")
    : typeof e.meta?.target === "string"
    ? e.meta.target
    : "";
  if (
    target.includes("rescheduledFromId") ||
    target.includes("Appointment_rescheduledFromId_key")
  ) {
    return true;
  }
  if (typeof e.message === "string") {
    return (
      e.message.includes("Appointment_rescheduledFromId_key") ||
      e.message.includes("Appointment.rescheduledFromId")
    );
  }
  return false;
}

export function isUniqueConstraintError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: string; message?: string };
  if (e.code === "P2002") return true;
  if (typeof e.message === "string") {
    return (
      e.message.includes("UNIQUE constraint failed") ||
      e.message.includes("idx_active_doctor_slot")
    );
  }
  return false;
}

type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

async function assertNoSlotOverlap(
  tx: PrismaTx,
  params: {
    doctorId: string;
    appointmentDate: string;
    startTime: string;
    endTime: string;
    conflictMessage: string;
  }
): Promise<void> {
  const existingActive = await tx.appointment.findMany({
    where: {
      doctorId: params.doctorId,
      appointmentDate: params.appointmentDate,
      status: { notIn: ["CANCELLED", "RESCHEDULED"] },
    },
    select: { id: true, startTime: true, endTime: true },
  });

  if (
    existingActive.some((appt) =>
      intervalsOverlap(params.startTime, params.endTime, appt.startTime, appt.endTime)
    )
  ) {
    throw new SlotConflictError(params.conflictMessage);
  }
}

async function runBookingTransaction<T>(
  fn: () => Promise<T>,
  altParams: {
    date: string;
    specialty: string;
    excludeClinicId: string;
    excludeDoctorId: string;
    conflictMessage: string;
  }
): Promise<T> {
  const MAX_CODE_ATTEMPTS = 3;
  for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (isBookingCodeUniqueError(err) && attempt < MAX_CODE_ATTEMPTS) {
        continue;
      }
      if (isRescheduledFromUniqueError(err)) {
        throw new BookingRuleError(
          "This appointment has already been rescheduled once. Only one reschedule is allowed per appointment.",
          400
        );
      }
      if (err instanceof SlotConflictError || isUniqueConstraintError(err)) {
        const alternatives = await findCrossClinicAlternatives({
          date: altParams.date,
          specialty: altParams.specialty,
          excludeClinicId: altParams.excludeClinicId,
          excludeDoctorId: altParams.excludeDoctorId,
        });
        throw new SlotConflictError(altParams.conflictMessage, alternatives);
      }
      throw err;
    }
  }
  throw new Error("Exhausted booking code generation retries.");
}

export function matchesBookingVerification(
  appointment: {
    bookingCode: string;
    patient: { email: string; phone: string };
  },
  verification?: { bookingCode?: string; contact?: string }
): boolean {
  if (!verification?.bookingCode || !verification?.contact) {
    return false;
  }
  const codeMatch =
    appointment.bookingCode.toUpperCase() ===
    verification.bookingCode.trim().toUpperCase();
  if (!codeMatch) return false;

  const contactRaw = verification.contact.trim();
  const emailMatch =
    appointment.patient.email.toLowerCase() === contactRaw.toLowerCase();
  const phoneDigits = normalizePhone(contactRaw);
  const phoneMatch =
    phoneDigits.length >= 7 &&
    normalizePhone(appointment.patient.phone) === phoneDigits;

  return emailMatch || phoneMatch;
}

export interface CreateAppointmentInput {
  clinicId: string;
  doctorId: string;
  appointmentDate: string;
  startTime: string;
  reason?: string;
  source?: AppointmentSource;
  patientId?: string;
  patient?: {
    fullName: string;
    phone: string;
    email: string;
    dateOfBirth?: string;
  };
  allowPastToday?: boolean;
}

export async function createAppointmentAtomic(input: CreateAppointmentInput) {
  const todayStr = formatLocalDate(new Date());
  if (input.appointmentDate < todayStr) {
    throw new BookingRuleError("Cannot book an appointment on a past date.", 400);
  }
  if (
    input.appointmentDate === todayStr &&
    !input.allowPastToday &&
    input.startTime < getCurrentHHMM()
  ) {
    throw new BookingRuleError("This time slot has already passed today.", 400);
  }

  const dow = getDayOfWeek(input.appointmentDate);
  const schedule = await prisma.doctorSchedule.findFirst({
    where: {
      doctorId: input.doctorId,
      clinicId: input.clinicId,
      dayOfWeek: dow,
      isActive: true,
      clinic: { isActive: true },
      doctor: { isActive: true },
    },
    include: {
      doctor: true,
      clinic: true,
    },
  });

  if (!schedule) {
    throw new BookingRuleError(
      "The selected doctor does not have an active shift at this clinic on the chosen date.",
      400
    );
  }

  const validSlots = generateTimeSlots(
    schedule.startTime,
    schedule.endTime,
    schedule.doctor.slotDurationMin
  );
  const matchedSlot = validSlots.find((s) => s.startTime === input.startTime);
  if (!matchedSlot) {
    throw new BookingRuleError(
      `Invalid appointment start time (${input.startTime}) for this physician's schedule.`,
      400
    );
  }

  // Resolve Patient record
  let resolvedPatientId = input.patientId;
  if (!resolvedPatientId) {
    if (!input.patient) {
      throw new BookingRuleError("Patient details are required to complete booking.", 400);
    }
    const cleanEmail = input.patient.email.trim().toLowerCase();
    const existingPatient = await prisma.patient.findUnique({
      where: { email: cleanEmail },
    });
    if (existingPatient) {
      // Never overwrite an existing patient's name or phone as a side effect of booking
      resolvedPatientId = existingPatient.id;
    } else {
      const created = await prisma.patient.create({
        data: {
          fullName: input.patient.fullName.trim(),
          phone: input.patient.phone.trim(),
          email: cleanEmail,
          dateOfBirth: input.patient.dateOfBirth || null,
          source: input.source === "WALK_IN" ? "WALK_IN" : "ONLINE",
        },
      });
      resolvedPatientId = created.id;
    }
  }

  return runBookingTransaction(
    () =>
      prisma.$transaction(
        async (tx) => {
          await assertNoSlotOverlap(tx, {
            doctorId: input.doctorId,
            appointmentDate: input.appointmentDate,
            startTime: matchedSlot.startTime,
            endTime: matchedSlot.endTime,
            conflictMessage:
              "This time slot was just booked by another patient or front desk.",
          });

          const appointment = await tx.appointment.create({
            data: {
              bookingCode: generateBookingCode(),
              clinicId: input.clinicId,
              doctorId: input.doctorId,
              patientId: resolvedPatientId!,
              appointmentDate: input.appointmentDate,
              startTime: matchedSlot.startTime,
              endTime: matchedSlot.endTime,
              status: "BOOKED",
              source: input.source ?? "ONLINE",
              reason: (input.reason ?? "").trim() || "General consultation",
              reminderStatus: input.source === "WALK_IN" ? "NONE" : "SCHEDULED",
            },
            include: {
              clinic: true,
              doctor: true,
              patient: true,
              reminderLogs: {
                orderBy: { createdAt: "desc" },
                take: 2,
              },
            },
          });

          if (input.source !== "WALK_IN") {
            const log = await tx.reminderLog.create({
              data: {
                appointmentId: appointment.id,
                channel: "SMS",
                windowType: "24H",
                status: "SCHEDULED",
                messagePreview: `Reminder scheduled for ${appointment.patient.fullName}: ${appointment.doctor.name} at ${appointment.clinic.name} on ${appointment.appointmentDate} at ${appointment.startTime}.`,
              },
            });
            appointment.reminderLogs.unshift(log);
          }

          return appointment;
        },
        { isolationLevel: "Serializable" }
      ),
    {
      date: input.appointmentDate,
      specialty: schedule.doctor.specialty,
      excludeClinicId: input.clinicId,
      excludeDoctorId: input.doctorId,
      conflictMessage:
        "This slot is no longer available. Select another time or try a nearby clinic.",
    }
  );
}

export async function verifyAppointmentAccess(params: {
  appointmentId: string;
  sessionUser: SessionPayload | null;
  verification?: { bookingCode?: string; contact?: string };
}) {
  const appointment = await prisma.appointment.findUnique({
    where: { id: params.appointmentId },
    include: {
      clinic: true,
      doctor: true,
      patient: true,
    },
  });

  if (!appointment) {
    throw new BookingRuleError("Appointment not found.", 404);
  }

  const user = params.sessionUser;
  if (user) {
    if (user.role === "ADMIN") {
      return appointment;
    }
    if (user.role === "FRONT_DESK" && user.clinicId && appointment.clinicId === user.clinicId) {
      return appointment;
    }
    if (user.role === "DOCTOR" && appointment.doctorId === user.doctorId) {
      return appointment;
    }
    if (user.role === "PATIENT" && appointment.patientId === user.patientId) {
      return appointment;
    }
  }

  // Allow self-service booking-code + phone/email match for non-logged-in patients
  if (matchesBookingVerification(appointment, params.verification)) {
    return appointment;
  }

  throw new BookingRuleError(
    user ? "You do not have permission to modify this appointment." : "Authentication or matching booking code & contact required.",
    user ? 403 : 401
  );
}

export async function rescheduleAppointmentAtomic(params: {
  appointmentId: string;
  sessionUser: SessionPayload | null;
  verification?: { bookingCode?: string; contact?: string };
  newClinicId: string;
  newDoctorId: string;
  newAppointmentDate: string;
  newStartTime: string;
}) {
  const existing = await verifyAppointmentAccess({
    appointmentId: params.appointmentId,
    sessionUser: params.sessionUser,
    verification: params.verification,
  });

  if (
    params.sessionUser?.role === "FRONT_DESK" &&
    params.newClinicId !== params.sessionUser.clinicId
  ) {
    throw new BookingRuleError(
      "Front Desk can only reschedule appointments within their assigned clinic branch.",
      403
    );
  }

  if (!["BOOKED", "CHECKED_IN"].includes(existing.status)) {
    throw new BookingRuleError(
      `Cannot reschedule an appointment with status ${existing.status}.`,
      400
    );
  }

  if (
    existing.rescheduleCount >= MAX_RESCHEDULES_PER_APPOINTMENT ||
    Boolean(existing.rescheduledFromId)
  ) {
    throw new BookingRuleError(
      "This appointment has already been rescheduled once. Only one reschedule is allowed per appointment.",
      400
    );
  }

  if (
    existing.doctorId === params.newDoctorId &&
    existing.appointmentDate === params.newAppointmentDate &&
    existing.startTime === params.newStartTime
  ) {
    throw new BookingRuleError("Select a different slot to reschedule.", 400);
  }

  const todayStr = formatLocalDate(new Date());
  if (params.newAppointmentDate < todayStr) {
    throw new BookingRuleError("Cannot reschedule to a past date.", 400);
  }
  if (
    params.newAppointmentDate === todayStr &&
    params.newStartTime < getCurrentHHMM()
  ) {
    throw new BookingRuleError(
      "Cannot reschedule to a time slot that has already passed today.",
      400
    );
  }

  const dow = getDayOfWeek(params.newAppointmentDate);
  const schedule = await prisma.doctorSchedule.findFirst({
    where: {
      doctorId: params.newDoctorId,
      clinicId: params.newClinicId,
      dayOfWeek: dow,
      isActive: true,
      clinic: { isActive: true },
      doctor: { isActive: true },
    },
    include: { doctor: true, clinic: true },
  });

  if (!schedule) {
    throw new BookingRuleError(
      "Target doctor is not scheduled at that clinic on the selected date.",
      400
    );
  }

  const validSlots = generateTimeSlots(
    schedule.startTime,
    schedule.endTime,
    schedule.doctor.slotDurationMin
  );
  const matchedSlot = validSlots.find((s) => s.startTime === params.newStartTime);
  if (!matchedSlot) {
    throw new BookingRuleError("Selected time slot is invalid for this physician.", 400);
  }

  return runBookingTransaction(
    () =>
      prisma.$transaction(
        async (tx) => {
          const newBookingCode = generateBookingCode();
          const claimed = await tx.appointment.updateMany({
            where: {
              id: existing.id,
              status: { in: ["BOOKED", "CHECKED_IN"] },
              rescheduleCount: { lt: MAX_RESCHEDULES_PER_APPOINTMENT },
              rescheduledFromId: null,
            },
            data: {
              status: "RESCHEDULED",
              cancellationReason: `Rescheduled to ${newBookingCode}`,
            },
          });

          if (claimed.count !== 1) {
            throw new BookingRuleError(
              "This appointment has already been modified or closed.",
              409
            );
          }

          await assertNoSlotOverlap(tx, {
            doctorId: params.newDoctorId,
            appointmentDate: params.newAppointmentDate,
            startTime: matchedSlot.startTime,
            endTime: matchedSlot.endTime,
            conflictMessage: "Target time slot is already booked.",
          });

          const created = await tx.appointment.create({
            data: {
              bookingCode: newBookingCode,
              clinicId: params.newClinicId,
              doctorId: params.newDoctorId,
              patientId: existing.patientId,
              appointmentDate: params.newAppointmentDate,
              startTime: matchedSlot.startTime,
              endTime: matchedSlot.endTime,
              status: "BOOKED",
              source: existing.source,
              reason: existing.reason,
              rescheduleCount: existing.rescheduleCount + 1,
              rescheduledFromId: existing.id,
              reminderStatus: "SCHEDULED",
            },
            include: {
              clinic: true,
              doctor: true,
              patient: true,
              reminderLogs: {
                orderBy: { createdAt: "desc" },
                take: 2,
              },
            },
          });

          const log = await tx.reminderLog.create({
            data: {
              appointmentId: created.id,
              channel: "SMS",
              windowType: "24H",
              status: "SCHEDULED",
              messagePreview: `Rescheduled visit reminder: ${created.doctor.name} at ${created.clinic.name} on ${created.appointmentDate} at ${created.startTime}.`,
            },
          });
          created.reminderLogs.unshift(log);

          return created;
        },
        { isolationLevel: "Serializable" }
      ),
    {
      date: params.newAppointmentDate,
      specialty: schedule.doctor.specialty,
      excludeClinicId: params.newClinicId,
      excludeDoctorId: params.newDoctorId,
      conflictMessage:
        "The selected reschedule slot was taken. Please pick another open time.",
    }
  );
}

export async function cancelAppointmentAtomic(params: {
  appointmentId: string;
  sessionUser: SessionPayload | null;
  verification?: { bookingCode?: string; contact?: string };
  reason?: string;
}) {
  const existing = await verifyAppointmentAccess({
    appointmentId: params.appointmentId,
    sessionUser: params.sessionUser,
    verification: params.verification,
  });

  if (!["BOOKED", "CHECKED_IN"].includes(existing.status)) {
    throw new BookingRuleError(
      `Appointment is already ${existing.status.toLowerCase()}.`,
      400
    );
  }

  return prisma.$transaction(
    async (tx) => {
      const claimed = await tx.appointment.updateMany({
        where: {
          id: existing.id,
          status: { in: ["BOOKED", "CHECKED_IN"] },
        },
        data: {
          status: "CANCELLED",
          cancellationReason:
            (params.reason ?? "").trim() || "Cancelled online by patient",
        },
      });

      if (claimed.count !== 1) {
        throw new BookingRuleError(
          "This appointment has already been modified or closed.",
          409
        );
      }

      return tx.appointment.findUniqueOrThrow({
        where: { id: existing.id },
        include: {
          clinic: true,
          doctor: true,
          patient: true,
          reminderLogs: {
            orderBy: { createdAt: "desc" },
            take: 2,
          },
        },
      });
    },
    { isolationLevel: "Serializable" }
  );
}

export async function confirmAppointmentAttendanceAtomic(params: {
  appointmentId: string;
  sessionUser: SessionPayload | null;
  verification?: { bookingCode?: string; contact?: string };
}) {
  const existing = await verifyAppointmentAccess({
    appointmentId: params.appointmentId,
    sessionUser: params.sessionUser,
    verification: params.verification,
  });

  if (!["BOOKED", "CHECKED_IN"].includes(existing.status)) {
    throw new BookingRuleError(
      `Cannot confirm attendance for an appointment with status ${existing.status.toLowerCase()}.`,
      400
    );
  }

  return prisma.$transaction(
    async (tx) => {
      if (existing.reminderStatus !== "CONFIRMED") {
        const claimed = await tx.appointment.updateMany({
          where: {
            id: existing.id,
            status: { in: ["BOOKED", "CHECKED_IN"] },
          },
          data: { reminderStatus: "CONFIRMED" },
        });
        if (claimed.count !== 1) {
          throw new BookingRuleError(
            "This appointment has already been modified or closed.",
            409
          );
        }

        await tx.reminderLog.create({
          data: {
            appointmentId: existing.id,
            channel: "PORTAL",
            windowType: "24H",
            status: "CONFIRMED",
            messagePreview: `Patient ${existing.patient.fullName} confirmed attendance for ${existing.bookingCode} (${existing.appointmentDate} ${existing.startTime}).`,
            sentAt: new Date(),
          },
        });
      }

      return tx.appointment.findUniqueOrThrow({
        where: { id: existing.id },
        include: {
          clinic: true,
          doctor: true,
          patient: true,
          reminderLogs: {
            orderBy: { createdAt: "desc" },
            take: 2,
          },
        },
      });
    },
    { isolationLevel: "Serializable" }
  );
}
