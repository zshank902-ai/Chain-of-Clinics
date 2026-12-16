import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { inferPortalRolesFromPath } from "@backend/services/session";
import { ROLE_HOME_PATH } from "@shared/types";
import { LoginForm } from "@frontend/portals/auth/LoginForm";

export const dynamic = "force-dynamic";

export default async function StaffLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextRoles = params.next ? inferPortalRolesFromPath(params.next) ?? [] : [];
  const user = await getAuthenticatedUser({
    preferredRoles: nextRoles,
    strictPreferredOnly: true,
  });

  if (user) {
    redirect(ROLE_HOME_PATH[user.role] ?? "/");
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)]">
      <AppHeader user={null} activePath="/staff/login" portalMode="STAFF" />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <LoginForm portal="STAFF" nextPath={params.next} />
      </main>
    </div>
  );
}
