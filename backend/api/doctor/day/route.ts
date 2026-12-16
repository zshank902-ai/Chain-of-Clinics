import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@backend/services/auth";
import { formatLocalDate, isValidLocalDate } from "@shared/date-utils";
import { getDoctorDayData } from "@backend/services/doctor";
import { ROLES } from "@shared/types";

export async function GET(request: NextRequest) {
  const auth = await requireAuth([ROLES.DOCTOR]);
  if (!auth.ok) return auth.response;

  if (!auth.user.doctorId) {
    return NextResponse.json(
      { error: "Doctor profile is not linked to this account." },
      { status: 403 }
    );
  }

  const date =
    new URL(request.url).searchParams.get("date") ?? formatLocalDate(new Date());
  if (!isValidLocalDate(date)) {
    return NextResponse.json(
      { error: "Invalid date format. Expected valid YYYY-MM-DD." },
      { status: 400 }
    );
  }

  const payload = await getDoctorDayData(auth.user.doctorId, date);
  if (!payload) {
    return NextResponse.json({ error: "Doctor record not found." }, { status: 404 });
  }

  return NextResponse.json(payload);
}
