import { prisma } from "../backend/services/db";
import { addDays, formatLocalDate } from "../shared/date-utils";

async function main() {
  const [clinicCount, doctorCount, patientCount, userCounts] = await Promise.all([
    prisma.clinic.count(),
    prisma.doctor.count(),
    prisma.patient.count(),
    prisma.user.groupBy({
      by: ["role"],
      _count: { _all: true },
    }),
  ]);

  const roleMap = Object.fromEntries(userCounts.map((r) => [r.role, r._count._all]));

  console.log("DB Row Counts:");
  console.log("  Clinics:", clinicCount);
  console.log("  Doctors:", doctorCount);
  console.log("  Patients:", patientCount);
  console.log("  Users by role:", JSON.stringify(roleMap));

  if (clinicCount !== 5) throw new Error(`Expected 5 clinics, got ${clinicCount}`);
  if (doctorCount !== 22) throw new Error(`Expected 22 doctors, got ${doctorCount}`);
  if (patientCount < 150) throw new Error(`Expected >= 150 patients, got ${patientCount}`);
  if (roleMap.ADMIN !== 1 || roleMap.FRONT_DESK !== 5 || roleMap.DOCTOR !== 22 || roleMap.PATIENT < 5) {
    throw new Error(`Unexpected role counts: ${JSON.stringify(roleMap)}`);
  }

  const today = new Date();
  const yesterdayStr = formatLocalDate(addDays(today, -1));
  const sixtyDaysAgoStr = formatLocalDate(addDays(today, -60));

  const historicalStats = await prisma.appointment.groupBy({
    by: ["status"],
    where: {
      appointmentDate: { gte: sixtyDaysAgoStr, lte: yesterdayStr },
    },
    _count: { _all: true },
  });

  const totalHistorical = historicalStats.reduce((sum, s) => sum + s._count._all, 0);
  const noShowCount = historicalStats.find((s) => s.status === "NO_SHOW")?._count._all ?? 0;
  const noShowRate = totalHistorical > 0 ? (noShowCount / totalHistorical) * 100 : 0;

  console.log(`Historical appointments (past 60d): ${totalHistorical}`);
  console.log(`Historical no-shows: ${noShowCount} (${noShowRate.toFixed(1)}%)`);

  if (totalHistorical < 1200) {
    throw new Error(`Expected >= 1200 historical appointments, got ${totalHistorical}`);
  }
  if (noShowRate < 15 || noShowRate > 21) {
    throw new Error(`Expected ~18% no-show rate, got ${noShowRate.toFixed(1)}%`);
  }

  console.log("\nVERIFICATION GATE 2 (DB COUNTS & BASELINE): PASSED");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
