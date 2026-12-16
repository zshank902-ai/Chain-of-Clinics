import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { formatLocalDate } from "@shared/date-utils";
import { DeskAccessError, getDeskQueueData } from "@backend/services/desk";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { DeskBoardClient, type DeskQueuePayload } from "@frontend/portals/desk/DeskBoardClient";

export const dynamic = "force-dynamic";

export default async function DeskPage() {
  const user = await getAuthenticatedUser({
    preferredRoles: [ROLES.FRONT_DESK, ROLES.ADMIN],
  });
  if (!user) {
    redirect("/staff/login?next=/desk");
  }
  if (user.role !== "FRONT_DESK" && user.role !== "ADMIN") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/staff/login");
  }

  const todayStr = formatLocalDate(new Date());
  let initialData: DeskQueuePayload;
  try {
    initialData = await getDeskQueueData({ user, date: todayStr });
  } catch (err) {
    if (err instanceof DeskAccessError) {
      redirect("/staff/login");
    }
    throw err;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FDF8F4]">
      <AppHeader user={user} activePath="/desk" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        <DeskBoardClient initialData={initialData} />
      </main>
    </div>
  );
}
