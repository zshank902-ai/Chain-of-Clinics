import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { computeAdminAnalytics } from "@backend/services/analytics";
import { getAuthenticatedUser } from "@backend/services/auth";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { AdminAnalyticsClient } from "@frontend/portals/admin/AdminAnalyticsClient";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.ADMIN] });
  if (!user) {
    redirect("/staff/login?next=/admin");
  }
  if (user.role !== "ADMIN") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/staff/login");
  }

  const initialData = await computeAdminAnalytics("all");

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F8F6]">
      <AppHeader user={user} activePath="/admin" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <AdminAnalyticsClient initialData={initialData} />
      </main>
    </div>
  );
}
