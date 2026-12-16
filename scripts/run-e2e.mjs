import { execFileSync, spawn } from "node:child_process";
import path from "node:path";

const PORT = 3106;
const BASE = `http://127.0.0.1:${PORT}`;
const logs = [];

async function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/clinics`);
      if (res.status === 200) return;
    } catch {
      // booting
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Production server timed out on port ${PORT}. Logs:\n${logs.join("")}`);
}

async function main() {
  const nextBin = path.resolve(process.cwd(), "node_modules/next/dist/bin/next");
  const server = spawn(
    process.execPath,
    [nextBin, "start", "-H", "127.0.0.1", "-p", String(PORT)],
    { stdio: ["ignore", "pipe", "pipe"] }
  );
  server.stdout.on("data", (d) => logs.push(d.toString()));
  server.stderr.on("data", (d) => logs.push(d.toString()));

  let exitCode = 1;
  try {
    await waitForServer();
    console.log(`✓ Production server listening on ${BASE}`);

    const pwCli = path.resolve(process.cwd(), "node_modules/@playwright/test/cli.js");
    exitCode = await new Promise((resolve) => {
      const child = spawn(process.execPath, [pwCli, "test"], {
        stdio: "inherit",
      });
      child.on("close", (code) => resolve(code ?? 1));
    });
  } finally {
    server.stdout.destroy();
    server.stderr.destroy();
    if (server.pid) {
      try {
        execFileSync("taskkill", ["/pid", String(server.pid), "/f", "/t"], {
          stdio: "ignore",
        });
      } catch {
        // already stopped
      }
    }
  }

  process.exit(exitCode);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
