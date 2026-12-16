import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { BookingRuleError, cancelAppointmentAtomic } from "@backend/services/appointments";
import { getAuthenticatedUser } from "@backend/services/auth";
import {
  clearRateLimit,
  getClientIp,
  guardRateLimit,
  recordRateLimitFailure,
} from "@backend/services/rate-limit";

const LOOKUP_MAX_FAILURES = 15;
const LOOKUP_WINDOW_MS = 5 * 60 * 1000;

const cancelSchema = z.object({
  reason: z.string().trim().max(240).optional(),
  bookingCode: z.string().optional(),
  contact: z.string().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const rateKey = `lookup:${getClientIp(request)}`;
  const sessionUser = await getAuthenticatedUser();
  if (!sessionUser) {
    const blocked = guardRateLimit(rateKey, LOOKUP_MAX_FAILURES);
    if (blocked) return blocked;
  }

  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({}));
    const parsed = cancelSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid cancellation request" },
        { status: 400 }
      );
    }

    const cancelled = await cancelAppointmentAtomic({
      appointmentId: id,
      sessionUser,
      verification: {
        bookingCode: parsed.data.bookingCode,
        contact: parsed.data.contact,
      },
      reason: parsed.data.reason,
    });

    if (!sessionUser) clearRateLimit(rateKey);
    return NextResponse.json({ appointment: cancelled });
  } catch (err) {
    if (err instanceof BookingRuleError) {
      if (!sessionUser && (err.statusCode === 401 || err.statusCode === 404)) {
        recordRateLimitFailure(rateKey, LOOKUP_WINDOW_MS);
      }
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("[api/appointments/cancel]", err);
    return NextResponse.json(
      { error: "Unable to cancel appointment." },
      { status: 500 }
    );
  }
}
