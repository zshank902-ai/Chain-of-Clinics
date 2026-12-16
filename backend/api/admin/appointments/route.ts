import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";

export async function GET(request: NextRequest) {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";
  const clinicId = searchParams.get("clinicId")?.trim() || undefined;
  const status = searchParams.get("status")?.trim() || undefined;
  const rawLimit = Number.parseInt(searchParams.get("limit") ?? "40", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 40;

  const appointments = await prisma.appointment.findMany({
    where: {
      ...(status ? { status } : { status: { not: "RESCHEDULED" } }),
      ...(clinicId ? { clinicId } : {}),
      ...(q
        ? {
            OR: [
              { bookingCode: { contains: q } },
              { reason: { contains: q } },
              { patient: { fullName: { contains: q } } },
              { patient: { phone: { contains: q } } },
              { doctor: { name: { contains: q } } },
            ],
          }
        : {}),
    },
    include: {
      clinic: { select: { id: true, name: true, code: true } },
      doctor: { select: { id: true, name: true, specialty: true } },
      patient: { select: { id: true, fullName: true, phone: true, email: true } },
    },
    orderBy: [{ createdAt: "desc" }],
    take: limit,
  });

  return NextResponse.json({
    appointments: appointments.map((row) => ({
      id: row.id,
      bookingCode: row.bookingCode,
      clinicId: row.clinicId,
      doctorId: row.doctorId,
      appointmentDate: row.appointmentDate,
      startTime: row.startTime,
      endTime: row.endTime,
      status: row.status,
      source: row.source,
      reminderStatus: row.reminderStatus,
      reason: row.reason,
      createdAt: row.createdAt.toISOString(),
      clinicName: row.clinic.name,
      clinicCode: row.clinic.code,
      doctorName: row.doctor.name,
      specialty: row.doctor.specialty,
      patientName: row.patient.fullName,
      patientPhone: row.patient.phone,
    })),
  });
}
