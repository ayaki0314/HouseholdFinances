import type { NextRequest } from "next/server";
import { parseLineText } from "@/lib/lineParser";
import { occurrences, parseSchedule, registeredKindOfRow } from "@/lib/recurring";
import { fileName } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { addRecurringToSheet } from "@/lib/server/recurringService";
import { appendEntries, deleteEntry, readMonthFull, rowOf, updateEntry } from "@/lib/server/sheets";
import { addSheetTitles, getAccountTitles, getSheetTitles, listRecurring } from "@/lib/server/store";
import { parseEntryBody, parseRecurringBody, parseSimpleEntry, parseSlotAmounts, slotAmount } from "@/lib/server/validate";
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

/** 登録中の定期で作られた行なら、その種類 */
async function recurringKindOf(email: string, spreadsheetId: string, r: Parameters<typeof registeredKindOfRow>[1]) {
  return registeredKindOfRow(await listRecurring(email, false), r, spreadsheetId);
}

export async function PATCH(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, session, auth, year, titles, rules } = await context(ctx);
    const body = await req.json();
    const { month, no } = monthNo(body);
    const rows = await readMonthFull(auth, id, month);
    const before = rowOf(rows, no);
    if (!before) throw new BadRequest(`No.${no} の行が見つかりません`);
    // 登録中の定期で作られた行は、金額だけ変えられる（日付・内容・勘定科目はそのまま。定期一覧との結び付きを保つ）
    const kind = await recurringKindOf(session.email, id, before);
    if (kind) {
      const col = kind === "income" ? "incomeFixed" : "expenseFixed";
      const amount = slotAmount((body.entry ?? {})[col]);
      await updateEntry(auth, id, month, no, {
        date: before.date,
        accountTitle: before.accountTitle,
        content: before.content,
        incomeTemp: "0",
        expense: "0",
        incomeFixed: kind === "income" ? amount : "0",
        expenseFixed: kind === "expense" ? amount : "0",
      }, rows);
      return json({ ok: true });
    }
    const entry = parseEntryBody(body.entry, titles, year);
    await updateEntry(auth, id, month, no, entry, rows);
    await addSheetTitles(id, rules.toRegister(entry.accountTitle));
    return json({ ok: true });
  });
}

export async function DELETE(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]/entries">) {
  return handleWithValidation(async () => {
    const { id, auth } = await context(ctx);
    const { month, no } = monthNo(await req.json());
    const rows = await readMonthFull(auth, id, month);
    const before = rowOf(rows, no);
    if (!before) throw new BadRequest(`No.${no} の行が見つかりません`);
    // 登録中の定期で作られた行も、1 行だけ消せる（定期一覧には残り、その日付の枠は行が無い状態になる）
    await deleteEntry(auth, id, month, no, rows);
    return json({ ok: true });
  });
}
