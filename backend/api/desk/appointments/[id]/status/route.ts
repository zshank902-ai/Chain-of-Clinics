import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";

const statusSchema = z.object({
  status: z.enum([
    "BOOKED",
    "CHECKED_IN",
    "IN_PROGRESS",
    "COMPLETED",
    "NO_SHOW",
    "CANCELLED",
  ]),
  cancellationReason: z.string().trim().max(240).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([ROLES.FRONT_DESK, ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const body = await request.json().catch(() => ({}));
  const parsed = statusSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid status update" },
      { status: 400 }
    );
  }

  const existing = await prisma.appointment.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Appointment not found." }, { status: 404 });
  }

  if (auth.user.role === ROLES.FRONT_DESK) {
    if (!auth.user.clinicId || existing.clinicId !== auth.user.clinicId) {
      return NextResponse.json(
        { error: "Front Desk can only manage appointments for their assigned clinic branch." },
        { status: 403 }
      );
    }
  }

  if (["CANCELLED", "RESCHEDULED", "COMPLETED"].includes(existing.status)) {
    return NextResponse.json(
      { error: `Cannot update a ${existing.status.toLowerCase()} appointment.` },
      { status: 400 }
    );
  }

  const nextStatus = parsed.data.status;
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.appointment.updateMany({
      where: {
        id,
        status: { notIn: ["CANCELLED", "RESCHEDULED", "COMPLETED"] },
      },
      data: {
        status: nextStatus,
        checkedInAt:
          nextStatus === "CHECKED_IN" || nextStatus === "IN_PROGRESS"
            ? existing.checkedInAt ?? now
            : existing.checkedInAt,
        completedAt:
          nextStatus === "COMPLETED" ? existing.completedAt ?? now : existing.completedAt,
        cancellationReason:
          nextStatus === "NO_SHOW" || nextStatus === "CANCELLED"
            ? parsed.data.cancellationReason ||
              existing.cancellationReason ||
              (nextStatus === "NO_SHOW"
                ? "Marked no-show at front desk"
                : "Cancelled at front desk")
            : existing.status === "NO_SHOW"
            ? null
            : existing.cancellationReason,
      },
    });

    if (claimed.count !== 1) {
      return null;
    }

    return tx.appointment.findUnique({
      where: { id },
      include: {
        doctor: { select: { id: true, name: true, specialty: true, slotDurationMin: true } },
        patient: { select: { id: true, fullName: true, phone: true, email: true } },
        clinic: { select: { id: true, name: true, code: true } },
      },
    });
  });

  if (!updated) {
    return NextResponse.json(
      { error: "Appointment was closed or modified concurrently." },
      { status: 409 }
    );
  }

  return NextResponse.json({ appointment: updated });
}
