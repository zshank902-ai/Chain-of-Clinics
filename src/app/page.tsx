import { redirect } from "next/navigation";
import { HomeView } from "@frontend/portals/home/HomeView";
import { getAuthenticatedUser } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { formatLocalDate } from "@shared/date-utils";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.PATIENT] });
  if (user && user.role !== "PATIENT") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/");
  }

  const todayStr = formatLocalDate(new Date());
  const [clinics, doctorCount, todayAppointmentsCount] = await Promise.all([
    prisma.clinic.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      include: {
        _count: { select: { doctors: { where: { isActive: true } } } },
      },
    }),
    prisma.doctor.count({ where: { isActive: true } }),
    prisma.appointment.count({
      where: {
        appointmentDate: todayStr,
        status: { notIn: ["CANCELLED", "RESCHEDULED"] },
      },
    }),
  ]);

  return (
    <HomeView
      user={user}
      clinics={clinics}
      doctorCount={doctorCount}
      todayAppointmentsCount={todayAppointmentsCount}
    />
  );
}
