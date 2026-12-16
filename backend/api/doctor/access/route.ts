import { NextResponse } from "next/server";
import { requireAuth } from "@backend/services/auth";
import { ROLES } from "@shared/types";

export async function GET() {
  const auth = await requireAuth([ROLES.DOCTOR]);
  if (!auth.ok) return auth.response;
  return NextResponse.json({
    ok: true,
    role: auth.user.role,
    doctorId: auth.user.doctorId,
  });
}
