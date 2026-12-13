import type { NextRequest } from "next/server";
import { fileName } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { handle, json } from "@/lib/server/http";
import { readMonth, readYearSummaries } from "@/lib/server/sheets";
import { yearOfName } from "@/lib/summary";

/**
 * 通常は 1 年分の月別集計だけを返す（output シートを 1 回読むだけ）。
 * ?month=3 のときだけ、その月の input の行を返す（収支入力の月詳細用）。
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { auth } = await requireGoogle();
    const month = Number(req.nextUrl.searchParams.get("month"));
    if (month >= 1 && month <= 12) return json({ rows: await readMonth(auth, id, month) });
    const [name, { summaries, total }] = await Promise.all([fileName(auth, id), readYearSummaries(auth, id)]);
    return json({ id, name, year: yearOfName(name), summaries, total });
  });
}
