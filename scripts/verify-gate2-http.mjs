import { execFileSync, spawn } from "node:child_process";
import path from "node:path";

const BASE = "http://127.0.0.1:3101";

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return "";
  return setCookieHeader.split(";")[0];
}

async function waitForServer(logs, timeoutMs = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/auth/me`);
      if (res.status === 401 || res.status === 200) return;
    } catch {
      // Server still booting
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Timed out waiting for Next.js server on port 3101. Logs:\n${logs.join("")}`);
}

async function loginAs(email, password, portal) {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, ...(portal ? { portal } : {}) }),
  });
  const cookie = extractCookie(res.headers.get("set-cookie"));
  const data = await res.json();
  return { status: res.status, cookie, data };
}

async function main() {
  const nextBin = path.resolve("node_modules/next/dist/bin/next");
  const logs = [];
  const proc = spawn(process.execPath, [nextBin, "dev", "--webpack", "-H", "127.0.0.1", "-p", "3101"], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout.on("data", (d) => logs.push(d.toString()));
  proc.stderr.on("data", (d) => logs.push(d.toString()));

  try {
    await waitForServer(logs);
    console.log("✓ Next.js dev server ready on 127.0.0.1:3101");

    // 1. Unauthenticated checks
    const unauthMe = await fetch(`${BASE}/api/auth/me`);
    assert(unauthMe.status === 401, `Expected 401 on /api/auth/me, got ${unauthMe.status}`);

    const unauthAdminApi = await fetch(`${BASE}/api/admin/access`);
    assert(unauthAdminApi.status === 401, `Expected 401 on /api/admin/access, got ${unauthAdminApi.status}`);

    const unauthDeskPage = await fetch(`${BASE}/desk`, { redirect: "manual" });
    assert(
      unauthDeskPage.status === 307 && unauthDeskPage.headers.get("location")?.includes("/staff/login"),
      `Expected 307 redirect to /staff/login for unauthenticated /desk, got ${unauthDeskPage.status}`
    );

    const unauthBookPage = await fetch(`${BASE}/book`, { redirect: "manual" });
    assert(
      unauthBookPage.status === 307 && unauthBookPage.headers.get("location")?.includes("/login"),
      `Expected 307 redirect to /login for unauthenticated /book, got ${unauthBookPage.status}`
    );
    console.log("✓ Unauthenticated API (401) & portal redirects (307) verified");

    // 2. Bad password check
    const badLogin = await loginAs("admin@clinicchain.local", "WrongPass!", "STAFF");
    assert(badLogin.status === 401, `Expected 401 for wrong password, got ${badLogin.status}`);
    console.log("✓ Invalid password rejected with 401");

    // 3. Patient role RBAC checks
    const patient = await loginAs("patient.sara@clinicchain.local", "Patient!2026", "PATIENT");
    assert(patient.status === 200 && patient.cookie.startsWith("clinic_session_patient="), "Patient login failed");
    assert(patient.data.redirectTo === "/my-appointments", "Unexpected patient redirectTo");

    const pMe = await fetch(`${BASE}/api/auth/me`, { headers: { Cookie: patient.cookie } });
    assert(pMe.status === 200, "Patient /api/auth/me failed");

    const pAdminApi = await fetch(`${BASE}/api/admin/access`, { headers: { Cookie: patient.cookie } });
    assert(pAdminApi.status === 403, `Expected 403 for Patient -> /api/admin/access, got ${pAdminApi.status}`);

    const pDeskApi = await fetch(`${BASE}/api/desk/access`, { headers: { Cookie: patient.cookie } });
    assert(pDeskApi.status === 403, `Expected 403 for Patient -> /api/desk/access, got ${pDeskApi.status}`);

    const pDoctorApi = await fetch(`${BASE}/api/doctor/access`, { headers: { Cookie: patient.cookie } });
    assert(pDoctorApi.status === 403, `Expected 403 for Patient -> /api/doctor/access, got ${pDoctorApi.status}`);

    const pAdminPage = await fetch(`${BASE}/admin`, {
      headers: { Cookie: patient.cookie },
      redirect: "manual",
    });
    assert(
      pAdminPage.status === 307 && pAdminPage.headers.get("location")?.includes("/my-appointments"),
      `Expected Patient /admin redirect to /my-appointments, got ${pAdminPage.status}`
    );
    console.log("✓ Patient login + RBAC isolation (403 API & 307 page) verified");

    // 4. Doctor role RBAC checks
    const doctor = await loginAs("dr.lin@clinicchain.local", "Doctor!2026", "STAFF");
    assert(doctor.status === 200 && doctor.cookie.startsWith("clinic_session_doctor="), "Doctor cookie missing");
    assert(doctor.data.redirectTo === "/doctor", "Doctor login failed");
    const dDocApi = await fetch(`${BASE}/api/doctor/access`, { headers: { Cookie: doctor.cookie } });
    assert(dDocApi.status === 200, "Doctor /api/doctor/access failed");
    const dAdminApi = await fetch(`${BASE}/api/admin/access`, { headers: { Cookie: doctor.cookie } });
    assert(dAdminApi.status === 403, `Expected 403 for Doctor -> /api/admin/access, got ${dAdminApi.status}`);
    console.log("✓ Doctor login + RBAC isolation verified");

    // 5. Front Desk role RBAC checks
    const desk = await loginAs("desk.clinic1@clinicchain.local", "Desk!2026", "STAFF");
    assert(desk.status === 200 && desk.cookie.startsWith("clinic_session_desk="), "Front Desk cookie missing");
    assert(desk.data.redirectTo === "/desk", "Front Desk login failed");
    const fDeskApi = await fetch(`${BASE}/api/desk/access`, { headers: { Cookie: desk.cookie } });
    assert(fDeskApi.status === 200, "Front Desk /api/desk/access failed");
    const fAdminApi = await fetch(`${BASE}/api/admin/access`, { headers: { Cookie: desk.cookie } });
    assert(fAdminApi.status === 403, `Expected 403 for Front Desk -> /api/admin/access, got ${fAdminApi.status}`);
    console.log("✓ Front Desk login + RBAC isolation verified");

    // 6. Admin role RBAC + logout checks
    const admin = await loginAs("admin@clinicchain.local", "Admin!2026", "STAFF");
    assert(admin.status === 200 && admin.cookie.startsWith("clinic_session_admin="), "Admin cookie missing");
    assert(admin.data.redirectTo === "/admin", "Admin login failed");
    const aAdminApi = await fetch(`${BASE}/api/admin/access`, { headers: { Cookie: admin.cookie } });
    assert(aAdminApi.status === 200, "Admin /api/admin/access failed");
    const aDoctorApi = await fetch(`${BASE}/api/doctor/access`, { headers: { Cookie: admin.cookie } });
    assert(aDoctorApi.status === 403, "Expected 403 for Admin on Doctor-only route");

    const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: admin.cookie },
      body: JSON.stringify({ role: "ADMIN" }),
    });
    assert(logoutRes.status === 200, "Logout failed");
    console.log("✓ Admin login + RBAC + logout verified");

    // 7. Also verify GET /, /login, and /staff/login return 200
    const [homeRes, loginPageRes, staffLoginRes] = await Promise.all([
      fetch(`${BASE}/`),
      fetch(`${BASE}/login`),
      fetch(`${BASE}/staff/login`),
    ]);
    assert(homeRes.status === 200, `Expected 200 on /, got ${homeRes.status}`);
    assert(loginPageRes.status === 200, `Expected 200 on /login, got ${loginPageRes.status}`);
    assert(staffLoginRes.status === 200, `Expected 200 on /staff/login, got ${staffLoginRes.status}`);
    console.log("✓ Landing (/), Patient Login (/login), and Staff Login (/staff/login) render cleanly (200)");

    console.log("\n═══════════════════════════════════════════");
    console.log("  VERIFICATION GATE 2 (HTTP RBAC): PASSED");
    console.log("═══════════════════════════════════════════");
  } catch (err) {
    console.error("--- SERVER LOGS ---\n" + logs.join(""));
    throw err;
  } finally {
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      try {
        execFileSync("taskkill", ["/pid", String(proc.pid), "/f", "/t"], { stdio: "ignore" });
      } catch {
        // Ignore if already terminated
      }
    }
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
