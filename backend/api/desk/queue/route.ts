import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@backend/services/auth";
import { formatLocalDate, isValidLocalDate } from "@shared/date-utils";
import { DeskAccessError, getDeskQueueData } from "@backend/services/desk";
import { ROLES } from "@shared/types";

export async function GET(request: NextRequest) {
  const auth = await requireAuth([ROLES.FRONT_DESK, ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date") ?? formatLocalDate(new Date());
  if (!isValidLocalDate(date)) {
    return NextResponse.json(
      { error: "Invalid date format. Expected valid YYYY-MM-DD." },
      { status: 400 }
    );
  }

  const requestedClinicId = searchParams.get("clinicId");
  try {
    const payload = await getDeskQueueData({
      user: auth.user,
      date,
      requestedClinicId,
    });
    return NextResponse.json(payload);
  } catch (err) {
    if (err instanceof DeskAccessError) {
      return NextResponse.json({ error: err.message }, { status: err.statusCode });
    }
    throw err;
  }
}
