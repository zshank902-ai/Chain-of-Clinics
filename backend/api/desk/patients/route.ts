import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLES } from "@shared/types";

export async function GET(request: NextRequest) {
  const auth = await requireAuth([ROLES.FRONT_DESK, ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const q = new URL(request.url).searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) {
    return NextResponse.json({ patients: [] });
  }

  const patients = await prisma.patient.findMany({
    where: {
      OR: [
        { fullName: { contains: q } },
        { phone: { contains: q } },
        { email: { contains: q } },
      ],
    },
    select: {
      id: true,
      fullName: true,
      phone: true,
      email: true,
    },
    orderBy: { fullName: "asc" },
    take: 10,
  });

  return NextResponse.json({ patients });
}
