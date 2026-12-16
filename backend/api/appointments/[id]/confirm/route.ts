import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  BookingRuleError,
  confirmAppointmentAttendanceAtomic,
} from "@backend/services/appointments";
import { getAuthenticatedUser } from "@backend/services/auth";
import {
  clearRateLimit,
  getClientIp,
  guardRateLimit,
  recordRateLimitFailure,
} from "@backend/services/rate-limit";

const LOOKUP_MAX_FAILURES = 15;
const LOOKUP_WINDOW_MS = 5 * 60 * 1000;

const confirmSchema = z.object({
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
    const parsed = confirmSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid confirmation request" },
        { status: 400 }
      );
    }

    const confirmed = await confirmAppointmentAttendanceAtomic({
      appointmentId: id,
      sessionUser,
      verification: {
        bookingCode: parsed.data.bookingCode,
        contact: parsed.data.contact,
      },
    });

    if (!sessionUser) clearRateLimit(rateKey);
    return NextResponse.json({ appointment: confirmed });
  } catch (err) {
    if (err instanceof BookingRuleError) {
      if (!sessionUser && (err.statusCode === 401 || err.statusCode === 404)) {
        recordRateLimitFailure(rateKey, LOOKUP_WINDOW_MS);
      }
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("[api/appointments/confirm]", err);
    return NextResponse.json(
      { error: "Unable to confirm appointment attendance." },
      { status: 500 }
    );
  }
}
