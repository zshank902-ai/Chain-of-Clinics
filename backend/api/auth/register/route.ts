import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { normalizePhone } from "@backend/services/appointments";
import { createSessionCookie, hashPassword } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import {
  dobSchema,
  emailSchema,
  passwordSchema,
  personNameSchema,
  phoneDigitsSchema,
} from "@backend/services/validation-schemas";
import {
  clearRateLimit,
  getClientIp,
  guardRateLimit,
  recordRateLimitFailure,
} from "@backend/services/rate-limit";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";

const REGISTER_MAX_FAILURES = 10;
const REGISTER_WINDOW_MS = 5 * 60 * 1000;

const registerSchema = z.object({
  fullName: personNameSchema,
  email: emailSchema,
  phone: phoneDigitsSchema,
  dateOfBirth: dobSchema,
  password: passwordSchema,
});

export async function POST(request: NextRequest) {
  const rateKey = `register:${getClientIp(request)}`;
  const blocked = guardRateLimit(rateKey, REGISTER_MAX_FAILURES);
  if (blocked) return blocked;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid registration details" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      recordRateLimitFailure(rateKey, REGISTER_WINDOW_MS);
      return NextResponse.json(
        { error: "An account with this email already exists. Please sign in." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const created = await prisma.$transaction(async (tx) => {
      // Link to existing imported Patient record only if phone (and DOB when provided) match
      let patient = await tx.patient.findUnique({ where: { email } });
      if (patient) {
        const linkedUser = await tx.user.findFirst({
          where: { patientId: patient.id },
          select: { id: true },
        });
        if (linkedUser) {
          throw new Error("EMAIL_ALREADY_REGISTERED");
        }
        const submittedPhone = normalizePhone(parsed.data.phone);
        const storedPhone = normalizePhone(patient.phone);
        const dobProvided = parsed.data.dateOfBirth?.trim() || "";
        const dobMismatch =
          Boolean(dobProvided) &&
          Boolean(patient.dateOfBirth) &&
          dobProvided !== patient.dateOfBirth;
        if (submittedPhone.length < 7 || submittedPhone !== storedPhone || dobMismatch) {
          throw new Error("PATIENT_VERIFICATION_MISMATCH");
        }
      } else {
        patient = await tx.patient.create({
          data: {
            fullName: parsed.data.fullName,
            email,
            phone: parsed.data.phone,
            dateOfBirth: parsed.data.dateOfBirth || null,
            source: "ONLINE",
          },
        });
      }

      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          role: ROLES.PATIENT,
          name: parsed.data.fullName,
          patientId: patient.id,
          isActive: true,
        },
      });

      return { user, patient };
    });

    clearRateLimit(rateKey);

    const sessionUser = {
      userId: created.user.id,
      email: created.user.email,
      name: created.user.name,
      role: ROLES.PATIENT,
      clinicId: null,
      doctorId: null,
      patientId: created.patient.id,
    };

    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.url.startsWith("https://");
    await createSessionCookie(sessionUser, isHttps);

    return NextResponse.json(
      {
        user: sessionUser,
        redirectTo: ROLE_HOME_PATH.PATIENT,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    const code = err && typeof err === "object" && "code" in err ? (err as { code?: string }).code : undefined;
    if (message === "PATIENT_VERIFICATION_MISMATCH") {
      recordRateLimitFailure(rateKey, REGISTER_WINDOW_MS);
      return NextResponse.json(
        {
          error:
            "A patient profile with this email already exists. Enter the matching phone number on file or contact front desk.",
        },
        { status: 409 }
      );
    }
    if (message === "EMAIL_ALREADY_REGISTERED" || code === "P2002") {
      recordRateLimitFailure(rateKey, REGISTER_WINDOW_MS);
      return NextResponse.json(
        { error: "An account with this email already exists. Please sign in." },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Unable to complete registration." },
      { status: 500 }
    );
  }
}
