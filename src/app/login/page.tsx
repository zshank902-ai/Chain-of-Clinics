import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { LoginForm } from "@frontend/portals/auth/LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const [user, params] = await Promise.all([
    getAuthenticatedUser({
      preferredRoles: [ROLES.PATIENT],
      strictPreferredOnly: true,
    }),
    searchParams,
  ]);

  if (user) {
    redirect(ROLE_HOME_PATH[user.role] ?? "/");
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)]">
      <AppHeader user={null} activePath="/login" portalMode="PATIENT" />
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <LoginForm portal="PATIENT" nextPath={params.next} />
      </main>
    </div>
  );
}
