import { NextRequest, NextResponse } from "next/server";
import { blockRoles } from "@backend/services/auth";
import { formatLocalDate, isValidLocalDate } from "@shared/date-utils";
import { findCrossClinicAlternatives, getAvailableSlots } from "@backend/services/slots";
import { ROLES } from "@shared/types";

export async function GET(request: NextRequest) {
  try {
    const { user, response } = await blockRoles(
      [ROLES.DOCTOR],
      "Doctors cannot query other physicians' slot availability."
    );
    if (response) return response;

    const { searchParams } = new URL(request.url);
    const date = searchParams.get("date") ?? formatLocalDate(new Date());
    if (!isValidLocalDate(date)) {
      return NextResponse.json(
        { error: "Invalid date format. Expected valid YYYY-MM-DD." },
        { status: 400 }
      );
    }

    const requestedClinicId = searchParams.get("clinicId") || undefined;
    const isFrontDesk = user?.role === ROLES.FRONT_DESK;
    if (isFrontDesk) {
      if (!user.clinicId) {
        return NextResponse.json(
          { error: "Front Desk account is not assigned to a clinic branch." },
          { status: 403 }
        );
      }
      if (requestedClinicId && requestedClinicId !== user.clinicId) {
        return NextResponse.json(
          { error: "Front Desk can only view slot availability for their assigned clinic branch." },
          { status: 403 }
        );
      }
    }

    const clinicId = isFrontDesk ? user.clinicId! : requestedClinicId;
    const doctorId = searchParams.get("doctorId") || undefined;
    const specialty = searchParams.get("specialty") || undefined;
    const includePastToday = searchParams.get("includePastToday") === "true";

    const doctors = await getAvailableSlots({
      date,
      clinicId,
      doctorId,
      specialty,
      includePastToday,
    });

    const totalOpenSlots = doctors.reduce(
      (sum, d) => sum + d.availableSlots.length,
      0
    );

    const alternatives =
      !isFrontDesk && totalOpenSlots === 0 && (clinicId || doctorId)
        ? await findCrossClinicAlternatives({
            date,
            specialty,
            excludeClinicId: clinicId,
            excludeDoctorId: doctorId,
            limit: 4,
          })
        : [];

    return NextResponse.json({
      date,
      doctors,
      totalOpenSlots,
      alternatives,
    });
  } catch (err) {
    console.error("[api/availability]", err);
    return NextResponse.json(
      { error: "Unable to load slot availability." },
      { status: 500 }
    );
  }
}
