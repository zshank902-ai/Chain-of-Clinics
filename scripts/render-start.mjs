import "dotenv/config";
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

function resolveSqlitePath() {
  const raw = process.env.DATABASE_URL?.trim() || "file:./dev.db";
  const cleaned = raw.replace(/^file:/, "");
  return path.isAbsolute(cleaned) ? cleaned : path.resolve(process.cwd(), cleaned);
}

function main() {
  const dbPath = resolveSqlitePath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const childEnv = {
    ...process.env,
    DATABASE_URL: `file:${dbPath}`,
  };

  if (!childEnv.AUTH_SECRET || childEnv.AUTH_SECRET.length < 32) {
    console.warn(
      "[render-start] WARNING: AUTH_SECRET missing or <32 chars; generated temporary per-boot secret. Set AUTH_SECRET in Render env vars for persistent logins across restarts."
    );
    childEnv.AUTH_SECRET = crypto.randomBytes(32).toString("hex");
  }

  const prismaBin = path.resolve(process.cwd(), "node_modules/prisma/build/index.js");
  const tsxBin = path.resolve(process.cwd(), "node_modules/tsx/dist/cli.mjs");
  const nextBin = path.resolve(process.cwd(), "node_modules/next/dist/bin/next");

  console.log(`[render-start] Applying Prisma migrations to ${dbPath}...`);
  execFileSync(
    process.execPath,
    [prismaBin, "migrate", "deploy", "--config", "prisma7.config.ts"],
    { stdio: "inherit", env: childEnv }
  );

  let clinicCount = 0;
  const db = new Database(dbPath, { readonly: true });
  try {
    const tableRow = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='Clinic'")
      .get();
    if (tableRow) {
      const row = db.prepare("SELECT COUNT(*) AS count FROM Clinic").get();
      clinicCount = Number(row?.count ?? 0);
    }
  } finally {
    db.close();
  }

  if (clinicCount === 0) {
    console.log("[render-start] Empty database detected; running initial seed...");
    execFileSync(process.execPath, [tsxBin, "prisma/seed.ts"], {
      stdio: "inherit",
      env: childEnv,
    });
  } else {
    console.log(`[render-start] Database already seeded (${clinicCount} clinics).`);
  }

  const port = String(childEnv.PORT || "3000");
  const host = childEnv.BIND_HOST || "0.0.0.0";
  console.log(
    `[render-start] Starting Next.js on http://${host}:${port} (env HOSTNAME=${process.env.HOSTNAME ?? "unset"})...`
  );

  const server = spawn(process.execPath, [nextBin, "start", "-H", host, "-p", port], {
    stdio: "inherit",
    env: childEnv,
  });

  const forwardSignal = (signal) => {
    if (!server.killed) server.kill(signal);
  };
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  server.on("exit", (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 0);
  });
}

main();
