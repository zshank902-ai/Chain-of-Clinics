import { prisma } from "../backend/services/db";

async function main() {
  const clinicCount = await prisma.clinic.count();
  const indexes = await prisma.$queryRaw<Array<{ name: string; sql: string }>>`
    SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_active_doctor_slot'
  `;

  if (indexes.length !== 1) {
    throw new Error("Expected idx_active_doctor_slot index to exist in SQLite");
  }

  console.log("✓ PrismaBetterSqlite3 connected cleanly. Clinic count:", clinicCount);
  console.log("✓ Verified live index via Prisma:", indexes[0].name);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
