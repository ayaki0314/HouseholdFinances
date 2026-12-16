import type { NextRequest } from "next/server";
import { parseLineText } from "@/lib/lineParser";
import { occurrences, parseSchedule } from "@/lib/recurring";
import { fileName } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { addRecurringToSheet } from "@/lib/server/recurringService";
import { appendEntries, deleteEntry, readMonthFull, rowOf, updateEntry } from "@/lib/server/sheets";
import { addSheetTitles, findRecurringForRow, getAccountTitles, getSheetTitles } from "@/lib/server/store";
import { parseEntryBody, parseRecurringBody, parseSimpleEntry, parseSlotAmounts } from "@/lib/server/validate";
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
 *  { mode: "recurring", recurring: { kind, content, accountTitle?, amounts: { "2026-01-31": "50,000", … }, schedule } }  ← 金額は日付ごと（空欄は金額なしの枠）
 *  { mode: "bulk", text }   ← LINE と同じ書き方のテキストをまとめて入れる（テキスト入力）
 */
export async function POST(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, session, auth, year, titles, rules } = await context(ctx);
    const body = await req.json();

    if (body.mode === "bulk") {
      const text = String(body.text ?? "");
      if (!text.trim()) throw new BadRequest("テキストを貼り付けてください");
      const { entries, recurrings, errors } = parseLineText(text, { isValidTitle: (t) => titles.has(t) });
      const ok = entries.filter((e) => Number(e.date.slice(0, 4)) === year);
      const all = [
        ...errors,
        ...entries.filter((e) => Number(e.date.slice(0, 4)) !== year).map((e) => ({ line: `${e.date} ${e.content}`, reason: `${year}年のスプレッドシートには入れられません` })),
      ];
      if (ok.length) {
        await appendEntries(auth, id, ok);
        for (const e of ok) await addSheetTitles(id, rules.toRegister(e.accountTitle));
      }
      let addedRecurring = 0;
      for (const r of recurrings) {
        try {
          await addRecurringToSheet(auth, id, session.email, year, r, rules.toRegister);
          addedRecurring++;
        } catch (e) {
          all.push({ line: `定期 ${r.content}`, reason: (e as Error).message });
        }
      }
      return json({ ok: true, added: ok.length + addedRecurring, errors: all });
    }

    if (body.mode === "recurring") {
      const r = parseRecurringBody(body.recurring, titles);
      let schedule;
      try {
        schedule = parseSchedule(r.scheduleRaw);
      } catch (e) {
        throw new BadRequest((e as Error).message);
      }
      const amounts = parseSlotAmounts(r.amountsRaw, occurrences(schedule, year));
      const dates = await addRecurringToSheet(auth, id, session.email, year, { kind: r.kind, content: r.content, accountTitle: r.accountTitle, amounts, schedule }, rules.toRegister);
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

/** 定期の一覧に登録されている行は、収支入力ではなく「定期一覧」から編集・削除する */
async function assertNotRegisteredRecurring(
  email: string,
  r: { incomeFixed: string; expenseFixed: string; content: string; accountTitle: string },
) {
  const kind = fixedKind(r);
  if (kind && (await findRecurringForRow(email, kind, r.content, r.accountTitle)).length) {
    throw new BadRequest("定期の行です。「定期一覧」から編集・削除してください");
  }
}

export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, session, auth, year, titles, rules } = await context(ctx);
    const body = await req.json();
    const { month, no } = monthNo(body);
    const entry = parseEntryBody(body.entry, titles, year);
    const rows = await readMonthFull(auth, id, month);
    const before = rowOf(rows, no);
    if (!before) throw new BadRequest(`No.${no} の行が見つかりません`);
    await assertNotRegisteredRecurring(session.email, before);
    await updateEntry(auth, id, month, no, entry, rows);
    await addSheetTitles(id, rules.toRegister(entry.accountTitle));
    return json({ ok: true });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, session, auth } = await context(ctx);
    const { month, no } = monthNo(await req.json());
    const rows = await readMonthFull(auth, id, month);
    const before = rowOf(rows, no);
    if (!before) throw new BadRequest(`No.${no} の行が見つかりません`);
    await assertNotRegisteredRecurring(session.email, before);
    await deleteEntry(auth, id, month, no, rows);
    return json({ ok: true });
  });
}
