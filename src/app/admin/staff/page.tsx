import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { StaffManagerClient } from "@frontend/portals/admin/StaffManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminStaffPage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.ADMIN] });
  if (!user) {
    redirect("/staff/login?next=/admin/staff");
  }
  if (user.role !== "ADMIN") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/staff/login");
  }

  const [clinics, doctors, frontDeskUsers] = await Promise.all([
    prisma.clinic.findMany({
      orderBy: { code: "asc" },
      include: { _count: { select: { doctors: true } } },
    }),
    prisma.doctor.findMany({
      include: {
        clinic: { select: { id: true, name: true, code: true } },
        schedules: { orderBy: { dayOfWeek: "asc" } },
        users: { select: { email: true } },
      },
      orderBy: [{ clinic: { code: "asc" } }, { name: "asc" }],
    }),
    prisma.user.findMany({
      where: { role: ROLES.FRONT_DESK },
      select: {
        id: true,
        name: true,
        email: true,
        clinicId: true,
        isActive: true,
        clinic: { select: { id: true, name: true, code: true } },
      },
      orderBy: [{ clinic: { code: "asc" } }, { name: "asc" }],
    }),
  ]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F8F6]">
      <AppHeader user={user} activePath="/admin/staff" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <StaffManagerClient
          initialClinics={clinics}
          initialDoctors={doctors}
          initialFrontDeskUsers={frontDeskUsers}
        />
      </main>
    </div>
  );
}
