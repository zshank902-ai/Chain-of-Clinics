import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@backend/services/db";
import { addDays, formatLocalDate } from "@shared/date-utils";

const PORT = 3103;
const BASE = `http://127.0.0.1:${PORT}`;

let serverProc: ChildProcess | null = null;
const serverLogs: string[] = [];
let createdApptId: string | null = null;
const extraCreatedApptIds: string[] = [];
const testWalkInEmail = "vitest.walkin@example.local";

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

describe("Front Desk Tablet Portal (/desk & APIs)", () => {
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
    const allIds = [...(createdApptId ? [createdApptId] : []), ...extraCreatedApptIds];
    if (allIds.length > 0) {
      await prisma.reminderLog.deleteMany({ where: { appointmentId: { in: allIds } } });
      await prisma.appointment.deleteMany({ where: { id: { in: allIds } } });
    }
    await prisma.patient.deleteMany({ where: { email: testWalkInEmail } });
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

  it("blocks unauthenticated and patient requests to Front Desk APIs", async () => {
    const unauth = await fetch(`${BASE}/api/desk/queue`);
    expect(unauth.status).toBe(401);

    const patientCookie = await login("patient.sara@clinicchain.local", "Patient!2026");
    const forbidden = await fetch(`${BASE}/api/desk/queue`, {
      headers: { Cookie: patientCookie },
    });
    expect(forbidden.status).toBe(403);
  });

  it("loads live queue for assigned branch only, blocks other branches, supports walk-in booking, and status transitions", async () => {
    const deskCookie = await login("desk.clinic1@clinicchain.local", "Desk!2026");

    // 1. Page render with cookie
    const pageRes = await fetch(`${BASE}/desk`, { headers: { Cookie: deskCookie } });
    expect(pageRes.status).toBe(200);

    // 2. Live queue + cross-clinic visibility
    const targetDate = formatLocalDate(addDays(new Date(), 1));
    const queueRes = await fetch(`${BASE}/api/desk/queue?date=${targetDate}`, {
      headers: { Cookie: deskCookie },
    });
    expect(queueRes.status).toBe(200);
    const queue = await queueRes.json();

    expect(queue.allClinics).toHaveLength(1);
    expect(queue.clinic.code).toBe("CENTRAL");
    expect(queue.otherClinicsSlots).toHaveLength(0);

    // 2b. Verify Front Desk is blocked (403) from querying another branch
    const otherClinic = await prisma.clinic.findFirst({
      where: { code: "NORTH" },
      select: { id: true },
    });
    expect(otherClinic).toBeTruthy();
    const otherQueueRes = await fetch(
      `${BASE}/api/desk/queue?clinicId=${otherClinic!.id}&date=${targetDate}`,
      { headers: { Cookie: deskCookie } }
    );
    expect(otherQueueRes.status).toBe(403);

    // 3. Patient search
    const searchRes = await fetch(`${BASE}/api/desk/patients?q=Sara`, {
      headers: { Cookie: deskCookie },
    });
    expect(searchRes.status).toBe(200);
    const searchData = await searchRes.json();
    expect(searchData.patients.length).toBeGreaterThan(0);

    // 4. Create Walk-In in an open slot + verify duplicate fails 409
    const openDoc = queue.currentClinicSlots.find(
      (d: { availableSlots: Array<{ startTime: string }> }) => d.availableSlots.length > 0
    );
    expect(openDoc).toBeDefined();
    const slotTime = openDoc.availableSlots[0].startTime;

    // Reject walk-in with numbers in name or letters in phone
    const badWalkIn = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: deskCookie,
      },
      body: JSON.stringify({
        clinicId: openDoc.clinicId,
        doctorId: openDoc.doctorId,
        appointmentDate: targetDate,
        startTime: slotTime,
        source: "WALK_IN",
        patient: {
          fullName: "WalkIn 123",
          phone: "555888abcd",
          email: testWalkInEmail,
        },
      }),
    });
    expect(badWalkIn.status).toBe(400);

    const walkInPayload = {
      clinicId: openDoc.clinicId,
      doctorId: openDoc.doctorId,
      appointmentDate: targetDate,
      startTime: slotTime,
      source: "WALK_IN",
      reason: "Front desk walk-in test",
      patient: {
        fullName: "Walk-In Verification Patient",
        phone: "5558881212",
        email: testWalkInEmail,
      },
    };

    const createRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: deskCookie,
      },
      body: JSON.stringify(walkInPayload),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    createdApptId = created.appointment.id;
    expect(created.appointment.source).toBe("WALK_IN");

    const dupRes = await fetch(`${BASE}/api/appointments`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: deskCookie,
      },
      body: JSON.stringify(walkInPayload),
    });
    expect(dupRes.status).toBe(409);

    // 5. Status transitions: BOOKED -> CHECKED_IN -> IN_PROGRESS -> COMPLETED
    for (const nextStatus of ["CHECKED_IN", "IN_PROGRESS", "COMPLETED"]) {
      const patchRes = await fetch(
        `${BASE}/api/desk/appointments/${createdApptId}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Cookie: deskCookie,
          },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      expect(patchRes.status).toBe(200);
      const patched = await patchRes.json();
      expect(patched.appointment.status).toBe(nextStatus);
      if (nextStatus === "CHECKED_IN") {
        expect(patched.appointment.checkedInAt).toBeTruthy();
      }
      if (nextStatus === "COMPLETED") {
        expect(patched.appointment.completedAt).toBeTruthy();
      }
    }

    // 6. Terminal status guard: COMPLETED appointment cannot be reverted to BOOKED
    const revertRes = await fetch(
      `${BASE}/api/desk/appointments/${createdApptId}/status`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: deskCookie,
        },
        body: JSON.stringify({ status: "BOOKED" }),
      }
    );
    expect(revertRes.status).toBe(400);

    // 6b. Front Desk can reschedule within assigned branch, but cannot reschedule across clinics
    const secondSlot = openDoc.availableSlots[1];
    if (secondSlot) {
      const bookForResched = await fetch(`${BASE}/api/appointments`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: deskCookie },
        body: JSON.stringify({
          clinicId: openDoc.clinicId,
          doctorId: openDoc.doctorId,
          appointmentDate: targetDate,
          startTime: secondSlot.startTime,
          source: "PHONE",
          reason: "Desk reschedule test",
          patient: {
            fullName: "Walk-In Verification Patient",
            phone: "5558881212",
            email: testWalkInEmail,
          },
        }),
      });
      expect(bookForResched.status).toBe(201);
      const reschedSrc = await bookForResched.json();
      extraCreatedApptIds.push(reschedSrc.appointment.id);

      const thirdSlot = openDoc.availableSlots[2];
      if (thirdSlot) {
        const otherDoc = await prisma.doctor.findFirst({
          where: { clinicId: otherClinic!.id, isActive: true },
          include: { schedules: { where: { isActive: true }, take: 1 } },
        });
        if (otherDoc?.schedules[0]) {
          const crossBranchResched = await fetch(
            `${BASE}/api/appointments/${reschedSrc.appointment.id}/reschedule`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json", Cookie: deskCookie },
              body: JSON.stringify({
                clinicId: otherClinic!.id,
                doctorId: otherDoc.id,
                appointmentDate: targetDate,
                startTime: thirdSlot.startTime,
              }),
            }
          );
          expect(crossBranchResched.status).toBe(403);
        }

        const sameBranchResched = await fetch(
          `${BASE}/api/appointments/${reschedSrc.appointment.id}/reschedule`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Cookie: deskCookie },
            body: JSON.stringify({
              clinicId: openDoc.clinicId,
              doctorId: openDoc.doctorId,
              appointmentDate: targetDate,
              startTime: thirdSlot.startTime,
            }),
          }
        );
        expect(sameBranchResched.status).toBe(200);
        const reschedDone = await sameBranchResched.json();
        extraCreatedApptIds.push(reschedDone.appointment.id);
        expect(reschedDone.appointment.rescheduleCount).toBe(1);
        expect(reschedDone.appointment.rescheduledFromId).toBe(reschedSrc.appointment.id);

        // Second reschedule of the same appointment chain is also blocked for Front Desk
        const secondDeskResched = await fetch(
          `${BASE}/api/appointments/${reschedDone.appointment.id}/reschedule`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json", Cookie: deskCookie },
            body: JSON.stringify({
              clinicId: openDoc.clinicId,
              doctorId: openDoc.doctorId,
              appointmentDate: targetDate,
              startTime: secondSlot.startTime,
            }),
          }
        );
        expect(secondDeskResched.status).toBe(400);
      }
    }

    // 7. /login and /staff/login render cleanly without exposing hardcoded demo credentials
    const [loginHtml, staffLoginHtml] = await Promise.all([
      fetch(`${BASE}/login`).then((r) => r.text()),
      fetch(`${BASE}/staff/login`).then((r) => r.text()),
    ]);
    expect(loginHtml).toContain("Patient Sign In");
    expect(loginHtml).not.toContain("Admin!2026");
    expect(loginHtml).not.toContain("Desk!2026");
    expect(staffLoginHtml).toContain("Staff &amp; Physician Sign In");
    expect(staffLoginHtml).not.toContain("Admin!2026");
    expect(staffLoginHtml).not.toContain("Doctor!2026");
  });
});
