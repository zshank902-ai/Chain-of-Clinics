import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { ProfileClient } from "@frontend/portals/patient/ProfileClient";

export const dynamic = "force-dynamic";

export default async function PatientProfilePage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.PATIENT] });
  if (!user) {
    redirect("/login?next=/profile");
  }
  if (user.role !== "PATIENT") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/login");
  }
  if (!user.patientId) {
    redirect("/login");
  }

  const patient = await prisma.patient.findUnique({
    where: { id: user.patientId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phone: true,
      dateOfBirth: true,
      source: true,
    },
  });

  if (!patient) {
    redirect("/login");
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)]">
      <AppHeader user={user} activePath="/profile" />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <ProfileClient initialPatient={patient} />
      </main>
    </div>
  );
}
