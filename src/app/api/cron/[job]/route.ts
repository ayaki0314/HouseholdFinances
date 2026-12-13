import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { runCron, type CronJob } from "@/lib/server/cron";
import { env } from "@/lib/server/env";
import { handle, json } from "@/lib/server/http";

const JOBS: CronJob[] = ["recurring-end", "weekly", "month-end", "login-reminder"];

function authorized(req: NextRequest) {
  const given = Buffer.from(req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "");
  const expected = Buffer.from(env.cronSecret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Cloud Scheduler から POST /api/cron/<job>（Authorization: Bearer CRON_SECRET） */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/cron/[job]">) {
  const { job } = await ctx.params;
  if (!authorized(req)) return json({ error: "unauthorized" }, 401);
  if (!JOBS.includes(job as CronJob)) return json({ error: "unknown job" }, 404);
  return handle(async () => json(await runCron(job as CronJob)));
}
