import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";

const doctorStatusSchema = z
  .object({
    status: z.enum(["IN_PROGRESS", "COMPLETED", "NO_SHOW"]).optional(),
    note: z.string().trim().max(500).optional(),
    clinicalNotes: z.string().trim().max(2000).optional(),
  })
  .refine(
    (data) =>
      data.status !== undefined ||
      data.note !== undefined ||
      data.clinicalNotes !== undefined,
    { message: "Provide a status or clinical note update." }
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth([ROLES.DOCTOR]);
  if (!auth.ok) return auth.response;

  if (!auth.user.doctorId) {
    return NextResponse.json(
      { error: "Doctor profile is not linked to this account." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const body = await request.json().catch(() => ({}));
  const parsed = doctorStatusSchema.safeParse(body);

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

  // Enforce strict per-doctor ownership isolation
  if (existing.doctorId !== auth.user.doctorId) {
    return NextResponse.json(
      { error: "Forbidden: you can only manage your own assigned appointments." },
      { status: 403 }
    );
  }

  if (["CANCELLED", "RESCHEDULED"].includes(existing.status)) {
    return NextResponse.json(
      { error: `Cannot update a ${existing.status.toLowerCase()} appointment.` },
      { status: 400 }
    );
  }

  const nextStatus = parsed.data.status;
  if (
    existing.status === "COMPLETED" &&
    nextStatus !== undefined &&
    nextStatus !== "COMPLETED"
  ) {
    return NextResponse.json(
      { error: "Cannot revert a completed appointment to another status." },
      { status: 400 }
    );
  }

  if (existing.status === "COMPLETED" && nextStatus === "COMPLETED" && parsed.data.clinicalNotes === undefined && parsed.data.note === undefined) {
    return NextResponse.json(
      { error: "Cannot update a completed appointment." },
      { status: 400 }
    );
  }

  const now = new Date();
  const effectiveStatus = nextStatus ?? existing.status;
  const nextClinicalNotes =
    parsed.data.clinicalNotes !== undefined
      ? parsed.data.clinicalNotes
      : nextStatus !== "NO_SHOW" && parsed.data.note !== undefined
      ? parsed.data.note
      : existing.clinicalNotes;

  const updated = await prisma.$transaction(async (tx) => {
    const claimed = await tx.appointment.updateMany({
      where: {
        id,
        doctorId: auth.user.doctorId!,
        status: existing.status,
      },
      data: {
        status: effectiveStatus,
        clinicalNotes: nextClinicalNotes,
        checkedInAt:
          effectiveStatus === "IN_PROGRESS" || effectiveStatus === "COMPLETED"
            ? existing.checkedInAt ?? now
            : existing.checkedInAt,
        completedAt:
          effectiveStatus === "COMPLETED"
            ? existing.completedAt ?? now
            : existing.completedAt,
        cancellationReason:
          effectiveStatus === "NO_SHOW"
            ? parsed.data.note ||
              existing.cancellationReason ||
              "Marked no-show by physician"
            : existing.status === "NO_SHOW" && nextStatus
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
        clinic: { select: { id: true, name: true } },
        patient: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            dateOfBirth: true,
          },
        },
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
