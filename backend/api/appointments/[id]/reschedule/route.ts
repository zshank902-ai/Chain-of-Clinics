import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  BookingRuleError,
  rescheduleAppointmentAtomic,
  SlotConflictError,
} from "@backend/services/appointments";
import { getAuthenticatedUser } from "@backend/services/auth";
import { isValidLocalDate, isValidTime24 } from "@shared/date-utils";
import {
  clearRateLimit,
  getClientIp,
  guardRateLimit,
  recordRateLimitFailure,
} from "@backend/services/rate-limit";

const LOOKUP_MAX_FAILURES = 15;
const LOOKUP_WINDOW_MS = 5 * 60 * 1000;

const rescheduleSchema = z.object({
  clinicId: z.string().min(1, "Clinic is required"),
  doctorId: z.string().min(1, "Physician is required"),
  appointmentDate: z
    .string()
    .refine(isValidLocalDate, "Date must be a valid YYYY-MM-DD"),
  startTime: z.string().refine(isValidTime24, "Time must be a valid HH:mm"),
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
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Invalid JSON request body." },
        { status: 400 }
      );
    }
    const parsed = rescheduleSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid reschedule details" },
        { status: 400 }
      );
    }

    const updated = await rescheduleAppointmentAtomic({
      appointmentId: id,
      sessionUser,
      verification: {
        bookingCode: parsed.data.bookingCode,
        contact: parsed.data.contact,
      },
      newClinicId: parsed.data.clinicId,
      newDoctorId: parsed.data.doctorId,
      newAppointmentDate: parsed.data.appointmentDate,
      newStartTime: parsed.data.startTime,
    });

    if (!sessionUser) clearRateLimit(rateKey);
    return NextResponse.json({ appointment: updated });
  } catch (err) {
    if (err instanceof SlotConflictError) {
      return NextResponse.json(
        { error: err.message, alternatives: err.alternatives },
        { status: 409 }
      );
    }
    if (err instanceof BookingRuleError) {
      if (!sessionUser && (err.statusCode === 401 || err.statusCode === 404)) {
        recordRateLimitFailure(rateKey, LOOKUP_WINDOW_MS);
      }
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    console.error("[api/appointments/reschedule]", err);
    return NextResponse.json(
      { error: "Unable to reschedule appointment." },
      { status: 500 }
    );
  }
}
