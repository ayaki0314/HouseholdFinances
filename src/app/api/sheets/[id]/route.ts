import type { NextRequest } from "next/server";
import { fileName } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { handle, json } from "@/lib/server/http";
import { readYear } from "@/lib/server/sheets";
import { summarizeMonth, summarizeYear, yearOfName } from "@/lib/summary";

/** 1 年分の input を読み、月毎の集計と行データを返す */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/sheets/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { auth } = await requireGoogle();
    const [name, months] = await Promise.all([fileName(auth, id), readYear(auth, id)]);
    const summaries = Object.entries(months).map(([m, rows]) => summarizeMonth(Number(m), rows));
    return json({ id, name, year: yearOfName(name), months, summaries, total: summarizeYear(summaries) });
  });
}
