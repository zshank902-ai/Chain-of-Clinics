import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@backend/services/db";
import { addDays, formatLocalDate } from "@shared/date-utils";
import { getAvailableSlots } from "@backend/services/slots";

const PORT = 3104;
const BASE = `http://127.0.0.1:${PORT}`;

let serverProc: ChildProcess | null = null;
const serverLogs: string[] = [];
let createdApptId: string | null = null;
const testPatientEmail = "vitest.doctor.patient@example.local";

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

describe("Doctor Portal (/doctor & per-doctor isolation)", () => {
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
    if (createdApptId) {
      await prisma.reminderLog.deleteMany({ where: { appointmentId: createdApptId } });
      await prisma.appointment.deleteMany({ where: { id: createdApptId } });
    }
    await prisma.user.deleteMany({ where: { email: testPatientEmail } });
    await prisma.patient.deleteMany({ where: { email: testPatientEmail } });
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

  it("blocks unauthenticated and non-doctor roles from /api/doctor/day", async () => {
    const unauth = await fetch(`${BASE}/api/doctor/day`);
    expect(unauth.status).toBe(401);

    const deskCookie = await login("desk.clinic1@clinicchain.local", "Desk!2026");
    const deskForbidden = await fetch(`${BASE}/api/doctor/day`, {
      headers: { Cookie: deskCookie },
    });
    expect(deskForbidden.status).toBe(403);

    const adminCookie = await login("admin@clinicchain.local", "Admin!2026");
    const adminForbidden = await fetch(`${BASE}/api/doctor/day`, {
      headers: { Cookie: adminCookie },
    });
    expect(adminForbidden.status).toBe(403);
  });

  it("enforces strict Doctor A vs Doctor B isolation and syncs status to Front Desk", async () => {
    const doctorACookie = await login("dr.lin@clinicchain.local", "Doctor!2026");
    const doctorBCookie = await login("dr.patel@clinicchain.local", "Doctor!2026");
    const deskCookie = await login("desk.clinic1@clinicchain.local", "Desk!2026");

    // 1. Doctor A renders /doctor and loads own day without Book Visit or other doctors
    const pageRes = await fetch(`${BASE}/doctor`, { headers: { Cookie: doctorACookie } });
    expect(pageRes.status).toBe(200);
    const doctorHtml = await pageRes.text();
    expect(doctorHtml).not.toContain("Book Visit");
    expect(doctorHtml).not.toContain("Dr. Arjun Patel");

    // 1b. Doctor A cannot access /book, /manage, /, /api/clinics, /api/availability, or POST /api/appointments
    for (const restrictedPath of ["/", "/book", "/manage"]) {
      const redir = await fetch(`${BASE}${restrictedPath}`, {
        headers: { Cookie: doctorACookie },
        redirect: "manual",
      });
      expect(redir.status).toBe(307);
      expect(redir.headers.get("location")).toContain("/doctor");
    }
    const clinicsBlocked = await fetch(`${BASE}/api/clinics`, {
      headers: { Cookie: doctorACookie },
    });
    expect(clinicsBlocked.status).toBe(403);
    const availBlocked = await fetch(`${BASE}/api/availability`, {
      headers: { Cookie: doctorACookie },
    });
    expect(availBlocked.status).toBe(403);
    const postApptBlocked = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: doctorACookie },
      body: JSON.stringify({}),
    });
    expect(postApptBlocked.status).toBe(403);

    const dayRes = await fetch(`${BASE}/api/doctor/day`, {
      headers: { Cookie: doctorACookie },
    });
    expect(dayRes.status).toBe(200);
    const dayData = await dayRes.json();
    expect(dayData.doctor.name).toBe("Dr. Mei Lin");

    // 2. Book an appointment specifically for Dr. Mei Lin (+3 days, guaranteed weekday/shift)
    let targetDate = "";
    let drLinSlot: { clinicId: string; doctorId: string; startTime: string } | null = null;
    for (let offset = 1; offset <= 7; offset++) {
      const candidate = formatLocalDate(addDays(new Date(), offset));
      const avail = await getAvailableSlots({
        date: candidate,
        doctorId: dayData.doctor.id,
      });
      if (avail[0] && avail[0].availableSlots.length > 0) {
        targetDate = candidate;
        drLinSlot = {
          clinicId: avail[0].clinicId,
          doctorId: avail[0].doctorId,
          startTime: avail[0].availableSlots[0].startTime,
        };
        break;
      }
    }
    expect(drLinSlot).not.toBeNull();

    // Authenticate as a patient (login-first booking policy)
    let patientRegRes = await fetch(`${BASE}/api/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: "Doctor Isolation Patient",
        phone: "5557773030",
        email: testPatientEmail,
        password: "Patient!DocTest2026",
      }),
    });
    if (patientRegRes.status === 409) {
      patientRegRes = await fetch(`${BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: testPatientEmail,
          password: "Patient!DocTest2026",
          portal: "PATIENT",
        }),
      });
    }
    expect([200, 201]).toContain(patientRegRes.status);
    const patientCookie = extractCookie(patientRegRes.headers.get("set-cookie"));

    const bookRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: patientCookie },
      body: JSON.stringify({
        clinicId: drLinSlot!.clinicId,
        doctorId: drLinSlot!.doctorId,
        appointmentDate: targetDate,
        startTime: drLinSlot!.startTime,
        reason: "Doctor isolation & sync test",
      }),
    });
    expect(bookRes.status).toBe(201);
    const booked = await bookRes.json();
    createdApptId = booked.appointment.id;
    const testPatientId = booked.appointment.patientId;

    // 3. Doctor B (Dr. Patel) MUST get 403 when trying to update Doctor A's appointment
    const crossUpdateRes = await fetch(
      `${BASE}/api/doctor/appointments/${createdApptId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: doctorBCookie,
        },
        body: JSON.stringify({ status: "IN_PROGRESS" }),
      }
    );
    expect(crossUpdateRes.status).toBe(403);

    // 4. Doctor B MUST get 403 when trying to view unrelated patient's history
    const crossHistoryRes = await fetch(
      `${BASE}/api/doctor/patients/${testPatientId}/history`,
      { headers: { Cookie: doctorBCookie } }
    );
    expect(crossHistoryRes.status).toBe(403);

    // 5. Doctor A CAN view assigned patient's history
    const ownHistoryRes = await fetch(
      `${BASE}/api/doctor/patients/${testPatientId}/history`,
      { headers: { Cookie: doctorACookie } }
    );
    expect(ownHistoryRes.status).toBe(200);
    const historyJson = await ownHistoryRes.json();
    expect(historyJson.patient.fullName).toBe("Doctor Isolation Patient");

    // 6. Doctor A updates appointment to IN_PROGRESS -> COMPLETED and Front Desk sees it immediately
    const startRes = await fetch(
      `${BASE}/api/doctor/appointments/${createdApptId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: doctorACookie,
        },
        body: JSON.stringify({ status: "IN_PROGRESS" }),
      }
    );
    expect(startRes.status).toBe(200);

    const completeRes = await fetch(
      `${BASE}/api/doctor/appointments/${createdApptId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: doctorACookie,
        },
        body: JSON.stringify({
          status: "COMPLETED",
          clinicalNotes: "Vitals stable; follow up in 3 months.",
        }),
      }
    );
    expect(completeRes.status).toBe(200);
    const completedJson = await completeRes.json();
    expect(completedJson.appointment.clinicalNotes).toBe(
      "Vitals stable; follow up in 3 months."
    );

    const historyAfterNoteRes = await fetch(
      `${BASE}/api/doctor/patients/${testPatientId}/history`,
      { headers: { Cookie: doctorACookie } }
    );
    expect(historyAfterNoteRes.status).toBe(200);
    const historyAfterNote = await historyAfterNoteRes.json();
    expect(
      historyAfterNote.visits.some(
        (v: { id: string; clinicalNotes: string }) =>
          v.id === createdApptId &&
          v.clinicalNotes === "Vitals stable; follow up in 3 months."
      )
    ).toBe(true);

    const deskQueueRes = await fetch(
      `${BASE}/api/desk/queue?clinicId=${drLinSlot!.clinicId}&date=${targetDate}`,
      { headers: { Cookie: deskCookie } }
    );
    expect(deskQueueRes.status).toBe(200);
    const deskQueue = await deskQueueRes.json();
    const syncedAppt = deskQueue.appointments.find(
      (a: { id: string; status: string }) => a.id === createdApptId
    );
    expect(syncedAppt).toBeDefined();
    expect(syncedAppt.status).toBe("COMPLETED");
  });
});
