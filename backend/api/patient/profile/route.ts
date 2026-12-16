import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createSessionCookie,
  hashPassword,
  requireAuth,
  verifyPassword,
} from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";
import { isValidPasswordInput, PASSWORD_ERROR } from "@shared/validation";
import {
  dobSchema,
  personNameSchema,
  phoneDigitsSchema,
} from "@backend/services/validation-schemas";

const profileUpdateSchema = z
  .object({
    fullName: personNameSchema,
    phone: phoneDigitsSchema,
    dateOfBirth: dobSchema,
    currentPassword: z.string().optional(),
    newPassword: z
      .string()
      .optional()
      .refine((v) => !v || isValidPasswordInput(v), PASSWORD_ERROR),
  })
  .refine(
    (data) => !data.newPassword || Boolean(data.currentPassword),
    {
      message: "Current password is required to set a new password.",
      path: ["currentPassword"],
    }
  );

export async function GET() {
  const auth = await requireAuth([ROLES.PATIENT]);
  if (!auth.ok) return auth.response;

  if (!auth.user.patientId) {
    return NextResponse.json(
      { error: "Patient profile is not linked to this account." },
      { status: 403 }
    );
  }

  const patient = await prisma.patient.findUnique({
    where: { id: auth.user.patientId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      dateOfBirth: true,
      source: true,
      createdAt: true,
    },
  });

  if (!patient) {
    return NextResponse.json({ error: "Patient record not found." }, { status: 404 });
  }

  return NextResponse.json({ patient });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAuth([ROLES.PATIENT]);
  if (!auth.ok) return auth.response;

  if (!auth.user.patientId) {
    return NextResponse.json(
      { error: "Patient profile is not linked to this account." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid profile details" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  let nextPasswordHash: string | undefined;

  if (data.newPassword) {
    const userRow = await prisma.user.findUnique({
      where: { id: auth.user.userId },
      select: { passwordHash: true },
    });
    if (!userRow) {
      return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }
    const valid = await verifyPassword(data.currentPassword ?? "", userRow.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "Current password is incorrect." },
        { status: 403 }
      );
    }
    nextPasswordHash = await hashPassword(data.newPassword);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const patient = await tx.patient.update({
      where: { id: auth.user.patientId! },
      data: {
        fullName: data.fullName,
        phone: data.phone,
        dateOfBirth: data.dateOfBirth?.trim() ? data.dateOfBirth.trim() : null,
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        dateOfBirth: true,
        source: true,
        createdAt: true,
      },
    });

    await tx.user.update({
      where: { id: auth.user.userId },
      data: {
        name: data.fullName,
        ...(nextPasswordHash ? { passwordHash: nextPasswordHash } : {}),
      },
    });

    return patient;
  });

  const isHttps =
    request.headers.get("x-forwarded-proto") === "https" ||
    request.url.startsWith("https://");
  await createSessionCookie(
    {
      ...auth.user,
      name: updated.fullName,
    },
    isHttps
  );

  return NextResponse.json({ patient: updated, passwordUpdated: Boolean(nextPasswordHash) });
}
