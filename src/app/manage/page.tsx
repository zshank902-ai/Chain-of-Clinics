import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { ManageBookingClient } from "@frontend/portals/patient/ManageBookingClient";

export const dynamic = "force-dynamic";

export default async function ManagePage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  const [user, params] = await Promise.all([
    getAuthenticatedUser({ preferredRoles: [ROLES.PATIENT] }),
    searchParams,
  ]);
  if (user && user.role !== "PATIENT") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/");
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)]">
      <AppHeader user={user} activePath="/manage" />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
        <ManageBookingClient initialCode={params.code} />
      </main>
    </div>
  );
}
