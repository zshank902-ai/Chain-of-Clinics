import { redirect } from "next/navigation";
import { getAuthenticatedUser } from "@backend/services/auth";
import { ROLE_HOME_PATH } from "@shared/types";

export const dynamic = "force-dynamic";

export default async function StaffIndexPage() {
  const user = await getAuthenticatedUser();
  if (!user) {
    redirect("/staff/login");
  }
  redirect(ROLE_HOME_PATH[user.role] ?? "/");
}
