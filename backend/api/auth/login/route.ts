import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSessionCookie, verifyPassword } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import {
  clearRateLimit,
  getClientIp,
  guardRateLimit,
  recordRateLimitFailure,
} from "@backend/services/rate-limit";
import { ROLE_HOME_PATH, type Role } from "@shared/types";

const LOGIN_MAX_FAILURES = 10;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
  portal: z.enum(["PATIENT", "STAFF"]).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid login input" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const rateKey = `login:${getClientIp(request)}:${email}`;
    const blocked = guardRateLimit(rateKey, LOGIN_MAX_FAILURES);
    if (blocked) return blocked;

    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
        name: true,
        clinicId: true,
        doctorId: true,
        patientId: true,
        isActive: true,
        doctor: { select: { isActive: true } },
      },
    });

    const doctorDisabled =
      user?.role === "DOCTOR" && user.doctor && !user.doctor.isActive;

    if (!user || !user.isActive || doctorDisabled) {
      recordRateLimitFailure(rateKey, LOGIN_WINDOW_MS);
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      recordRateLimitFailure(rateKey, LOGIN_WINDOW_MS);
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    clearRateLimit(rateKey);

    const role = user.role as Role;
    if (parsed.data.portal === "PATIENT" && role !== "PATIENT") {
      return NextResponse.json(
        {
          error:
            "Staff, physician, and administrator accounts must sign in through the Staff & Physician Portal (/staff/login).",
        },
        { status: 403 }
      );
    }
    if (parsed.data.portal === "STAFF" && role === "PATIENT") {
      return NextResponse.json(
        {
          error:
            "Patient accounts must sign in through the Patient Portal (/login).",
        },
        { status: 403 }
      );
    }

    const sessionUser = {
      userId: user.id,
      email: user.email,
      name: user.name,
      role,
      clinicId: user.clinicId,
      doctorId: user.doctorId,
      patientId: user.patientId,
    };

    const isHttps =
      request.headers.get("x-forwarded-proto") === "https" ||
      request.url.startsWith("https://");
    await createSessionCookie(sessionUser, isHttps);

    return NextResponse.json({
      user: sessionUser,
      redirectTo: ROLE_HOME_PATH[role] ?? "/",
    });
  } catch (err) {
    console.error("[api/auth/login]", err instanceof Error ? err.stack : err);
    return NextResponse.json(
      { error: "Unable to process sign-in request." },
      { status: 500 }
    );
  }
}
