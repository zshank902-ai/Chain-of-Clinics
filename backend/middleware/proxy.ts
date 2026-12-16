import { NextRequest, NextResponse } from "next/server";
import {
  ALL_ROLE_ORDER,
  inferPortalRolesFromPath,
  ROLE_COOKIE_NAMES,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@backend/services/session";
import { ROLE_HOME_PATH, ROLES, type Role, type SessionPayload } from "@shared/types";

const ROUTE_ROLE_RULES: Array<{
  prefix: string;
  allowedRoles: Role[];
  loginPath: string;
}> = [
  { prefix: "/admin", allowedRoles: [ROLES.ADMIN], loginPath: "/staff/login" },
  {
    prefix: "/desk",
    allowedRoles: [ROLES.FRONT_DESK, ROLES.ADMIN],
    loginPath: "/staff/login",
  },
  { prefix: "/doctor", allowedRoles: [ROLES.DOCTOR], loginPath: "/staff/login" },
  {
    prefix: "/book",
    allowedRoles: [ROLES.PATIENT],
    loginPath: "/login",
  },
  {
    prefix: "/my-appointments",
    allowedRoles: [ROLES.PATIENT],
    loginPath: "/login",
  },
  {
    prefix: "/profile",
    allowedRoles: [ROLES.PATIENT],
    loginPath: "/login",
  },
];

const PATIENT_PORTAL_PATHS = new Set(["/", "/manage"]);
const AUTH_ENTRY_PATHS = new Set(["/login", "/register", "/staff/login"]);

async function resolveProxySession(
  request: NextRequest,
  preferredRoles: Role[],
  strictPreferredOnly = false
): Promise<{
  session: SessionPayload | null;
  invalidCookieNames: string[];
}> {
  const referer = request.headers.get("referer");
  let orderedPreferred = preferredRoles;
  if (preferredRoles.length > 1 && referer) {
    try {
      const refRoles = inferPortalRolesFromPath(new URL(referer).pathname);
      if (refRoles && refRoles.length > 0) {
        const merged: Role[] = [];
        for (const r of refRoles) {
          if (preferredRoles.includes(r) && !merged.includes(r)) merged.push(r);
        }
        for (const r of preferredRoles) {
          if (!merged.includes(r)) merged.push(r);
        }
        orderedPreferred = merged;
      }
    } catch {
      // ignore invalid referer
    }
  }

  const candidateCookieNames: string[] = [];
  for (const role of orderedPreferred) {
    const name = ROLE_COOKIE_NAMES[role];
    if (name && !candidateCookieNames.includes(name)) {
      candidateCookieNames.push(name);
    }
  }
  if (!candidateCookieNames.includes(SESSION_COOKIE_NAME)) {
    candidateCookieNames.push(SESSION_COOKIE_NAME);
  }
  if (!strictPreferredOnly) {
    for (const role of ALL_ROLE_ORDER) {
      const name = ROLE_COOKIE_NAMES[role];
      if (!candidateCookieNames.includes(name)) {
        candidateCookieNames.push(name);
      }
    }
  }

  const invalidCookieNames: string[] = [];
  for (const cookieName of candidateCookieNames) {
    const token = request.cookies.get(cookieName)?.value;
    if (!token) continue;
    const session = await verifySessionToken(token);
    if (session) {
      return { session, invalidCookieNames };
    }
    invalidCookieNames.push(cookieName);
  }

  return { session: null, invalidCookieNames };
}

function clearInvalidCookies(response: NextResponse, cookieNames: string[]) {
  for (const name of cookieNames) {
    response.cookies.delete(name);
  }
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/staff" || pathname === "/staff/") {
    const { session, invalidCookieNames } = await resolveProxySession(
      request,
      [ROLES.ADMIN, ROLES.FRONT_DESK, ROLES.DOCTOR]
    );
    if (!session) {
      const response = NextResponse.redirect(new URL("/staff/login", request.url));
      clearInvalidCookies(response, invalidCookieNames);
      return response;
    }
    return NextResponse.redirect(
      new URL(ROLE_HOME_PATH[session.role] ?? "/", request.url)
    );
  }

  if (AUTH_ENTRY_PATHS.has(pathname)) {
    let preferredAuthRoles: Role[] = [];
    if (pathname === "/login" || pathname === "/register") {
      preferredAuthRoles = [ROLES.PATIENT];
    } else if (pathname === "/staff/login") {
      const nextParam = request.nextUrl.searchParams.get("next") ?? "";
      preferredAuthRoles = inferPortalRolesFromPath(nextParam) ?? [];
    }

    const { session, invalidCookieNames } = await resolveProxySession(
      request,
      preferredAuthRoles,
      true
    );
    if (session) {
      return NextResponse.redirect(
        new URL(ROLE_HOME_PATH[session.role] ?? "/", request.url)
      );
    }
    const response = NextResponse.next();
    clearInvalidCookies(response, invalidCookieNames);
    return response;
  }

  const isPatientPortal =
    PATIENT_PORTAL_PATHS.has(pathname) || pathname.startsWith("/manage/");

  if (isPatientPortal) {
    const { session, invalidCookieNames } = await resolveProxySession(request, [
      ROLES.PATIENT,
    ]);
    if (session && session.role !== ROLES.PATIENT) {
      return NextResponse.redirect(
        new URL(ROLE_HOME_PATH[session.role] ?? "/", request.url)
      );
    }
    const response = NextResponse.next();
    clearInvalidCookies(response, invalidCookieNames);
    return response;
  }

  const matchedRule = ROUTE_ROLE_RULES.find(
    (rule) => pathname === rule.prefix || pathname.startsWith(`${rule.prefix}/`)
  );

  if (!matchedRule) {
    return NextResponse.next();
  }

  const nextTarget = `${pathname}${request.nextUrl.search}`;
  const { session, invalidCookieNames } = await resolveProxySession(
    request,
    matchedRule.allowedRoles
  );

  if (!session) {
    const loginUrl = new URL(matchedRule.loginPath, request.url);
    loginUrl.searchParams.set("next", nextTarget);
    const response = NextResponse.redirect(loginUrl);
    clearInvalidCookies(response, invalidCookieNames);
    return response;
  }

  if (!matchedRule.allowedRoles.includes(session.role)) {
    const fallbackPath = ROLE_HOME_PATH[session.role] ?? "/";
    const redirectUrl = new URL(fallbackPath, request.url);
    redirectUrl.searchParams.set("notice", "unauthorized_route");
    return NextResponse.redirect(redirectUrl);
  }

  return NextResponse.next();
}
