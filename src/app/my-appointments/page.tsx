import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { PatientAppointmentsClient } from "@frontend/portals/patient/PatientAppointmentsClient";

export const dynamic = "force-dynamic";

export default async function MyAppointmentsPage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.PATIENT] });
  if (!user) {
    redirect("/login?next=/my-appointments");
  }
  if (user.role !== "PATIENT") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/login");
  }
  if (!user.patientId) {
    redirect("/login");
  }

  const appointments = await prisma.appointment.findMany({
    where: { patientId: user.patientId },
    include: {
      clinic: { select: { name: true, address: true, phone: true } },
      doctor: { select: { name: true, specialty: true } },
      reminderLogs: {
        orderBy: { createdAt: "desc" },
        take: 2,
        select: {
          id: true,
          channel: true,
          windowType: true,
          status: true,
          messagePreview: true,
          sentAt: true,
        },
      },
    },
    orderBy: [{ appointmentDate: "desc" }, { startTime: "asc" }],
    take: 100,
  });

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)]">
      <AppHeader user={user} activePath="/my-appointments" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <PatientAppointmentsClient initialAppointments={appointments} />
      </main>
    </div>
  );
}
