import { NextResponse } from "next/server";
import { blockRoles } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";

export async function GET() {
  const { user, response } = await blockRoles(
    [ROLES.DOCTOR],
    "Doctors cannot browse chain-wide clinic or physician directories."
  );
  if (response) return response;

  const isFrontDesk = user?.role === ROLES.FRONT_DESK;
  if (isFrontDesk && !user.clinicId) {
    return NextResponse.json(
      { error: "Front Desk account is not assigned to a clinic branch." },
      { status: 403 }
    );
  }

  const [clinics, doctors] = await Promise.all([
    prisma.clinic.findMany({
      where: {
        isActive: true,
        ...(isFrontDesk ? { id: user.clinicId! } : {}),
      },
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        address: true,
        phone: true,
        openTime: true,
        closeTime: true,
      },
    }),
    prisma.doctor.findMany({
      where: {
        isActive: true,
        ...(isFrontDesk ? { clinicId: user.clinicId! } : {}),
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        specialty: true,
        clinicId: true,
        slotDurationMin: true,
      },
    }),
  ]);

  const specialties = Array.from(new Set(doctors.map((d) => d.specialty))).sort();

  return NextResponse.json({ clinics, doctors, specialties });
}
