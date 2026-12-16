import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "./db";
import {
  ALL_ROLE_ORDER,
  ALL_SESSION_COOKIE_NAMES,
  getCookieNameForRole,
  inferPortalRolesFromPath,
  ROLE_COOKIE_NAMES,
  SESSION_COOKIE_NAME,
  SESSION_DURATION_SECONDS,
  signSessionToken,
  verifySessionToken,
} from "./session";
import { ROLES, type Role, type SessionPayload } from "@shared/types";

const BCRYPT_ROUNDS = 10;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSessionCookie(
  payload: SessionPayload,
  isHttps = false
): Promise<string> {
  const token = await signSessionToken(payload);
  const cookieStore = await cookies();
  const cookieName = getCookieNameForRole(payload.role);
  cookieStore.set(cookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps || process.env.FORCE_SECURE_COOKIES === "true",
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  });
  // Remove any legacy shared cookie so tabs never collide across roles
  cookieStore.delete(SESSION_COOKIE_NAME);
  return token;
}

export async function clearSessionCookie(role?: Role): Promise<void> {
  const cookieStore = await cookies();
  if (role && ROLE_COOKIE_NAMES[role]) {
    cookieStore.delete(ROLE_COOKIE_NAMES[role]);
    cookieStore.delete(SESSION_COOKIE_NAME);
    return;
  }
  for (const name of ALL_SESSION_COOKIE_NAMES) {
    cookieStore.delete(name);
  }
}

async function resolveHeaderPreferredRoles(): Promise<Role[] | null> {
  try {
    const headerStore = await headers();
    const portalHeader = headerStore.get("x-portal")?.toUpperCase();
    if (
      portalHeader === ROLES.ADMIN ||
      portalHeader === ROLES.FRONT_DESK ||
      portalHeader === ROLES.DOCTOR ||
      portalHeader === ROLES.PATIENT
    ) {
      return [portalHeader];
    }
    const referer = headerStore.get("referer");
    if (referer) {
      const pathname = new URL(referer).pathname;
      const inferred = inferPortalRolesFromPath(pathname);
      if (inferred) return inferred;
    }
  } catch {
    // Ignore when headers() is unavailable outside request scope
  }
  return null;
}

export interface AuthSessionOptions {
  preferredRoles?: Role[];
  strictPreferredOnly?: boolean;
}

export async function getSessionFromCookies(
  options?: AuthSessionOptions
): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const headerRoles = await resolveHeaderPreferredRoles();

  // If caller passed a single specific role (e.g. [ROLES.ADMIN] or [ROLES.DOCTOR]), prefer it;
  // if caller passed multiple roles (e.g. /api/appointments) or none, prefer header/referer first.
  const callerRoles = options?.preferredRoles ?? [];
  const prioritizedRoles: Role[] = [];
  if (callerRoles.length === 1) {
    prioritizedRoles.push(...callerRoles);
  } else if (headerRoles && headerRoles.length > 0) {
    prioritizedRoles.push(...headerRoles, ...callerRoles);
  } else {
    prioritizedRoles.push(...callerRoles);
  }

  const candidateCookieNames: string[] = [];
  for (const role of prioritizedRoles) {
    const name = ROLE_COOKIE_NAMES[role];
    if (name && !candidateCookieNames.includes(name)) {
      candidateCookieNames.push(name);
    }
  }
  if (!candidateCookieNames.includes(SESSION_COOKIE_NAME)) {
    candidateCookieNames.push(SESSION_COOKIE_NAME);
  }
  if (!options?.strictPreferredOnly) {
    for (const role of ALL_ROLE_ORDER) {
      const name = ROLE_COOKIE_NAMES[role];
      if (!candidateCookieNames.includes(name)) {
        candidateCookieNames.push(name);
      }
    }
  }

  for (const cookieName of candidateCookieNames) {
    const token = cookieStore.get(cookieName)?.value;
    if (!token) continue;
    const verified = await verifySessionToken(token);
    if (verified) {
      return verified;
    }
  }
  return null;
}

export async function getAuthenticatedUser(
  options?: AuthSessionOptions
): Promise<SessionPayload | null> {
  const session = await getSessionFromCookies(options);
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      clinicId: true,
      doctorId: true,
      patientId: true,
      isActive: true,
      doctor: { select: { isActive: true } },
    },
  });

  if (!user || !user.isActive) {
    return null;
  }
  if (user.role === "DOCTOR" && user.doctor && !user.doctor.isActive) {
    return null;
  }

  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role as Role,
    clinicId: user.clinicId,
    doctorId: user.doctorId,
    patientId: user.patientId,
  };
}

export type AuthCheckResult =
  | { ok: true; user: SessionPayload }
  | { ok: false; response: NextResponse };

export async function requireAuth(allowedRoles?: Role[]): Promise<AuthCheckResult> {
  const user = await getAuthenticatedUser(
    allowedRoles && allowedRoles.length > 0 ? { preferredRoles: allowedRoles } : undefined
  );
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Authentication required. Please sign in." },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Access denied. Required role: ${allowedRoles.join(" or ")}.` },
        { status: 403 }
      ),
    };
  }

  return { ok: true, user };
}

export async function blockRoles(
  blockedRoles: Role[],
  message = "This endpoint is not available for your portal role."
): Promise<{ user: SessionPayload | null; response: NextResponse | null }> {
  const user = await getAuthenticatedUser();
  if (user && blockedRoles.includes(user.role)) {
    return {
      user,
      response: NextResponse.json({ error: message }, { status: 403 }),
    };
  }
  return { user, response: null };
}
