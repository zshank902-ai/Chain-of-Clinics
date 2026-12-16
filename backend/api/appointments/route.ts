import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  BookingRuleError,
  createAppointmentAtomic,
  SlotConflictError,
} from "@backend/services/appointments";
import { blockRoles, requireAuth } from "@backend/services/auth";
import { isValidLocalDate, isValidTime24 } from "@shared/date-utils";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";
import {
  dobSchema,
  emailSchema,
  personNameSchema,
  phoneDigitsSchema,
} from "@backend/services/validation-schemas";

const createAppointmentSchema = z.object({
  clinicId: z.string().min(1, "Clinic is required"),
  doctorId: z.string().min(1, "Physician is required"),
  appointmentDate: z
    .string()
    .refine(isValidLocalDate, "Date must be a valid YYYY-MM-DD"),
  startTime: z.string().refine(isValidTime24, "Time must be a valid HH:mm"),
  reason: z.string().trim().max(240).optional(),
  source: z.enum(["ONLINE", "PHONE", "WALK_IN"]).optional(),
  allowPastToday: z.boolean().optional(),
  patient: z
    .object({
      fullName: personNameSchema,
      phone: phoneDigitsSchema,
      email: emailSchema,
      dateOfBirth: dobSchema,
    })
    .optional(),
});

export async function GET() {
  const auth = await requireAuth([ROLES.PATIENT, ROLES.ADMIN, ROLES.FRONT_DESK]);
  if (!auth.ok) return auth.response;

  const { user } = auth;
  if (user.role === ROLES.PATIENT && !user.patientId) {
    return NextResponse.json(
      { error: "Patient profile is not linked to this account." },
      { status: 403 }
    );
  }

  if (user.role === ROLES.FRONT_DESK && !user.clinicId) {
    return NextResponse.json(
      { error: "Front Desk account is not assigned to a clinic branch." },
      { status: 403 }
    );
  }

  const where =
    user.role === ROLES.PATIENT
      ? { patientId: user.patientId! }
      : user.role === ROLES.FRONT_DESK
      ? { clinicId: user.clinicId! }
      : {};

  const appointments = await prisma.appointment.findMany({
    where,
    include: {
      clinic: { select: { id: true, code: true, name: true, address: true, phone: true } },
      doctor: { select: { id: true, name: true, specialty: true, slotDurationMin: true } },
      patient: { select: { id: true, fullName: true, phone: true, email: true } },
      reminderLogs: { orderBy: { createdAt: "desc" }, take: 2 },
    },
    orderBy: [{ appointmentDate: "desc" }, { startTime: "asc" }],
    take: user.role === ROLES.PATIENT ? 100 : 200,
  });

  return NextResponse.json({ appointments });
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth([
      ROLES.PATIENT,
      ROLES.ADMIN,
      ROLES.FRONT_DESK,
    ]);
    if (!auth.ok) {
      const { response: doctorBlocked } = await blockRoles(
        [ROLES.DOCTOR],
        "Doctors cannot book appointments for other physicians from the doctor portal."
      );
      if (doctorBlocked) return doctorBlocked;
      return auth.response;
    }
    const sessionUser = auth.user;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const parsed = createAppointmentSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid booking details" },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Staff-only sources require staff auth
    const requestedSource = data.source ?? "ONLINE";
    if (
      (requestedSource === "WALK_IN" || requestedSource === "PHONE" || data.allowPastToday) &&
      (!sessionUser || (sessionUser.role !== "FRONT_DESK" && sessionUser.role !== "ADMIN"))
    ) {
      return NextResponse.json(
        { error: "Front Desk or Admin authentication required for walk-in or phone bookings." },
        { status: 403 }
      );
    }

    if (sessionUser?.role === ROLES.FRONT_DESK) {
      if (!sessionUser.clinicId || data.clinicId !== sessionUser.clinicId) {
        return NextResponse.json(
          { error: "Front Desk can only book appointments for their assigned clinic branch." },
          { status: 403 }
        );
      }
    }

    let useLoggedInPatientId: string | undefined;
    if (sessionUser?.role === "PATIENT") {
      if (!sessionUser.patientId) {
        return NextResponse.json(
          { error: "Patient profile is not linked to this account." },
          { status: 403 }
        );
      }
      useLoggedInPatientId = sessionUser.patientId;
    }

    if (!useLoggedInPatientId && !data.patient) {
      return NextResponse.json(
        { error: "Please provide patient full name, phone, and email." },
        { status: 400 }
      );
    }

    const appointment = await createAppointmentAtomic({
      clinicId: data.clinicId,
      doctorId: data.doctorId,
      appointmentDate: data.appointmentDate,
      startTime: data.startTime,
      reason: data.reason,
      source: requestedSource,
      patientId: useLoggedInPatientId,
      patient: useLoggedInPatientId ? undefined : data.patient,
      allowPastToday: data.allowPastToday,
    });

    return NextResponse.json({ appointment }, { status: 201 });
  } catch (err) {
    if (err instanceof SlotConflictError) {
      return NextResponse.json(
        { error: err.message, alternatives: err.alternatives },
        { status: 409 }
      );
    }
    if (err instanceof BookingRuleError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("[api/appointments POST]", err);
    return NextResponse.json(
      { error: "Unable to create appointment." },
      { status: 500 }
    );
  }
}
