import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { formatLocalDate } from "@shared/date-utils";
import { getAvailableSlots } from "@backend/services/slots";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { BookingWizard } from "@frontend/portals/patient/BookingWizard";

export const dynamic = "force-dynamic";

export default async function BookPage({
  searchParams,
}: {
  searchParams: Promise<{ clinicId?: string }>;
}) {
  const [user, params] = await Promise.all([
    getAuthenticatedUser({ preferredRoles: [ROLES.PATIENT] }),
    searchParams,
  ]);
  if (!user) {
    const nextTarget = params.clinicId
      ? `/book?clinicId=${encodeURIComponent(params.clinicId)}`
      : "/book";
    redirect(`/login?next=${encodeURIComponent(nextTarget)}`);
  }
  if (user.role !== "PATIENT") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/");
  }
  if (!user.patientId) {
    redirect("/login");
  }

  const initialDate = formatLocalDate(new Date());
  const [clinics, allDoctors, loggedInPatient] = await Promise.all([
    prisma.clinic.findMany({
      where: { isActive: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, address: true, phone: true },
    }),
    prisma.doctor.findMany({
      where: { isActive: true },
      select: { specialty: true },
    }),
    prisma.patient.findUnique({
      where: { id: user.patientId },
      select: { fullName: true, phone: true, email: true },
    }),
  ]);

  if (!loggedInPatient) {
    redirect("/login");
  }

  const initialClinicId =
    params.clinicId && clinics.some((c) => c.id === params.clinicId)
      ? params.clinicId
      : "";
  const initialDoctors = await getAvailableSlots({
    date: initialDate,
    ...(initialClinicId ? { clinicId: initialClinicId } : {}),
  });

  const specialties = Array.from(new Set(allDoctors.map((d) => d.specialty))).sort();

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)]">
      <AppHeader user={user} activePath="/book" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <BookingWizard
          clinics={clinics}
          specialties={specialties}
          initialDate={initialDate}
          initialClinicId={initialClinicId}
          initialDoctors={initialDoctors}
          loggedInPatient={loggedInPatient}
        />
      </main>
    </div>
  );
}
