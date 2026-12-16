import { SignJWT, jwtVerify } from "jose";
import { ROLES, type Role, type SessionPayload } from "@shared/types";

export const SESSION_COOKIE_NAME = "clinic_session";
export const ROLE_COOKIE_NAMES: Record<Role, string> = {
  [ROLES.ADMIN]: "clinic_session_admin",
  [ROLES.FRONT_DESK]: "clinic_session_desk",
  [ROLES.DOCTOR]: "clinic_session_doctor",
  [ROLES.PATIENT]: "clinic_session_patient",
};

export const ALL_ROLE_ORDER: Role[] = [
  ROLES.ADMIN,
  ROLES.FRONT_DESK,
  ROLES.DOCTOR,
  ROLES.PATIENT,
];

export const ALL_SESSION_COOKIE_NAMES: string[] = [
  ROLE_COOKIE_NAMES[ROLES.ADMIN],
  ROLE_COOKIE_NAMES[ROLES.FRONT_DESK],
  ROLE_COOKIE_NAMES[ROLES.DOCTOR],
  ROLE_COOKIE_NAMES[ROLES.PATIENT],
  SESSION_COOKIE_NAME,
];

export const SESSION_DURATION_SECONDS = 60 * 60 * 12; // 12 hours

export function getCookieNameForRole(role: Role): string {
  return ROLE_COOKIE_NAMES[role] ?? SESSION_COOKIE_NAME;
}

export function inferPortalRolesFromPath(pathname: string): Role[] | null {
  if (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/api/admin" ||
    pathname.startsWith("/api/admin/")
  ) {
    return [ROLES.ADMIN];
  }
  if (
    pathname === "/desk" ||
    pathname.startsWith("/desk/") ||
    pathname === "/api/desk" ||
    pathname.startsWith("/api/desk/")
  ) {
    return [ROLES.FRONT_DESK, ROLES.ADMIN];
  }
  if (
    pathname === "/doctor" ||
    pathname.startsWith("/doctor/") ||
    pathname === "/api/doctor" ||
    pathname.startsWith("/api/doctor/")
  ) {
    return [ROLES.DOCTOR];
  }
  if (
    pathname === "/" ||
    pathname === "/book" ||
    pathname.startsWith("/book/") ||
    pathname === "/my-appointments" ||
    pathname.startsWith("/my-appointments/") ||
    pathname === "/profile" ||
    pathname.startsWith("/profile/") ||
    pathname === "/api/patient" ||
    pathname.startsWith("/api/patient/") ||
    pathname === "/manage" ||
    pathname.startsWith("/manage/") ||
    pathname === "/login" ||
    pathname === "/register"
  ) {
    return [ROLES.PATIENT];
  }
  return null;
}

function getJwtSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "AUTH_SECRET environment variable must be at least 32 characters in production."
      );
    }
    return new TextEncoder().encode("dev-only-fallback-secret-change-in-env-32chars");
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({
    email: payload.email,
    name: payload.name,
    role: payload.role,
    clinicId: payload.clinicId,
    doctorId: payload.doctorId,
    patientId: payload.patientId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DURATION_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    if (!payload.sub || typeof payload.email !== "string" || typeof payload.role !== "string") {
      return null;
    }
    return {
      userId: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : payload.email,
      role: payload.role as Role,
      clinicId: typeof payload.clinicId === "string" ? payload.clinicId : null,
      doctorId: typeof payload.doctorId === "string" ? payload.doctorId : null,
      patientId: typeof payload.patientId === "string" ? payload.patientId : null,
    };
  } catch {
    return null;
  }
}
