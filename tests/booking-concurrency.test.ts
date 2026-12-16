import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@backend/services/db";
import { addDays, formatLocalDate } from "@shared/date-utils";
import { getAvailableSlots } from "@backend/services/slots";

const PORT = 3102;
const BASE = `http://127.0.0.1:${PORT}`;

let serverProc: ChildProcess | null = null;
const serverLogs: string[] = [];
const createdAppointmentIds: string[] = [];
const testEmails = [
  "vitest.concurrent1@example.local",
  "vitest.concurrent2@example.local",
  "vitest.reschedule.guard@example.local",
  "vitest.register.guard@example.local",
];

async function getPatientCookie(email: string, fullName: string, phone: string) {
  const password = "Password!2026";
  let res = await fetch(`${BASE}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fullName, email, phone, password }),
  });
  if (res.status === 409) {
    res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, portal: "PATIENT" }),
    });
  }
  expect([200, 201]).toContain(res.status);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function getStaffCookie() {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "admin@clinicchain.local",
      password: "Admin!2026",
      portal: "STAFF",
    }),
  });
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

async function waitForServer(timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/clinics`);
      if (res.status === 200) return;
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server timed out on port ${PORT}. Logs:\n${serverLogs.join("")}`);
}

describe("Booking Engine & Anti-Double-Booking Concurrency", () => {
  beforeAll(async () => {
    const nextBin = path.resolve(process.cwd(), "node_modules/next/dist/bin/next");
    serverProc = spawn(
      process.execPath,
      [nextBin, "dev", "--webpack", "-H", "127.0.0.1", "-p", String(PORT)],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    serverProc.stdout?.on("data", (d) => serverLogs.push(d.toString()));
    serverProc.stderr?.on("data", (d) => serverLogs.push(d.toString()));
    await waitForServer();
  });

  afterAll(async () => {
    const testPatients = await prisma.patient.findMany({
      where: { email: { in: testEmails } },
      select: { id: true },
    });
    const testPatientIds = testPatients.map((p) => p.id);

    if (createdAppointmentIds.length > 0 || testPatientIds.length > 0) {
      await prisma.reminderLog.deleteMany({
        where: {
          OR: [
            { appointmentId: { in: createdAppointmentIds } },
            { appointment: { patientId: { in: testPatientIds } } },
          ],
        },
      });
      await prisma.appointment.deleteMany({
        where: {
          OR: [
            { id: { in: createdAppointmentIds } },
            { patientId: { in: testPatientIds } },
          ],
        },
      });
    }
    await prisma.user.deleteMany({
      where: { email: { in: testEmails } },
    });
    await prisma.patient.deleteMany({
      where: { email: { in: testEmails } },
    });
    await prisma.$disconnect();

    serverProc?.stdout?.destroy();
    serverProc?.stderr?.destroy();
    if (serverProc?.pid) {
      try {
        execFileSync("taskkill", ["/pid", String(serverProc.pid), "/f", "/t"], {
          stdio: "ignore",
        });
      } catch {
        // already stopped
      }
    }
  });

  it("prevents double-booking under simultaneous POST /api/appointments requests (1x 201, 1x 409)", async () => {
    const targetDate = formatLocalDate(addDays(new Date(), 12));
    const doctors = await getAvailableSlots({ date: targetDate });
    const targetDoc = doctors.find((d) => d.availableSlots.length >= 2);
    expect(targetDoc).toBeDefined();

    const slot = targetDoc!.availableSlots[0];
    const secondSlot = targetDoc!.availableSlots[1];

    const [cookieA, cookieB] = await Promise.all([
      getPatientCookie(testEmails[0], "Concurrent Patient A", "5559990001"),
      getPatientCookie(testEmails[1], "Concurrent Patient B", "5559990002"),
    ]);

    const bodyA = {
      clinicId: targetDoc!.clinicId,
      doctorId: targetDoc!.doctorId,
      appointmentDate: targetDate,
      startTime: slot.startTime,
      reason: "Concurrent race test A",
    };

    const bodyB = {
      clinicId: targetDoc!.clinicId,
      doctorId: targetDoc!.doctorId,
      appointmentDate: targetDate,
      startTime: slot.startTime,
      reason: "Concurrent race test B",
    };

    // Fire both requests at the exact same instant
    const [resA, resB] = await Promise.all([
      fetch(`${BASE}/api/appointments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieA },
        body: JSON.stringify(bodyA),
      }),
      fetch(`${BASE}/api/appointments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: cookieB },
        body: JSON.stringify(bodyB),
      }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const jsonA = await resA.json();
    const jsonB = await resB.json();
    const winner = resA.status === 201 ? jsonA : jsonB;
    const loser = resA.status === 409 ? jsonA : jsonB;

    expect(winner.appointment.bookingCode).toMatch(/^BK-/);
    expect(loser.error).toBeTruthy();
    expect(Array.isArray(loser.alternatives)).toBe(true);

    createdAppointmentIds.push(winner.appointment.id);

    // Verify DB has strictly 1 active booking for this doctor/date/time
    const activeCount = await prisma.appointment.count({
      where: {
        doctorId: targetDoc!.doctorId,
        appointmentDate: targetDate,
        startTime: slot.startTime,
        status: { notIn: ["CANCELLED", "RESCHEDULED"] },
      },
    });
    expect(activeCount).toBe(1);

    // Test lookup + attendance confirm + reschedule frees original slot
    const lookupRes = await fetch(`${BASE}/api/appointments/lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        bookingCode: winner.appointment.bookingCode,
        contact: winner.appointment.patient.phone,
      }),
    });
    expect(lookupRes.status).toBe(200);

    const confirmRes = await fetch(
      `${BASE}/api/appointments/${winner.appointment.id}/confirm`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingCode: winner.appointment.bookingCode,
          contact: winner.appointment.patient.phone,
        }),
      }
    );
    expect(confirmRes.status).toBe(200);
    const confirmJson = await confirmRes.json();
    expect(confirmJson.appointment.reminderStatus).toBe("CONFIRMED");

    const reschedRes = await fetch(
      `${BASE}/api/appointments/${winner.appointment.id}/reschedule`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicId: targetDoc!.clinicId,
          doctorId: targetDoc!.doctorId,
          appointmentDate: targetDate,
          startTime: secondSlot.startTime,
          bookingCode: winner.appointment.bookingCode,
          contact: winner.appointment.patient.phone,
        }),
      }
    );
    expect(reschedRes.status).toBe(200);
    const reschedJson = await reschedRes.json();
    createdAppointmentIds.push(reschedJson.appointment.id);
    expect(reschedJson.appointment.rescheduleCount).toBe(1);
    expect(reschedJson.appointment.rescheduledFromId).toBe(winner.appointment.id);

    // Attempting a second reschedule of the same booking must be blocked (max 1 reschedule)
    const secondReschedRes = await fetch(
      `${BASE}/api/appointments/${reschedJson.appointment.id}/reschedule`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicId: targetDoc!.clinicId,
          doctorId: targetDoc!.doctorId,
          appointmentDate: targetDate,
          startTime: slot.startTime,
          bookingCode: reschedJson.appointment.bookingCode,
          contact: winner.appointment.patient.phone,
        }),
      }
    );
    expect(secondReschedRes.status).toBe(400);
    const secondReschedJson = await secondReschedRes.json();
    expect(secondReschedJson.error).toContain("already been rescheduled once");

    // Cancel rescheduled appointment and verify slot is immediately released
    const cancelRes = await fetch(
      `${BASE}/api/appointments/${reschedJson.appointment.id}/cancel`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingCode: reschedJson.appointment.bookingCode,
          contact: reschedJson.appointment.patient.phone,
          reason: "Cleanup after test",
        }),
      }
    );
    expect(cancelRes.status).toBe(200);
  });

  it("prevents concurrent double-reschedule of the same booking and protects patient contact info", async () => {
    const targetDate = formatLocalDate(addDays(new Date(), 13));
    const doctors = await getAvailableSlots({ date: targetDate });
    const targetDoc = doctors.find((d) => d.availableSlots.length >= 4);
    expect(targetDoc).toBeDefined();

    const staffCookie = await getStaffCookie();

    // 0. Reject unauthenticated POST /api/appointments with 401
    const unauthPostRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        clinicId: targetDoc!.clinicId,
        doctorId: targetDoc!.doctorId,
        appointmentDate: targetDate,
        startTime: targetDoc!.availableSlots[0].startTime,
        patient: {
          fullName: "Unauthenticated Guest",
          phone: "5551112233",
          email: testEmails[0],
        },
      }),
    });
    expect(unauthPostRes.status).toBe(401);

    // 1. Reject invalid calendar date
    const invalidDateRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: staffCookie },
      body: JSON.stringify({
        clinicId: targetDoc!.clinicId,
        doctorId: targetDoc!.doctorId,
        appointmentDate: "2026-02-31",
        startTime: targetDoc!.availableSlots[0].startTime,
        patient: {
          fullName: "Invalid Date Patient",
          phone: "5551112233",
          email: testEmails[0],
        },
      }),
    });
    expect(invalidDateRes.status).toBe(400);

    // 2. Create a valid booking via staff, then test email reuse guard
    const createRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: staffCookie },
      body: JSON.stringify({
        clinicId: targetDoc!.clinicId,
        doctorId: targetDoc!.doctorId,
        appointmentDate: targetDate,
        startTime: targetDoc!.availableSlots[0].startTime,
        source: "WALK_IN",
        reason: "Double-reschedule race test",
        patient: {
          fullName: "Original Guest Name",
          phone: "5559991111",
          email: testEmails[2],
        },
      }),
    });
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    createdAppointmentIds.push(createdJson.appointment.id);

    // Rebooking with same email must NOT overwrite existing patient's name/phone
    const guestReuseRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: staffCookie },
      body: JSON.stringify({
        clinicId: targetDoc!.clinicId,
        doctorId: targetDoc!.doctorId,
        appointmentDate: targetDate,
        startTime: targetDoc!.availableSlots[3].startTime,
        source: "PHONE",
        reason: "Email reuse guard test",
        patient: {
          fullName: "Attempted Spoof Name",
          phone: "5550000000",
          email: testEmails[2],
        },
      }),
    });
    expect(guestReuseRes.status).toBe(201);
    const guestReuseJson = await guestReuseRes.json();
    createdAppointmentIds.push(guestReuseJson.appointment.id);
    expect(guestReuseJson.appointment.patient.fullName).toBe("Original Guest Name");
    expect(guestReuseJson.appointment.patient.phone).toBe("5559991111");

    // 3. Fire two concurrent reschedules for the SAME appointment ID to two different open slots
    const [r1, r2] = await Promise.all([
      fetch(`${BASE}/api/appointments/${createdJson.appointment.id}/reschedule`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicId: targetDoc!.clinicId,
          doctorId: targetDoc!.doctorId,
          appointmentDate: targetDate,
          startTime: targetDoc!.availableSlots[1].startTime,
          bookingCode: createdJson.appointment.bookingCode,
          contact: "5559991111",
        }),
      }),
      fetch(`${BASE}/api/appointments/${createdJson.appointment.id}/reschedule`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicId: targetDoc!.clinicId,
          doctorId: targetDoc!.doctorId,
          appointmentDate: targetDate,
          startTime: targetDoc!.availableSlots[2].startTime,
          bookingCode: createdJson.appointment.bookingCode,
          contact: "5559991111",
        }),
      }),
    ]);

    const winnerRes = r1.status === 200 ? r1 : r2;
    const loserRes = r1.status === 200 ? r2 : r1;
    expect(winnerRes.status).toBe(200);
    expect([400, 409]).toContain(loserRes.status);
    const winnerBody = await winnerRes.json();
    createdAppointmentIds.push(winnerBody.appointment.id);

    const activeForPatientOnDate = await prisma.appointment.count({
      where: {
        patientId: createdJson.appointment.patientId,
        appointmentDate: targetDate,
        status: { notIn: ["CANCELLED", "RESCHEDULED"] },
      },
    });
    expect(activeForPatientOnDate).toBe(2);
  });

  it("blocks overlapping off-grid bookings and requires phone verification when linking patient profiles", async () => {
    const targetDate = formatLocalDate(addDays(new Date(), 14));
    const doctors = await getAvailableSlots({ date: targetDate });
    const targetDoc = doctors.find(
      (d) =>
        d.slotDurationMin === 20 &&
        d.availableSlots.some(
          (s, idx) =>
            idx + 1 < d.availableSlots.length &&
            d.availableSlots[idx + 1].startTime === s.endTime
        )
    );
    expect(targetDoc).toBeDefined();

    const pairIdx = targetDoc!.availableSlots.findIndex(
      (s, idx) =>
        idx + 1 < targetDoc!.availableSlots.length &&
        targetDoc!.availableSlots[idx + 1].startTime === s.endTime
    );
    const slot0 = targetDoc!.availableSlots[pairIdx];
    const slot1 = targetDoc!.availableSlots[pairIdx + 1];
    const [h, m] = slot0.startTime.split(":").map(Number);
    const startMin = h * 60 + m + 10;
    const offGridStart = `${String(Math.floor(startMin / 60)).padStart(2, "0")}:${String(
      startMin % 60
    ).padStart(2, "0")}`;
    const endMin = startMin + 20;
    const offGridEnd = `${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(
      endMin % 60
    ).padStart(2, "0")}`;

    const patient = await prisma.patient.create({
      data: {
        fullName: "Guard Patient",
        phone: "(555) 333-4455",
        email: testEmails[3],
        source: "IMPORTED",
      },
    });

    const offGridAppt = await prisma.appointment.create({
      data: {
        bookingCode: `BK-OVL${Date.now().toString().slice(-3)}`,
        clinicId: targetDoc!.clinicId,
        doctorId: targetDoc!.doctorId,
        patientId: patient.id,
        appointmentDate: targetDate,
        startTime: offGridStart,
        endTime: offGridEnd,
        status: "BOOKED",
        source: "PHONE",
        reason: "Off-grid overlap test",
      },
    });
    createdAppointmentIds.push(offGridAppt.id);

    // 1. Both slot0 and slot1 must be excluded from availability and rejected with 409
    const refreshed = await getAvailableSlots({
      date: targetDate,
      doctorId: targetDoc!.doctorId,
    });
    const openStarts = refreshed[0]?.availableSlots.map((s) => s.startTime) ?? [];
    expect(openStarts).not.toContain(slot0.startTime);
    expect(openStarts).not.toContain(slot1.startTime);

    const overlapCookie = await getPatientCookie(
      testEmails[0],
      "Concurrent Patient A",
      "5559990001"
    );
    const overlapRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: overlapCookie },
      body: JSON.stringify({
        clinicId: targetDoc!.clinicId,
        doctorId: targetDoc!.doctorId,
        appointmentDate: targetDate,
        startTime: slot0.startTime,
      }),
    });
    expect(overlapRes.status).toBe(409);

    // 2. Reject invalid registration formats (numbers in name, non-digits in phone, future DOB, blank password)
    const badNameReg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Guard Patient 123",
        email: "invalid.reg.test@example.local",
        phone: "5553334455",
        password: "Password!2026",
      }),
    });
    expect(badNameReg.status).toBe(400);

    const badPhoneReg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Valid Name",
        email: "invalid.reg.test@example.local",
        phone: "555-abc-4455",
        password: "Password!2026",
      }),
    });
    expect(badPhoneReg.status).toBe(400);

    const badDobReg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Valid Name",
        email: "invalid.reg.test@example.local",
        phone: "5553334455",
        dateOfBirth: "2099-01-01",
        password: "Password!2026",
      }),
    });
    expect(badDobReg.status).toBe(400);

    const blankPassReg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Valid Name",
        email: "invalid.reg.test@example.local",
        phone: "5553334455",
        password: "        ",
      }),
    });
    expect(blankPassReg.status).toBe(400);

    // 3. Registering with existing unlinked patient email + WRONG phone must fail with 409
    const wrongPhoneReg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Attacker",
        email: testEmails[3],
        phone: "5550009999",
        password: "Password!2026",
      }),
    });
    expect(wrongPhoneReg.status).toBe(409);

    // 3. Registering with matching phone links cleanly with 201
    const validPhoneReg = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Guard Patient",
        email: testEmails[3],
        phone: "5553334455",
        password: "Password!2026",
      }),
    });
    expect(validPhoneReg.status).toBe(201);
  });

  it("gates /book behind patient login while allowing /manage publicly (HTTP 200)", async () => {
    const patientCookie = await getPatientCookie(
      testEmails[0],
      "Concurrent Patient A",
      "5559990001"
    );
    const [unauthBookRes, authBookRes, manageRes] = await Promise.all([
      fetch(`${BASE}/book`, { redirect: "manual" }),
      fetch(`${BASE}/book`, { headers: { cookie: patientCookie }, redirect: "manual" }),
      fetch(`${BASE}/manage`),
    ]);
    expect(unauthBookRes.status).toBe(307);
    expect(unauthBookRes.headers.get("location")).toContain("/login?next=%2Fbook");
    expect(authBookRes.status).toBe(200);
    expect(manageRes.status).toBe(200);

    // Patient profile GET and PATCH (rejects invalid phone/name and saves clean digits)
    const profGet = await fetch(`${BASE}/api/patient/profile`, {
      headers: { cookie: patientCookie },
    });
    expect(profGet.status).toBe(200);
    const badProfPatch = await fetch(`${BASE}/api/patient/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: patientCookie },
      body: JSON.stringify({
        fullName: "Patient 99",
        phone: "5559990001",
      }),
    });
    expect(badProfPatch.status).toBe(400);

    const profPatch = await fetch(`${BASE}/api/patient/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", cookie: patientCookie },
      body: JSON.stringify({
        fullName: "Concurrent Patient A",
        phone: "5559990001",
        dateOfBirth: "1992-03-14",
      }),
    });
    expect(profPatch.status).toBe(200);
    const profJson = await profPatch.json();
    expect(profJson.patient.dateOfBirth).toBe("1992-03-14");
  });
});
