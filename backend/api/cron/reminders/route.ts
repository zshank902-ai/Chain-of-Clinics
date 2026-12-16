import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@backend/services/auth";
import { runAutomatedDueReminders } from "@backend/services/reminders";
import { ROLES } from "@shared/types";

async function authorizeCronOrAdmin(request: NextRequest): Promise<boolean> {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization") ?? "";
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    return true;
  }

  const user = await getAuthenticatedUser({ preferredRoles: [ROLES.ADMIN] });
  return Boolean(user && user.role === ROLES.ADMIN);
}

async function handleRun(request: NextRequest) {
  const authorized = await authorizeCronOrAdmin(request);
  if (!authorized) {
    return NextResponse.json(
      { error: "Unauthorized. Provide Admin session or valid CRON_SECRET." },
      { status: 401 }
    );
  }

  const result = await runAutomatedDueReminders({ preferredChannel: "AUTO" });
  return NextResponse.json({
    ok: true,
    ranAt: new Date().toISOString(),
    ...result,
  });
}

export async function GET(request: NextRequest) {
  return handleRun(request);
}

export async function POST(request: NextRequest) {
  return handleRun(request);
}
