import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import {
  isBookingCodeUniqueError,
  isRescheduledFromUniqueError,
  matchesBookingVerification,
  normalizePhone,
} from "@backend/services/appointments";
import {
  addDays,
  formatDisplayTime,
  formatLocalDate,
  generateTimeSlots,
  getDayOfWeek,
  intervalsOverlap,
  isValidLocalDate,
  isValidTime24,
} from "@shared/date-utils";
import {
  checkRateLimit,
  clearRateLimit,
  recordRateLimitFailure,
} from "@backend/services/rate-limit";
import { isSmtpConfigured } from "@backend/services/mailer";
import { classifyDueReminderWindow } from "@backend/services/reminders";
import { SESSION_COOKIE_NAME, signSessionToken, verifySessionToken } from "@backend/services/session";
import { canRescheduleAppointment, ROLES } from "@shared/types";
import {
  isValidCsvPhone,
  isValidDateOfBirth,
  isValidPasswordInput,
  isValidPersonName,
  isValidPhoneDigits,
  isValidSpecialtyName,
  sanitizePersonNameInput,
  sanitizePhoneInput,
  sanitizeSpecialtyInput,
} from "@shared/validation";
import { proxy } from "@backend/middleware/proxy";

describe("Core Utilities & Session Security", () => {
  it("generates accurate 20m and 30m shift slots while respecting midday break", () => {
    const slots20 = generateTimeSlots("08:00", "16:40", 20);
    expect(slots20[0]).toEqual({ startTime: "08:00", endTime: "08:20" });
    expect(slots20[slots20.length - 1]).toEqual({
      startTime: "16:20",
      endTime: "16:40",
    });
    expect(slots20.some((s) => s.startTime === "12:40")).toBe(false);
    expect(slots20.some((s) => s.startTime === "13:00")).toBe(false);
    expect(slots20.some((s) => s.startTime === "13:20")).toBe(true);

    const slots30 = generateTimeSlots("09:00", "12:00", 30);
    expect(slots30).toHaveLength(6);
    expect(formatDisplayTime("09:00")).toBe("9:00 AM");
    expect(formatDisplayTime("14:30")).toBe("2:30 PM");
  });

  it("handles local dates and phone normalization consistently", () => {
    const base = new Date(2026, 10, 29); // Nov 29, 2026 (Sunday = 0)
    expect(formatLocalDate(base)).toBe("2026-11-29");
    expect(getDayOfWeek("2026-11-29")).toBe(0);
    expect(formatLocalDate(addDays(base, 2))).toBe("2026-12-01");
    expect(normalizePhone("(555) 401-1001")).toBe("5554011001");
  });

  it("signs and verifies JWT session payloads and rejects tampered tokens", async () => {
    const token = await signSessionToken({
      userId: "user-123",
      email: "admin@clinicchain.local",
      name: "Dr. Rebecca Shaw",
      role: ROLES.ADMIN,
      clinicId: null,
      doctorId: null,
      patientId: null,
    });

    const verified = await verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.userId).toBe("user-123");
    expect(verified?.role).toBe(ROLES.ADMIN);

    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(await verifySessionToken(tampered)).toBeNull();
  });

  it("validates strict calendar dates/times and booking verification matching", () => {
    expect(isValidLocalDate("2026-11-30")).toBe(true);
    expect(isValidLocalDate("2026-02-31")).toBe(false);
    expect(isValidLocalDate("2026-13-01")).toBe(false);
    expect(isValidTime24("09:20")).toBe(true);
    expect(isValidTime24("24:00")).toBe(false);
    expect(isValidTime24("12:60")).toBe(false);

    const sample = {
      bookingCode: "BK-ABC123",
      patient: { email: "Sara@Clinic.Local", phone: "(555) 401-1001" },
    };
    expect(
      matchesBookingVerification(sample, {
        bookingCode: "bk-abc123",
        contact: "5554011001",
      })
    ).toBe(true);
    expect(
      matchesBookingVerification(sample, {
        bookingCode: "BK-ABC123",
        contact: "sara@clinic.local",
      })
    ).toBe(true);
    expect(
      matchesBookingVerification(sample, {
        bookingCode: "BK-WRONG1",
        contact: "5554011001",
      })
    ).toBe(false);
  });

  it("detects overlapping time intervals without false positives on adjacent slots", () => {
    expect(intervalsOverlap("09:00", "09:20", "09:20", "09:40")).toBe(false);
    expect(intervalsOverlap("09:20", "09:40", "09:00", "09:20")).toBe(false);
    expect(intervalsOverlap("09:00", "09:30", "09:20", "09:40")).toBe(true);
    expect(intervalsOverlap("09:10", "09:30", "09:00", "09:20")).toBe(true);
    expect(intervalsOverlap("09:00", "10:00", "09:20", "09:40")).toBe(true);
  });

  it("distinguishes bookingCode unique errors and enforces failure rate limits", () => {
    expect(
      isBookingCodeUniqueError({
        code: "P2002",
        meta: { target: ["bookingCode"] },
      })
    ).toBe(true);
    expect(
      isBookingCodeUniqueError({
        code: "P2002",
        message: "UNIQUE constraint failed: idx_active_doctor_slot",
      })
    ).toBe(false);

    const key = "unit-test:login";
    clearRateLimit(key);
    expect(checkRateLimit(key, 3).allowed).toBe(true);
    recordRateLimitFailure(key, 60_000);
    recordRateLimitFailure(key, 60_000);
    recordRateLimitFailure(key, 60_000);
    expect(checkRateLimit(key, 3).allowed).toBe(false);
    clearRateLimit(key);
    expect(checkRateLimit(key, 3).allowed).toBe(true);
  });

  it("classifies 2H and 24H automated reminder windows and detects optional SMTP", () => {
    const now = new Date(2026, 11, 16, 10, 0, 0);
    expect(classifyDueReminderWindow("2026-12-16", "11:30", now)).toBe("2H");
    expect(classifyDueReminderWindow("2026-12-17", "09:00", now)).toBe("24H");
    expect(classifyDueReminderWindow("2026-12-20", "09:00", now)).toBeNull();
    expect(classifyDueReminderWindow("2026-12-16", "09:00", now)).toBeNull();
    expect(typeof isSmtpConfigured()).toBe("boolean");
  });

  it("enforces single-reschedule eligibility and detects rescheduledFromId unique errors", () => {
    expect(canRescheduleAppointment({ status: "BOOKED", rescheduleCount: 0, rescheduledFromId: null })).toBe(true);
    expect(canRescheduleAppointment({ status: "CHECKED_IN", rescheduleCount: 0 })).toBe(true);
    expect(canRescheduleAppointment({ status: "BOOKED", rescheduleCount: 1 })).toBe(false);
    expect(canRescheduleAppointment({ status: "BOOKED", rescheduleCount: 0, rescheduledFromId: "appt_parent" })).toBe(false);
    expect(canRescheduleAppointment({ status: "COMPLETED", rescheduleCount: 0 })).toBe(false);
    expect(canRescheduleAppointment({ status: "RESCHEDULED", rescheduleCount: 0 })).toBe(false);

    expect(
      isRescheduledFromUniqueError({
        code: "P2002",
        meta: { target: ["rescheduledFromId"] },
      })
    ).toBe(true);
    expect(
      isRescheduledFromUniqueError({
        code: "P2002",
        message: "UNIQUE constraint failed: Appointment.rescheduledFromId",
      })
    ).toBe(true);
  });

  it("enforces strict person name, digits-only phone, DOB range, and password rules", () => {
    expect(sanitizePersonNameInput("Sara123 Jenkins@#")).toBe("Sara Jenkins");
    expect(sanitizePhoneInput("(555) abc-401-2233")).toBe("5554012233");
    expect(sanitizeSpecialtyInput("Cardiology 2!")).toBe("Cardiology ");

    expect(isValidPersonName("Sara Jenkins")).toBe(true);
    expect(isValidPersonName("Dr. Tariq Al-Mansoor")).toBe(true);
    expect(isValidPersonName("Sean O'Connor")).toBe(true);
    expect(isValidPersonName("Sara123")).toBe(false);
    expect(isValidPersonName("123456")).toBe(false);
    expect(isValidPersonName("A")).toBe(false);

    expect(isValidPhoneDigits("5554011001")).toBe(true);
    expect(isValidPhoneDigits("919876543210")).toBe(true);
    expect(isValidPhoneDigits("123456789")).toBe(false);
    expect(isValidPhoneDigits("(555) 401-1001")).toBe(false);
    expect(isValidPhoneDigits("555abc1001")).toBe(false);

    expect(isValidCsvPhone("(555) 606-7070")).toBe(true);
    expect(isValidCsvPhone("555-CALL-NOW")).toBe(false);

    expect(isValidSpecialtyName("General Practice")).toBe(true);
    expect(isValidSpecialtyName("Orthopedics 2")).toBe(false);

    expect(isValidDateOfBirth("1992-03-14")).toBe(true);
    expect(isValidDateOfBirth("2099-01-01")).toBe(false);
    expect(isValidDateOfBirth("1850-01-01")).toBe(false);

    expect(isValidPasswordInput("Patient!2026")).toBe(true);
    expect(isValidPasswordInput("        ")).toBe(false);
  });
});

function buildRequest(path: string, token?: string) {
  const req = new NextRequest(new URL(path, "http://localhost:3002"));
  if (token) {
    req.cookies.set(SESSION_COOKIE_NAME, token);
  }
  return req;
}

describe("Portal Separation & Proxy Routing", () => {
  it("redirects unauthenticated visitors to portal-appropriate login pages", async () => {
    for (const staffPath of ["/admin", "/admin/staff", "/desk", "/doctor"]) {
      const res = await proxy(buildRequest(staffPath));
      expect(res.status).toBe(307);
      const loc = new URL(res.headers.get("location")!);
      expect(loc.pathname).toBe("/staff/login");
      expect(loc.searchParams.get("next")).toBe(staffPath);
    }

    const staffRootRes = await proxy(buildRequest("/staff"));
    expect(staffRootRes.status).toBe(307);
    expect(new URL(staffRootRes.headers.get("location")!).pathname).toBe("/staff/login");

    const myApptsRes = await proxy(buildRequest("/my-appointments"));
    expect(myApptsRes.status).toBe(307);
    const myApptsLoc = new URL(myApptsRes.headers.get("location")!);
    expect(myApptsLoc.pathname).toBe("/login");
    expect(myApptsLoc.searchParams.get("next")).toBe("/my-appointments");

    for (const bookPath of ["/book", "/book?clinicId=IL-1"]) {
      const res = await proxy(buildRequest(bookPath));
      expect(res.status).toBe(307);
      const loc = new URL(res.headers.get("location")!);
      expect(loc.pathname).toBe("/login");
      expect(loc.searchParams.get("next")).toBe(bookPath);
    }

    for (const openPath of ["/", "/manage", "/login", "/register", "/staff/login"]) {
      const res = await proxy(buildRequest(openPath));
      expect(res.status).toBe(200);
      expect(res.headers.get("location")).toBeNull();
    }
  });

  it("isolates PATIENT sessions strictly to the Patient Portal", async () => {
    const patientToken = await signSessionToken({
      userId: "user-pat-1",
      email: "pat@example.com",
      name: "Pat Example",
      role: ROLES.PATIENT,
      clinicId: null,
      doctorId: null,
      patientId: "pat-1",
    });

    for (const blockedPath of [
      "/staff",
      "/staff/login",
      "/admin",
      "/desk",
      "/doctor",
      "/login",
      "/register",
    ]) {
      const res = await proxy(buildRequest(blockedPath, patientToken));
      expect(res.status).toBe(307);
      expect(new URL(res.headers.get("location")!).pathname).toBe("/my-appointments");
    }

    for (const allowedPath of ["/", "/book", "/manage", "/my-appointments", "/profile"]) {
      const res = await proxy(buildRequest(allowedPath, patientToken));
      expect(res.status).toBe(200);
    }
  });

  it("redirects unauthenticated /profile visitors to /login?next=/profile", async () => {
    const res = await proxy(buildRequest("/profile"));
    expect(res.status).toBe(307);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("next")).toBe("/profile");
  });

  it("isolates ADMIN, FRONT_DESK, and DOCTOR sessions away from the Patient Portal", async () => {
    const staffFixtures = [
      {
        role: ROLES.ADMIN,
        home: "/admin",
        blocked: ["/", "/book", "/manage", "/my-appointments", "/login", "/register", "/staff", "/staff/login", "/doctor"],
      },
      {
        role: ROLES.FRONT_DESK,
        home: "/desk",
        blocked: ["/", "/book", "/manage", "/my-appointments", "/login", "/register", "/staff", "/staff/login", "/admin", "/doctor"],
      },
      {
        role: ROLES.DOCTOR,
        home: "/doctor",
        blocked: ["/", "/book", "/manage", "/my-appointments", "/login", "/register", "/staff", "/staff/login", "/admin", "/desk"],
      },
    ];

    for (const fixture of staffFixtures) {
      const token = await signSessionToken({
        userId: `user-${fixture.role}`,
        email: `${fixture.role.toLowerCase()}@meridian.clinic`,
        name: fixture.role,
        role: fixture.role,
        clinicId: fixture.role === ROLES.ADMIN ? null : "clinic-1",
        doctorId: fixture.role === ROLES.DOCTOR ? "doc-1" : null,
        patientId: null,
      });

      for (const path of fixture.blocked) {
        const res = await proxy(buildRequest(path, token));
        expect(res.status).toBe(307);
        expect(new URL(res.headers.get("location")!).pathname).toBe(fixture.home);
      }

      const homeRes = await proxy(buildRequest(fixture.home, token));
      expect(homeRes.status).toBe(200);
    }
  });
});
