import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ patientId: string }> }
) {
  const auth = await requireAuth([ROLES.DOCTOR]);
  if (!auth.ok) return auth.response;

  if (!auth.user.doctorId) {
    return NextResponse.json(
      { error: "Doctor profile is not linked to this account." },
      { status: 403 }
    );
  }

  const { patientId } = await context.params;

  // Verify this physician actually has a clinical relationship (at least 1 assigned appointment)
  const relationship = await prisma.appointment.findFirst({
    where: {
      doctorId: auth.user.doctorId,
      patientId,
    },
    select: { id: true },
  });

  if (!relationship) {
    return NextResponse.json(
      { error: "Forbidden: patient is not assigned to your schedule." },
      { status: 403 }
    );
  }

  const [patient, visits] = await Promise.all([
    prisma.patient.findUnique({
      where: { id: patientId },
      select: {
        id: true,
        fullName: true,
        phone: true,
        email: true,
        dateOfBirth: true,
        source: true,
        createdAt: true,
      },
    }),
    prisma.appointment.findMany({
      where: { patientId },
      include: {
        clinic: { select: { name: true } },
        doctor: { select: { name: true, specialty: true } },
      },
      orderBy: [{ appointmentDate: "desc" }, { startTime: "desc" }],
      take: 40,
    }),
  ]);

  if (!patient) {
    return NextResponse.json({ error: "Patient not found." }, { status: 404 });
  }

  return NextResponse.json({
    patient,
    stats: {
      totalVisits: visits.length,
      completed: visits.filter((v) => v.status === "COMPLETED").length,
      noShows: visits.filter((v) => v.status === "NO_SHOW").length,
      cancelled: visits.filter((v) => v.status === "CANCELLED").length,
    },
    visits,
  });
}
