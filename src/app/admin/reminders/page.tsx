import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { getReminderDashboardData } from "@backend/services/reminders";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { RemindersClient } from "@frontend/portals/admin/RemindersClient";

export const dynamic = "force-dynamic";

export default async function AdminRemindersPage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.ADMIN] });
  if (!user) {
    redirect("/staff/login?next=/admin/reminders");
  }
  if (user.role !== "ADMIN") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/staff/login");
  }

  const initialData = await getReminderDashboardData();

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F8F6]">
      <AppHeader user={user} activePath="/admin/reminders" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <RemindersClient initialData={initialData} />
      </main>
    </div>
  );
}
