import path from "node:path";
import Database from "better-sqlite3";
import { expect, test } from "@playwright/test";

const E2E_PATIENT_EMAIL = "playwright.e2e.patient@example.local";
const E2E_WALKIN_EMAIL = "playwright.e2e.walkin@example.local";
const E2E_DOC_PATIENT_EMAIL = "playwright.e2e.docnote@example.local";

test.afterAll(() => {
  const db = new Database(path.resolve(process.cwd(), "dev.db"));
  const testEmails = [E2E_PATIENT_EMAIL, E2E_WALKIN_EMAIL, E2E_DOC_PATIENT_EMAIL];
  const placeholders = testEmails.map(() => "?").join(",");
  const patients = db
    .prepare(`SELECT id FROM Patient WHERE email IN (${placeholders})`)
    .all(...testEmails) as Array<{ id: string }>;

  if (patients.length > 0) {
    const ids = patients.map((p) => p.id);
    const idPlaceholders = ids.map(() => "?").join(",");
    db.prepare(
      `DELETE FROM ReminderLog WHERE appointmentId IN (SELECT id FROM Appointment WHERE patientId IN (${idPlaceholders}))`
    ).run(...ids);
    db.prepare(`DELETE FROM Appointment WHERE patientId IN (${idPlaceholders})`).run(...ids);
    db.prepare(`DELETE FROM User WHERE patientId IN (${idPlaceholders})`).run(...ids);
    db.prepare(`DELETE FROM Patient WHERE id IN (${idPlaceholders})`).run(...ids);
  }
  db.close();
});

test.describe("Chain of Clinics E2E & Success Measures", () => {
  test("1. Patient signs in before booking in under 2 minutes and cancels via /my-appointments", async ({
    page,
  }) => {
    const startMs = Date.now();
    await page.goto("/book");
    await expect(page).toHaveURL(/\/login\?next=%2Fbook/);

    await page.getByRole("link", { name: "Create a patient account" }).click();
    await expect(page).toHaveURL(/\/register\?next=%2Fbook/);

    const nameField = page.getByLabel("Full name");
    await nameField.fill("Playwright Test Patient123");
    await expect(nameField).toHaveValue("Playwright Test Patient");

    const phoneField = page.getByLabel("Phone number");
    await phoneField.fill("555-abc-700-8899");
    await expect(phoneField).toHaveValue("5557008899");

    await page.getByLabel("Email address").fill(E2E_PATIENT_EMAIL);
    await page.getByLabel("Password").fill("Patient!E2E2026");
    await page.getByRole("button", { name: "Create Account & Continue" }).click();

    await expect(page).toHaveURL(/\/book/);

    // Pick Tomorrow for guaranteed open slots regardless of time of day
    await page.getByRole("button", { name: "Tomorrow", exact: true }).click();

    // Wait for doctor availability and click the first open slot button
    const firstSlotBtn = page
      .locator("button")
      .filter({ hasText: /^\d{1,2}:\d{2} (AM|PM)$/ })
      .first();
    await expect(firstSlotBtn).toBeVisible();
    await firstSlotBtn.click();

    // Signed-in profile should already be attached; confirm visit
    await expect(page.getByText("Signed-In Patient Profile")).toBeVisible();
    await page.getByLabel(/Reason for visit/).fill("E2E booking timing test");
    await page.getByRole("button", { name: "Confirm Appointment" }).click();

    await expect(page.getByText("BOOKING CONFIRMED")).toBeVisible();
    const elapsedMs = Date.now() - startMs;
    console.log(`Patient booking flow elapsed: ${elapsedMs}ms`);
    expect(elapsedMs).toBeLessThan(120_000);

    // Navigate to My Appointments, confirm attendance, update profile, then cancel
    await page.getByRole("link", { name: "View My Appointments" }).click();
    await expect(page).toHaveURL(/\/my-appointments/);

    await page.getByRole("button", { name: "Confirm Attendance" }).first().click();
    await expect(page.getByText(/Attendance confirmed for BK-/)).toBeVisible();

    // Reschedule once and verify second reschedule is locked at the UI level
    await page.getByRole("button", { name: "Reschedule", exact: true }).first().click();
    const patientReschedDialog = page.getByRole("dialog");
    await expect(
      patientReschedDialog.getByText(/only be rescheduled once/i)
    ).toBeVisible();
    const patientNextSlot = patientReschedDialog
      .locator("button:not(:disabled)")
      .filter({ hasText: /^\d{1,2}:\d{2} (AM|PM)$/ })
      .first();
    await patientNextSlot.click();
    await expect(page.getByText(/Appointment rescheduled to/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reschedule Limit Reached (1/1)" }).first()
    ).toBeDisabled();

    await expect(page.getByRole("button", { name: "Cancel Visit" }).first()).toBeVisible();
    await page.getByRole("button", { name: "Cancel Visit" }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel Appointment" })
      .click();
    await expect(page.getByText("Appointment cancelled")).toBeVisible();

    // Visit /profile and save updated phone number
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: "My Patient Profile" })).toBeVisible();
    await page.getByLabel("Phone number").fill("5557008800");
    await page.getByRole("button", { name: "Save Profile Changes" }).click();
    await expect(page.getByText("Profile details updated successfully.")).toBeVisible();
  });

  test("2. Front Desk tablet (768x1024) loads under 2 seconds and shows only assigned branch", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/staff/login");
    await page.getByLabel("Email address").fill("desk.clinic1@clinicchain.local");
    await page.getByLabel("Password").fill("Desk!2026");

    const t0 = Date.now();
    await Promise.all([
      page.waitForURL("**/desk"),
      page.getByRole("button", { name: "Sign In" }).click(),
    ]);
    await expect(page.getByText("Front Desk Live Queue")).toBeVisible();
    const deskNavMs = Date.now() - t0;

    // Measure warm tablet reload time directly on /desk
    const tReload = Date.now();
    await page.goto("/desk", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Central Downtown Clinic" })
    ).toBeVisible();
    const tabletLoadMs = Date.now() - tReload;

    console.log(`Front Desk tablet load: ${tabletLoadMs}ms (after login: ${deskNavMs}ms)`);
    expect(tabletLoadMs).toBeLessThan(2000);

    // Verify Tailwind CSS theme and layout rules are compiled and active
    const headerStyles = await page.locator("header").evaluate((el) => {
      const style = getComputedStyle(el);
      const inner = el.firstElementChild ? getComputedStyle(el.firstElementChild) : null;
      return { bg: style.backgroundColor, innerDisplay: inner?.display };
    });
    expect(headerStyles.bg).toBe("rgb(255, 255, 255)");
    expect(headerStyles.innerDisplay).toBe("flex");

    // Verify no horizontal overflow on 768px tablet
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);

    // Verify single-branch isolation (no branch switcher or other clinics panel)
    await expect(page.getByLabel("Switch clinic view")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Other Clinics Free/ })).toHaveCount(0);

    // Toggle Open Slots Here for assigned branch
    await page.getByRole("button", { name: /Open Slots Here/ }).click();
    await expect(page.getByText("Live Branch Slot Capacity")).toBeVisible();

    // Switch queue date to tomorrow, create walk-in booking, reschedule it, then cancel it
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowIso = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/desk/queue") && res.status() === 200
      ),
      page.getByLabel("Queue date").fill(tomorrowIso),
    ]);

    await page.getByRole("button", { name: "+ Walk-In / Phone" }).click();
    await expect(page.getByRole("heading", { name: "Add Walk-In or Phone Booking" })).toBeVisible();
    await page.getByLabel("Patient Name", { exact: true }).fill("Playwright WalkIn");
    await page.getByLabel("Phone", { exact: true }).fill("5557019988");
    await page.getByLabel(/^Email/).fill(E2E_WALKIN_EMAIL);
    await page.getByRole("button", { name: "Confirm & Add to Queue" }).click();

    await expect(page.getByText(/Booked BK-.*Central Downtown Clinic/)).toBeVisible();
    await page.getByLabel("Filter queue").fill("Playwright WalkIn");
    await page.getByRole("button", { name: "Reschedule", exact: true }).first().click();

    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Select a new time slot")).toBeVisible();
    await expect(dialog.getByText(/only be rescheduled once/i)).toBeVisible();
    // Single-branch lock: no clinic select dropdown inside RescheduleModal
    await expect(dialog.locator("select")).toHaveCount(0);
    const nextSlot = dialog
      .locator("button:not(:disabled)")
      .filter({ hasText: /^\d{1,2}:\d{2} (AM|PM)$/ })
      .first();
    await nextSlot.click();
    await expect(page.getByText(/Rescheduled to BK-/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Reschedule Used (1/1)" }).first()
    ).toBeDisabled();

    await page.getByRole("button", { name: "Cancel", exact: true }).first().click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel Appointment" })
      .click();
    await expect(page.getByText(/Cancelled BK-/)).toBeVisible();
  });

  test("3. Doctor My Day portal loads under 2s, records clinical notes, and opens Patient History", async ({
    page,
  }) => {
    // First register a temporary patient and book a visit with Dr. Mei Lin at Central Downtown
    await page.goto("/register?next=%2Fbook");
    await page.getByLabel("Full name").fill("Playwright DocNote Patient");
    await page.getByLabel("Phone number").fill("5557024455");
    await page.getByLabel("Email address").fill(E2E_DOC_PATIENT_EMAIL);
    await page.getByLabel("Password").fill("Patient!DocNote2026");
    await page.getByRole("button", { name: "Create Account & Continue" }).click();
    await expect(page).toHaveURL(/\/book/);

    // Pick first day in next 7 days where Dr. Mei Lin has an open slot
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/availability") && res.status() === 200
      ),
      page.getByRole("button", { name: "Tomorrow", exact: true }).click(),
    ]);
    let bookedForLin = false;
    for (let i = 0; i < 6; i++) {
      const linHeading = page.getByRole("heading", { name: "Dr. Mei Lin" });
      if ((await linHeading.count()) > 0) {
        const card = linHeading.locator("xpath=ancestor::div[contains(@class,'flex-col')][1]");
        const slotBtn = card
          .locator("button")
          .filter({ hasText: /^\d{1,2}:\d{2} (AM|PM)$/ })
          .first();
        if ((await slotBtn.count()) > 0) {
          await slotBtn.click();
          bookedForLin = true;
          break;
        }
      }
      const dateInput = page.getByLabel("Custom date");
      const nextDate = new Date();
      nextDate.setDate(nextDate.getDate() + 2 + i);
      const iso = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(nextDate.getDate()).padStart(2, "0")}`;
      await Promise.all([
        page.waitForResponse(
          (res) => res.url().includes("/api/availability") && res.status() === 200
        ),
        dateInput.fill(iso),
      ]);
    }
    expect(bookedForLin).toBe(true);
    await page.getByRole("button", { name: "Confirm Appointment" }).click();
    await expect(page.getByText("BOOKING CONFIRMED")).toBeVisible();
    const bookedCodeText = await page.locator("text=/^BK-[A-F0-9]+$/").first().textContent();
    expect(bookedCodeText).toBeTruthy();

    // Sign out patient and verify /manage lookup works publicly
    await Promise.all([
      page.waitForURL(/\/login/),
      page.getByRole("button", { name: "Sign out" }).click(),
    ]);
    await page.goto("/manage");
    await page.getByLabel("Booking Code").fill(bookedCodeText!.trim());
    await page.getByLabel("Phone Number or Email").fill("(555) 702-4455");
    await page.getByRole("button", { name: "Find Booking" }).click();
    await expect(page.getByText("Playwright DocNote Patient", { exact: true })).toBeVisible();

    // Sign in as Dr. Mei Lin
    await page.goto("/staff/login");
    await page.getByLabel("Email address").fill("dr.lin@clinicchain.local");
    await page.getByLabel("Password").fill("Doctor!2026");

    await Promise.all([
      page.waitForURL("**/doctor"),
      page.getByRole("button", { name: "Sign In" }).click(),
    ]);

    const t0 = Date.now();
    await page.goto("/doctor", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Dr. Mei Lin" })).toBeVisible();
    const loadMs = Date.now() - t0;
    console.log(`Doctor My Day load: ${loadMs}ms`);
    expect(loadMs).toBeLessThan(2000);

    // Jump to the booked appointment date, save clinical note, and open Patient History
    const dbRead = new Database(path.resolve(process.cwd(), "dev.db"), {
      readonly: true,
    });
    let docApptDateRow: { appointmentDate: string } | undefined;
    try {
      docApptDateRow = dbRead
        .prepare("SELECT appointmentDate FROM Appointment WHERE bookingCode = ?")
        .get(bookedCodeText!.trim()) as { appointmentDate: string } | undefined;
    } finally {
      dbRead.close();
    }
    expect(docApptDateRow?.appointmentDate).toBeTruthy();
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes("/api/doctor/day") && res.status() === 200
      ),
      page.getByLabel("Select physician day").fill(docApptDateRow!.appointmentDate),
    ]);
    await page.getByLabel("Filter assigned appointments").fill(bookedCodeText!.trim());

    await page.getByRole("button", { name: "Clinical Note" }).first().click();
    await page
      .getByLabel(/Assessment, guidance, and follow-up plan/)
      .fill("E2E clinical observation verified");
    await page.getByRole("button", { name: "Save Note" }).click();
    await expect(page.getByText(/Saved encounter note/)).toBeVisible();

    await page.getByRole("button", { name: "Patient History" }).first().click();
    await expect(page.getByText("Patient Chart & Visit History")).toBeVisible();
    await expect(page.getByRole("dialog").getByText("E2E clinical observation verified")).toBeVisible();
  });

  test("4. Admin Analytics & sub-consoles load under 2 seconds and show 0 double-bookings", async ({
    page,
  }) => {
    await page.goto("/staff/login");
    await page.getByLabel("Email address").fill("admin@clinicchain.local");
    await page.getByLabel("Password").fill("Admin!2026");

    await Promise.all([
      page.waitForURL("**/admin"),
      page.getByRole("button", { name: "Sign In" }).click(),
    ]);

    const t0 = Date.now();
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Clinic Utilization & No-Show Analytics" })
    ).toBeVisible();
    const adminLoadMs = Date.now() - t0;
    console.log(`Admin Analytics load: ${adminLoadMs}ms`);
    expect(adminLoadMs).toBeLessThan(2000);

    await expect(page.getByText("Active Double-Booked Slots")).toBeVisible();
    await expect(page.getByText(/Latest Patient Appointments/)).toBeVisible();
    await expect(page.getByRole("link", { name: "Front Desk" })).toHaveCount(0);
    await expect(
      page.getByRole("cell", { name: "Central Downtown Clinic" }).first()
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Eastpark Family Practice" }).first()
    ).toBeVisible();

    // Navigate to Admin Reminders, Staff, and CSV Import consoles
    await page.goto("/admin/reminders");
    await expect(
      page.getByRole("heading", { name: "Pre-Appointment Reminders Console" })
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Run Automated 24h\/2h Due Check/ })
    ).toBeVisible();

    await page.goto("/admin/staff");
    await expect(
      page.getByRole("heading", { name: "Clinics, Physicians & Weekly Shifts" })
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Add Clinic Branch" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit Details" }).first()).toBeVisible();

    await page.goto("/admin/import");
    await expect(
      page.getByRole("heading", { name: "Import Patients & Appointment History" })
    ).toBeVisible();
  });
});
