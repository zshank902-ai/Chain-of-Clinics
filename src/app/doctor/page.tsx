import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { formatLocalDate } from "@shared/date-utils";
import { getDoctorDayData } from "@backend/services/doctor";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { DoctorDayClient } from "@frontend/portals/doctor/DoctorDayClient";

export const dynamic = "force-dynamic";

export default async function DoctorPage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.DOCTOR] });
  if (!user) {
    redirect("/staff/login?next=/doctor");
  }
  if (user.role !== "DOCTOR") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/staff/login");
  }
  if (!user.doctorId) {
    redirect("/staff/login");
  }

  const todayStr = formatLocalDate(new Date());
  const initialData = await getDoctorDayData(user.doctorId, todayStr);

  if (!initialData) {
    redirect("/staff/login");
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7FF]">
      <AppHeader user={user} activePath="/doctor" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        <DoctorDayClient initialData={initialData} />
      </main>
    </div>
  );
}
