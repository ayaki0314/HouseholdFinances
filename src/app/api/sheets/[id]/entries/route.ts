import type { NextRequest } from "next/server";
import { parseLineText } from "@/lib/lineParser";
import { MAX_OCCURRENCES, occurrences, parseSchedule } from "@/lib/recurring";
import { fileName } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { appendEntries, deleteEntry, readMonth, updateEntry } from "@/lib/server/sheets";
import {
  addRecurring,
  addSheetTitles,
  deleteRecurringForRow,
  getAccountTitles,
  getSheetTitles,
  updateRecurringForRow,
} from "@/lib/server/store";
import { parseEntryBody, parseRecurringBody, parseSimpleEntry, recurringEntry } from "@/lib/server/validate";
import { allowedTitles, yearOfName } from "@/lib/summary";

async function context(ctx: RouteContext<"/api/sheets/[id]/entries">) {
  const { id } = await ctx.params;
  const { session, auth } = await requireGoogle();
  const year = yearOfName(await fileName(auth, id));
  if (!year) throw new BadRequest("家計簿のスプレッドシートではありません");
  // 使える勘定科目 = 共通 + このスプレッドシート別 + 自分の個別（個別は使った時にシート別へ追加）
  const mine = await getAccountTitles(session.email);
  const rules = allowedTitles(mine.common, await getSheetTitles(id), mine.user.map((u) => u.name));
  return { id, session, auth, year, titles: rules.allowed, rules };
}

function monthNo(body: Record<string, unknown>) {
  const month = Number(body.month);
  const no = Number(body.no);
  if (!(month >= 1 && month <= 12) || !(no >= 1)) throw new BadRequest("月と No を指定してください");
  return { month, no };
}

/**
 * 追加。body の形：
 *  { mode: "expense" | "income", entry: { date, accountTitle?, content, amount } }
 *  { mode: "recurring", recurring: { kind, content, accountTitle?, amount, schedule } }
 *  { mode: "bulk", text }   ← LINE と同じ書き方のテキストをまとめて入れる
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, session, auth, year, titles, rules } = await context(ctx);
    const body = await req.json();

    if (body.mode === "bulk") {
      const text = String(body.text ?? "");
      if (!text.trim()) throw new BadRequest("テキストを貼り付けてください");
      const { entries, errors } = parseLineText(text, { isValidTitle: (t) => titles.has(t) });
      const wrongYear = entries.filter((e) => Number(e.date.slice(0, 4)) !== year);
      const ok = entries.filter((e) => Number(e.date.slice(0, 4)) === year);
      const all = [...errors, ...wrongYear.map((e) => ({ line: `${e.date} ${e.content}`, reason: `${year}年のスプレッドシートには入れられません` }))];
      if (ok.length) {
        await appendEntries(auth, id, ok);
        for (const e of ok) await addSheetTitles(id, rules.toRegister(e.accountTitle));
      }
      return json({ ok: true, added: ok.length, errors: all });
    }

    if (body.mode === "recurring") {
      const r = parseRecurringBody(body.recurring, titles);
      let schedule;
      try {
        schedule = parseSchedule(r.scheduleRaw);
      } catch (e) {
        throw new BadRequest((e as Error).message);
      }
      const dates = occurrences(schedule, year);
      if (!dates.length) throw new BadRequest(`${year}年の中に入れられる日付がありません（開始日・終了の月を確認してください）`);
      if (dates.length > MAX_OCCURRENCES) throw new BadRequest(`一度に入れられるのは ${MAX_OCCURRENCES} 件までです`);
      // スプレッドシートには金額つきで入れ、Firestore には金額を入れずに内容と日付だけ保存する
      await appendEntries(auth, id, dates.map((d) => recurringEntry(r.kind, d, r.content, r.accountTitle, r.amount)));
      if (r.kind === "expense") await addSheetTitles(id, rules.toRegister(r.accountTitle));
      await addRecurring(session.email, { kind: r.kind, content: r.content, accountTitle: r.accountTitle, schedule });
      return json({ ok: true, added: dates.length, first: dates[0], last: dates[dates.length - 1] });
    }

    const kind = body.mode === "income" ? "income" : "expense";
    const entry = parseSimpleEntry(body.entry, kind, titles, year);
    await appendEntries(auth, id, [entry]);
    if (kind === "expense") await addSheetTitles(id, rules.toRegister(entry.accountTitle));
    return json({ ok: true });
  });
}

/** 定期の列（収入（定期）・支出（定期））の行なら、対応する定期の種類を返す */
function fixedKind(r: { incomeFixed: string; expenseFixed: string }): "income" | "expense" | null {
  if (r.expenseFixed !== "0") return "expense";
  if (r.incomeFixed !== "0") return "income";
  return null;
}

async function rowOf(auth: Awaited<ReturnType<typeof context>>["auth"], id: string, month: number, no: number) {
  return (await readMonth(auth, id, month)).find((r) => r.no === no);
}

export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, session, auth, year, titles, rules } = await context(ctx);
    const body = await req.json();
    const { month, no } = monthNo(body);
    const entry = parseEntryBody(body.entry, titles, year);
    const before = await rowOf(auth, id, month, no);
    await updateEntry(auth, id, month, no, entry);
    await addSheetTitles(id, rules.toRegister(entry.accountTitle));
    // 定期の行の内容・勘定科目を直したら、Firestore の定期も合わせる
    const kind = before && fixedKind(before);
    if (before && kind && (before.content !== entry.content || before.accountTitle !== entry.accountTitle)) {
      await updateRecurringForRow(session.email, kind, before, entry);
    }
    return json({ ok: true });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, session, auth } = await context(ctx);
    const { month, no } = monthNo(await req.json());
    const before = await rowOf(auth, id, month, no);
    await deleteEntry(auth, id, month, no);
    // 定期の行を消したら、Firestore の定期も削除する（月末の通知にも含まれなくなる）
    const kind = before && fixedKind(before);
    if (before && kind) await deleteRecurringForRow(session.email, kind, before.content, before.accountTitle);
    return json({ ok: true });
  });
}
