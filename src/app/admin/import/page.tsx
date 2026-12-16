import { redirect } from "next/navigation";
import { AppHeader } from "@frontend/components/AppHeader";
import { getAuthenticatedUser } from "@backend/services/auth";
import { prisma } from "@backend/services/db";
import { ROLE_HOME_PATH, ROLES } from "@shared/types";
import { CsvImportClient } from "@frontend/portals/admin/CsvImportClient";

export const dynamic = "force-dynamic";

export default async function AdminImportPage() {
  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.ADMIN] });
  if (!user) {
    redirect("/staff/login?next=/admin/import");
  }
  if (user.role !== "ADMIN") {
    redirect(ROLE_HOME_PATH[user.role] ?? "/staff/login");
  }

  const batches = await prisma.importBatch.findMany({
    include: {
      uploadedBy: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 25,
  });

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F8F6]">
      <AppHeader user={user} activePath="/admin/import" />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6">
        <CsvImportClient
          initialBatches={batches.map((b) => ({
            ...b,
            createdAt: b.createdAt.toISOString(),
          }))}
        />
      </main>
    </div>
  );
}
