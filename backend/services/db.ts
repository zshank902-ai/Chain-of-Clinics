import path from "node:path";
import Database from "better-sqlite3";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "@/generated/prisma/client";

function resolveDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL ?? "file:./dev.db";
  if (raw === ":memory:") return raw;
  const cleaned = raw.replace(/^file:/, "");
  const absolutePath = path.isAbsolute(cleaned)
    ? cleaned
    : path.resolve(process.cwd(), cleaned);
  return `file:${absolutePath}`;
}

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function ensureSqliteWalMode(dbUrl: string): void {
  if (dbUrl === ":memory:") return;
  const filePath = dbUrl.replace(/^file:/, "");
  try {
    const db = new Database(filePath, { timeout: 5000 });
    db.pragma("journal_mode = WAL");
    db.pragma("foreign_keys = ON");
    db.close();
  } catch {
    // Skip if file does not exist yet (e.g., before initial migrate)
  }
}

function createPrismaClient(): PrismaClient {
  const url = resolveDatabaseUrl();
  ensureSqliteWalMode(url);
  const adapter = new PrismaBetterSqlite3({
    url,
    timeout: 5000,
  });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
