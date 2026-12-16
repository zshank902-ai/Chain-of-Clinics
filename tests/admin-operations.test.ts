import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@backend/services/db";
import { addDays, formatLocalDate } from "@shared/date-utils";

const PORT = 3105;
const BASE = `http://127.0.0.1:${PORT}`;

let serverProc: ChildProcess | null = null;
const serverLogs: string[] = [];
const importedEmail = "vitest.imported.patient@example.local";
const createdBatchIds: string[] = [];
const createdAppointmentIds: string[] = [];
const testClinicCode = "VTEST";

function extractCookie(header: string | null): string {
  return header ? header.split(";")[0] : "";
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

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  return extractCookie(res.headers.get("set-cookie"));
}

describe("Admin Analytics, Reminders & CSV Import (/admin)", () => {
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
    if (createdAppointmentIds.length > 0) {
      await prisma.reminderLog.deleteMany({
        where: { appointmentId: { in: createdAppointmentIds } },
      });
      await prisma.appointment.deleteMany({
        where: { id: { in: createdAppointmentIds } },
      });
    }
    const importedPatient = await prisma.patient.findUnique({
      where: { email: importedEmail },
    });
    if (importedPatient) {
      await prisma.appointment.deleteMany({ where: { patientId: importedPatient.id } });
      await prisma.patient.delete({ where: { id: importedPatient.id } });
    }
    if (createdBatchIds.length > 0) {
      await prisma.importBatch.deleteMany({
        where: { id: { in: createdBatchIds } },
      });
    }
    await prisma.clinic.deleteMany({ where: { code: testClinicCode } });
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

  it("blocks non-admin roles from Admin APIs", async () => {
    const unauth = await fetch(`${BASE}/api/admin/analytics`);
    expect(unauth.status).toBe(401);

    const deskCookie = await login("desk.clinic1@clinicchain.local", "Desk!2026");
    const forbidden = await fetch(`${BASE}/api/admin/analytics`, {
      headers: { Cookie: deskCookie },
    });
    expect(forbidden.status).toBe(403);
  });

  it("renders all 4 Admin pages cleanly (HTTP 200)", async () => {
    const adminCookie = await login("admin@clinicchain.local", "Admin!2026");
    for (const route of ["/admin", "/admin/reminders", "/admin/import", "/admin/staff"]) {
      const res = await fetch(`${BASE}${route}`, {
        headers: { Cookie: adminCookie },
      });
      expect(res.status).toBe(200);
    }
  });

  it("computes live analytics, executes CSV import, and runs simulated reminders", async () => {
    const adminCookie = await login("admin@clinicchain.local", "Admin!2026");
    const deskCookie = await login("desk.clinic1@clinicchain.local", "Desk!2026");

    // 1. Live analytics check
    const analyticsBeforeRes = await fetch(`${BASE}/api/admin/analytics?range=60d`, {
      headers: { Cookie: adminCookie },
    });
    expect(analyticsBeforeRes.status).toBe(200);
    const beforeData = await analyticsBeforeRes.json();

    expect(beforeData.byClinic).toHaveLength(5);
    expect(beforeData.byDoctor).toHaveLength(22);
    expect(beforeData.heatmap).toHaveLength(7);
    expect(beforeData.kpis.doubleBookedSlots).toBe(0);
    expect(beforeData.kpis.overallNoShowRatePct).toBeGreaterThan(15);
    expect(beforeData.kpis.overallNoShowRatePct).toBeLessThan(22);
    expect(beforeData.reasonsBreakdown.length).toBeGreaterThan(0);

    // 3. CSV Patient Import + immediate Patient Search visibility
    const patImportRes = await fetch(`${BASE}/api/admin/import`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        type: "PATIENTS",
        fileName: "gate6_patients.csv",
        rows: [
          {
            fullName: "Vitest Imported Patient",
            phone: "(555) 606-7070",
            email: importedEmail,
            dateOfBirth: "1990-05-12",
          },
        ],
      }),
    });
    expect(patImportRes.status).toBe(201);
    const patBatch = await patImportRes.json();
    expect(patBatch.batch.insertedRows).toBe(1);
    createdBatchIds.push(patBatch.batch.id);

    const deskSearchRes = await fetch(
      `${BASE}/api/desk/patients?q=${encodeURIComponent("Vitest Imported")}`,
      { headers: { Cookie: deskCookie } }
    );
    expect(deskSearchRes.status).toBe(200);
    const deskSearch = await deskSearchRes.json();
    expect(
      deskSearch.patients.some((p: { email: string }) => p.email === importedEmail)
    ).toBe(true);

    // 4. CSV History Import + immediate Analytics reflection
    const pastDateStr = formatLocalDate(addDays(new Date(), -2));
    const histImportRes = await fetch(`${BASE}/api/admin/import`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        type: "HISTORY",
        fileName: "gate6_history.csv",
        rows: [
          {
            clinicCode: "EAST",
            doctorEmail: "dr.park@clinicchain.local",
            patientName: "Vitest Imported Patient",
            patientEmail: importedEmail,
            patientPhone: "(555) 606-7070",
            appointmentDate: pastDateStr,
            startTime: "07:00", // outside regular 08:00 slots to guarantee zero seed collision
            status: "COMPLETED",
            source: "PHONE",
            reason: "Gate 6 CSV history import test",
          },
        ],
      }),
    });
    expect(histImportRes.status).toBe(201);
    const histBatch = await histImportRes.json();
    expect(histBatch.batch.insertedRows).toBe(1);
    createdBatchIds.push(histBatch.batch.id);

    const analyticsAfterRes = await fetch(`${BASE}/api/admin/analytics?range=60d`, {
      headers: { Cookie: adminCookie },
    });
    const afterData = await analyticsAfterRes.json();
    expect(afterData.kpis.totalAppointments).toBe(
      beforeData.kpis.totalAppointments + 1
    );

    // 5. Simulated reminders batch check & guard on non-BOOKED appointment
    const remRes = await fetch(`${BASE}/api/admin/reminders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        action: "RUN_BATCH",
        channel: "SMS",
        windowType: "24H",
      }),
    });
    expect(remRes.status).toBe(200);

    const completedRow = await prisma.appointment.findFirst({
      where: { status: "COMPLETED" },
      select: { id: true },
    });
    expect(completedRow).toBeTruthy();
    const invalidRemCancel = await fetch(`${BASE}/api/admin/reminders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        action: "SIMULATE_CANCEL",
        appointmentId: completedRow!.id,
      }),
    });
    expect(invalidRemCancel.status).toBe(400);

    // 6. Historical "all" analytics range includes older >60d imported records
    const oldDateStr = formatLocalDate(addDays(new Date(), -90));
    const oldImportRes = await fetch(`${BASE}/api/admin/import`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        type: "HISTORY",
        fileName: "gate6_old_history.csv",
        rows: [
          {
            clinicCode: "EAST",
            doctorEmail: "dr.park@clinicchain.local",
            patientName: "Vitest Imported Patient",
            patientEmail: importedEmail,
            patientPhone: "(555) 606-7070",
            appointmentDate: oldDateStr,
            startTime: "07:00",
            status: "COMPLETED",
            source: "PHONE",
            reason: "Older than 60d analytics all-range check",
          },
        ],
      }),
    });
    expect(oldImportRes.status).toBe(201);
    const oldBatch = await oldImportRes.json();
    createdBatchIds.push(oldBatch.batch.id);

    const allRangeRes = await fetch(`${BASE}/api/admin/analytics?range=all`, {
      headers: { Cookie: adminCookie },
    });
    expect(allRangeRes.status).toBe(200);
    const allRangeData = await allRangeRes.json();
    expect(allRangeData.startDate <= oldDateStr).toBe(true);
    expect(
      allRangeData.heatmap.some((d: { hours: Array<{ hour: number }> }) =>
        d.hours.some((h) => h.hour === 7)
      )
    ).toBe(true);

    // 7. Deactivating a doctor also blocks their login, and reactivating restores it
    const drPark = await prisma.doctor.findFirst({
      where: { users: { some: { email: "dr.park@clinicchain.local" } } },
    });
    expect(drPark).toBeTruthy();

    try {
      const deactivateRes = await fetch(`${BASE}/api/admin/staff`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          action: "UPDATE_DOCTOR",
          doctorId: drPark!.id,
          clinicId: drPark!.clinicId,
          slotDurationMin: drPark!.slotDurationMin,
          isActive: false,
        }),
      });
      expect(deactivateRes.status).toBe(200);

      const blockedLoginRes = await fetch(`${BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "dr.park@clinicchain.local",
          password: "Doctor!2026",
        }),
      });
      expect(blockedLoginRes.status).toBe(401);
    } finally {
      const reactivateRes = await fetch(`${BASE}/api/admin/staff`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: adminCookie,
        },
        body: JSON.stringify({
          action: "UPDATE_DOCTOR",
          doctorId: drPark!.id,
          clinicId: drPark!.clinicId,
          slotDurationMin: drPark!.slotDurationMin,
          isActive: true,
        }),
      });
      expect(reactivateRes.status).toBe(200);
    }

    // 8. Automated due reminders endpoint & cron gate + Admin clinic creation + Admin appointments search
    const unauthCron = await fetch(`${BASE}/api/cron/reminders`);
    expect(unauthCron.status).toBe(401);

    const adminCron = await fetch(`${BASE}/api/cron/reminders`, {
      headers: { Cookie: adminCookie },
    });
    expect(adminCron.status).toBe(200);
    const cronJson = await adminCron.json();
    expect(cronJson.ok).toBe(true);

    const dueRes = await fetch(`${BASE}/api/admin/reminders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({ action: "RUN_DUE", channel: "AUTO" }),
    });
    expect(dueRes.status).toBe(200);

    const createClinicRes = await fetch(`${BASE}/api/admin/staff`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({
        action: "CREATE_CLINIC",
        code: testClinicCode,
        name: "Vitest Temporary Branch",
        address: "100 Test Plaza",
        phone: "5559010000",
        openTime: "08:00",
        closeTime: "17:00",
      }),
    });
    expect(createClinicRes.status).toBe(201);
    const createdClinicJson = await createClinicRes.json();
    expect(createdClinicJson.clinic.code).toBe(testClinicCode);

    const badDoctorRes = await fetch(`${BASE}/api/admin/staff`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: adminCookie },
      body: JSON.stringify({
        action: "CREATE_DOCTOR",
        name: "Dr. Numeric 123",
        email: "bad.doc@clinicchain.local",
        password: "Doctor!2026",
        specialty: "Cardiology",
        clinicId: createdClinicJson.clinic.id,
        days: [1],
        startTime: "09:00",
        endTime: "17:00",
      }),
    });
    expect(badDoctorRes.status).toBe(400);

    const searchApptsRes = await fetch(
      `${BASE}/api/admin/appointments?q=${encodeURIComponent("Vitest Imported")}`,
      { headers: { Cookie: adminCookie } }
    );
    expect(searchApptsRes.status).toBe(200);
    const searchApptsJson = await searchApptsRes.json();
    expect(searchApptsJson.appointments.length).toBeGreaterThanOrEqual(1);
  });
});
