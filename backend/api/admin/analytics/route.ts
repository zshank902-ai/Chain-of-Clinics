import { NextRequest, NextResponse } from "next/server";
import { computeAdminAnalytics, type AnalyticsRange } from "@backend/services/analytics";
import { requireAuth } from "@backend/services/auth";
import { ROLES } from "@shared/types";

const VALID_RANGES = new Set<AnalyticsRange>([
  "7d",
  "30d",
  "60d",
  "upcoming",
  "all",
]);

export async function GET(request: NextRequest) {
  const auth = await requireAuth([ROLES.ADMIN]);
  if (!auth.ok) return auth.response;

  const rawRange = (new URL(request.url).searchParams.get("range") ?? "60d") as AnalyticsRange;
  const range: AnalyticsRange = VALID_RANGES.has(rawRange) ? rawRange : "60d";

  const summary = await computeAdminAnalytics(range);
  return NextResponse.json(summary);
}
