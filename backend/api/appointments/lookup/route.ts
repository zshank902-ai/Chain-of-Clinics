import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { matchesBookingVerification } from "@backend/services/appointments";
import { blockRoles } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import {
  clearRateLimit,
  getClientIp,
  guardRateLimit,
  recordRateLimitFailure,
} from "@backend/services/rate-limit";
import { ROLES } from "@shared/types";

const LOOKUP_MAX_FAILURES = 15;
const LOOKUP_WINDOW_MS = 5 * 60 * 1000;

const lookupSchema = z.object({
  bookingCode: z.string().trim().min(4, "Booking code is required"),
  contact: z.string().trim().min(5, "Phone number or email is required"),
});

export async function POST(request: NextRequest) {
  const { response: blockedRole } = await blockRoles(
    [ROLES.DOCTOR],
    "Doctors cannot look up bookings via self-service."
  );
  if (blockedRole) return blockedRole;

  const rateKey = `lookup:${getClientIp(request)}`;
  const blocked = guardRateLimit(rateKey, LOOKUP_MAX_FAILURES);
  if (blocked) return blocked;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const parsed = lookupSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid lookup input" },
        { status: 400 }
      );
    }

    const code = parsed.data.bookingCode.toUpperCase();
    const contactRaw = parsed.data.contact.trim();

    const appointment = await prisma.appointment.findUnique({
      where: { bookingCode: code },
      include: {
        clinic: { select: { id: true, code: true, name: true, address: true, phone: true } },
        doctor: { select: { id: true, name: true, specialty: true, slotDurationMin: true } },
        patient: { select: { id: true, fullName: true, phone: true, email: true } },
        reminderLogs: { orderBy: { createdAt: "desc" }, take: 2 },
      },
    });

    if (
      !appointment ||
      !matchesBookingVerification(appointment, {
        bookingCode: code,
        contact: contactRaw,
      })
    ) {
      recordRateLimitFailure(rateKey, LOOKUP_WINDOW_MS);
      return NextResponse.json(
        { error: "No appointment matches that booking code and contact." },
        { status: 404 }
      );
    }

    clearRateLimit(rateKey);
    return NextResponse.json({ appointment });
  } catch {
    return NextResponse.json(
      { error: "Unable to look up booking." },
      { status: 500 }
    );
  }
}
