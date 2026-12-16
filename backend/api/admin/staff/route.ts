import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireAuth } from "@backend/services/auth";
import { isValidTime24, timeToMinutes } from "@shared/date-utils";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";
import {
  emailSchema,
  passwordSchema,
  personNameSchema,
  phoneDigitsSchema,
  specialtySchema,
} from "@backend/services/validation-schemas";

const time24Schema = z
  .string()
  .refine(isValidTime24, "Time must be valid 24-hour HH:mm");

const createStaffSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("CREATE_CLINIC"),
      code: z
        .string()
        .trim()
        .min(2, "Clinic code must be at least 2 characters")
        .max(16, "Clinic code max 16 characters")
        .regex(/^[A-Za-z0-9-]+$/, "Clinic code may only contain letters, numbers, and hyphens"),
      name: z.string().trim().min(3, "Clinic name is required"),
      address: z.string().trim().min(5, "Clinic address is required"),
      phone: phoneDigitsSchema,
      openTime: time24Schema,
      closeTime: time24Schema,
    })
    .refine((c) => timeToMinutes(c.openTime) < timeToMinutes(c.closeTime), {
      message: "Clinic closing time must be after opening time.",
    }),
  z
    .object({
      action: z.literal("CREATE_DOCTOR"),
      name: personNameSchema,
      email: emailSchema,
      password: passwordSchema,
      specialty: specialtySchema,
      clinicId: z.string().min(1),
      slotDurationMin: z.number().int().min(10).max(60).default(20),
      bio: z.string().trim().optional().default(""),
      days: z.array(z.number().int().min(0).max(6)).min(1),
      startTime: time24Schema,
      endTime: time24Schema,
    })
    .refine((d) => timeToMinutes(d.startTime) < timeToMinutes(d.endTime), {
      message: "Shift end time must be after start time.",
    }),
  z.object({
    action: z.literal("CREATE_FRONT_DESK"),
    name: personNameSchema,
    email: emailSchema,
    password: passwordSchema,
    clinicId: z.string().min(1, "Assigned clinic is required"),
  }),
]);

const patchStaffSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("UPDATE_CLINIC"),
      clinicId: z.string().min(1),
      name: z.string().trim().min(3).optional(),
      address: z.string().trim().min(5).optional(),
      openTime: time24Schema,
      closeTime: time24Schema,
      phone: phoneDigitsSchema,
      isActive: z.boolean(),
    })
    .refine(
      (c) => timeToMinutes(c.openTime) < timeToMinutes(c.closeTime),
      { message: "Clinic closing time must be after opening time." }
    ),
  z.object({
    action: z.literal("UPDATE_DOCTOR"),
    doctorId: z.string().min(1),
    clinicId: z.string().min(1),
    name: personNameSchema.optional(),
    specialty: specialtySchema.optional(),
    bio: z.string().trim().max(500).optional(),
    slotDurationMin: z.number().int().min(10).max(60),
    isActive: z.boolean(),
  }),
  z
    .object({
      action: z.literal("UPSERT_SCHEDULE"),
      doctorId: z.string().min(1),
      clinicId: z.string().min(1),
      dayOfWeek: z.number().int().min(0).max(6),
      startTime: time24Schema,
      endTime: time24Schema,
      isActive: z.boolean(),
    })
    .refine(
      (s) => timeToMinutes(s.startTime) < timeToMinutes(s.endTime),
      { message: "Shift end time must be after start time." }
    ),
  z.object({
    action: z.literal("SET_DOCTOR_PASSWORD"),
    doctorId: z.string().min(1),
    newPassword: passwordSchema,
  }),
  z.object({
    action: z.literal("SET_FRONT_DESK_PASSWORD"),
    userId: z.string().min(1),
    newPassword: passwordSchema,
  }),
  z.object({
    action: z.literal("TOGGLE_FRONT_DESK"),
    userId: z.string().min(1),
    isActive: z.boolean(),
  }),
]);

export async function GET() {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const [clinics, doctors, frontDeskUsers] = await Promise.all([
    prisma.clinic.findMany({
      orderBy: { code: "asc" },
      include: {
        _count: { select: { doctors: true } },
      },
    }),
    prisma.doctor.findMany({
      include: {
        clinic: { select: { id: true, name: true, code: true } },
        schedules: { orderBy: { dayOfWeek: "asc" } },
        users: { select: { email: true } },
      },
      orderBy: [{ clinic: { code: "asc" } }, { name: "asc" }],
    }),
    prisma.user.findMany({
      where: { role: ROLES.FRONT_DESK },
      select: {
        id: true,
        name: true,
        email: true,
        clinicId: true,
        isActive: true,
        clinic: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ clinic: { code: "asc" } }, { name: "asc" }],
    }),
  ]);

  return NextResponse.json({ clinics, doctors, frontDeskUsers });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = createStaffSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid staff details" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.action === "CREATE_CLINIC") {
    const code = data.code.toUpperCase();
    const existingClinic = await prisma.clinic.findUnique({
      where: { code },
      select: { id: true },
    });
    if (existingClinic) {
      return NextResponse.json(
        { error: `A clinic with code "${code}" already exists.` },
        { status: 409 }
      );
    }

    const clinic = await prisma.clinic.create({
      data: {
        code,
        name: data.name,
        address: data.address,
        phone: data.phone,
        openTime: data.openTime,
        closeTime: data.closeTime,
        isActive: true,
      },
      include: { _count: { select: { doctors: true } } },
    });
    return NextResponse.json({ clinic }, { status: 201 });
  }

  const email = data.email.toLowerCase();
  const [existingUser, targetClinic] = await Promise.all([
    prisma.user.findUnique({ where: { email } }),
    prisma.clinic.findUnique({ where: { id: data.clinicId }, select: { id: true } }),
  ]);

  if (!targetClinic) {
    return NextResponse.json(
      { error: "Selected clinic was not found." },
      { status: 400 }
    );
  }
  if (existingUser) {
    return NextResponse.json(
      { error: "A user with this email already exists." },
      { status: 409 }
    );
  }

  const passwordHash = await hashPassword(data.password);

  if (data.action === "CREATE_FRONT_DESK") {
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: ROLES.FRONT_DESK,
        name: data.name,
        clinicId: data.clinicId,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        email: true,
        clinicId: true,
        isActive: true,
        clinic: { select: { id: true, name: true, code: true } },
      },
    });
    return NextResponse.json({ user }, { status: 201 });
  }

  const created = await prisma.$transaction(async (tx) => {
    const doctor = await tx.doctor.create({
      data: {
        clinicId: data.clinicId,
        name: data.name,
        specialty: data.specialty,
        bio: data.bio,
        slotDurationMin: data.slotDurationMin,
        isActive: true,
      },
    });

    await tx.doctorSchedule.createMany({
      data: Array.from(new Set(data.days)).map((day) => ({
        doctorId: doctor.id,
        clinicId: data.clinicId,
        dayOfWeek: day,
        startTime: data.startTime,
        endTime: data.endTime,
        isActive: true,
      })),
    });

    await tx.user.create({
      data: {
        email,
        passwordHash,
        role: ROLES.DOCTOR,
        name: data.name,
        clinicId: data.clinicId,
        doctorId: doctor.id,
        isActive: true,
      },
    });

    return doctor;
  });

  return NextResponse.json({ doctor: created }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = patchStaffSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid staff update" },
      { status: 400 }
    );
  }

  const payload = parsed.data;

  if (payload.action === "UPDATE_CLINIC") {
    const existing = await prisma.clinic.findUnique({
      where: { id: payload.clinicId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json({ error: "Clinic not found." }, { status: 404 });
    }
    const clinic = await prisma.clinic.update({
      where: { id: payload.clinicId },
      data: {
        ...(payload.name ? { name: payload.name } : {}),
        ...(payload.address ? { address: payload.address } : {}),
        openTime: payload.openTime,
        closeTime: payload.closeTime,
        phone: payload.phone,
        isActive: payload.isActive,
      },
    });
    return NextResponse.json({ clinic });
  }

  if (payload.action === "UPDATE_DOCTOR") {
    const [existingDoc, existingClinic] = await Promise.all([
      prisma.doctor.findUnique({ where: { id: payload.doctorId }, select: { id: true } }),
      prisma.clinic.findUnique({ where: { id: payload.clinicId }, select: { id: true } }),
    ]);
    if (!existingDoc) {
      return NextResponse.json({ error: "Doctor not found." }, { status: 404 });
    }
    if (!existingClinic) {
      return NextResponse.json({ error: "Clinic not found." }, { status: 404 });
    }

    const doctor = await prisma.$transaction(async (tx) => {
      const updated = await tx.doctor.update({
        where: { id: payload.doctorId },
        data: {
          clinicId: payload.clinicId,
          slotDurationMin: payload.slotDurationMin,
          isActive: payload.isActive,
          ...(payload.name !== undefined ? { name: payload.name } : {}),
          ...(payload.specialty !== undefined ? { specialty: payload.specialty } : {}),
          ...(payload.bio !== undefined ? { bio: payload.bio } : {}),
        },
      });
      await tx.user.updateMany({
        where: { doctorId: payload.doctorId },
        data: {
          isActive: payload.isActive,
          clinicId: payload.clinicId,
          ...(payload.name !== undefined ? { name: payload.name } : {}),
        },
      });
      return updated;
    });
    return NextResponse.json({ doctor });
  }

  if (payload.action === "SET_DOCTOR_PASSWORD") {
    const passwordHash = await hashPassword(payload.newPassword);
    const updated = await prisma.user.updateMany({
      where: { doctorId: payload.doctorId, role: ROLES.DOCTOR },
      data: { passwordHash },
    });
    if (updated.count === 0) {
      return NextResponse.json(
        { error: "No portal user account found for this physician." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (payload.action === "SET_FRONT_DESK_PASSWORD") {
    const passwordHash = await hashPassword(payload.newPassword);
    const updated = await prisma.user.updateMany({
      where: { id: payload.userId, role: ROLES.FRONT_DESK },
      data: { passwordHash },
    });
    if (updated.count === 0) {
      return NextResponse.json(
        { error: "Front desk account not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  }

  if (payload.action === "TOGGLE_FRONT_DESK") {
    const updated = await prisma.user.updateMany({
      where: { id: payload.userId, role: ROLES.FRONT_DESK },
      data: { isActive: payload.isActive },
    });
    if (updated.count === 0) {
      return NextResponse.json(
        { error: "Front desk account not found." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true });
  }

  const [existingDoc, existingClinic] = await Promise.all([
    prisma.doctor.findUnique({ where: { id: payload.doctorId }, select: { id: true } }),
    prisma.clinic.findUnique({ where: { id: payload.clinicId }, select: { id: true } }),
  ]);
  if (!existingDoc || !existingClinic) {
    return NextResponse.json(
      { error: "Doctor or clinic not found." },
      { status: 404 }
    );
  }

  const schedule = await prisma.doctorSchedule.upsert({
    where: {
      doctorId_clinicId_dayOfWeek: {
        doctorId: payload.doctorId,
        clinicId: payload.clinicId,
        dayOfWeek: payload.dayOfWeek,
      },
    },
    update: {
      startTime: payload.startTime,
      endTime: payload.endTime,
      isActive: payload.isActive,
    },
    create: {
      doctorId: payload.doctorId,
      clinicId: payload.clinicId,
      dayOfWeek: payload.dayOfWeek,
      startTime: payload.startTime,
      endTime: payload.endTime,
      isActive: payload.isActive,
    },
  });

  return NextResponse.json({ schedule });
}
