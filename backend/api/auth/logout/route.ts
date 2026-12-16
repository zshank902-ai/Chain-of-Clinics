import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie } from "@backend/services/auth";
import { inferPortalRolesFromPath } from "@backend/services/session";
import { ROLES, type Role } from "@shared/types";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { role?: string } | null;
  let roleToClear: Role | undefined;

  if (
    body?.role === ROLES.ADMIN ||
    body?.role === ROLES.FRONT_DESK ||
    body?.role === ROLES.DOCTOR ||
    body?.role === ROLES.PATIENT
  ) {
    roleToClear = body.role;
  } else {
    const referer = request.headers.get("referer");
    if (referer) {
      try {
        const inferred = inferPortalRolesFromPath(new URL(referer).pathname);
        if (inferred && inferred.length === 1) {
          roleToClear = inferred[0];
        }
      } catch {
        // ignore invalid referer
      }
    }
  }

  await clearSessionCookie(roleToClear);
  return NextResponse.json({ ok: true });
}
