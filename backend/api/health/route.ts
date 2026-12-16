import { NextResponse } from "next/server";
import { prisma } from "@backend/services/db";

/** Lightweight unauthenticated health check verifying database connectivity for Render probes. */
export async function GET() {
  try {
    const clinics = await prisma.clinic.count();
    return NextResponse.json({ ok: true, status: "healthy", clinics });
  } catch (err) {
    console.error("[api/health]", err);
    return NextResponse.json(
      { ok: false, status: "unhealthy" },
      { status: 503 }
    );
  }
}
