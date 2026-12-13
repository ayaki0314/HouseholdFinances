import type { NextRequest } from "next/server";
import { todayIso } from "@/lib/date";
import { parseSchedule } from "@/lib/recurring";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { addRecurringToSheetRows, titleRules } from "@/lib/server/recurringService";
import { deleteRecurringRows, findRecurringRows, renameRecurringRows } from "@/lib/server/sheets";
import { addSheetTitles, deleteRecurring, getRecurring, listRecurring, updateRecurring } from "@/lib/server/store";
import { normalizeAmount } from "@/lib/amount";

/** 登録中の定期（内容と時期だけ。金額は保存していない） */
export async function GET() {
  return handleWithValidation(async () => {
    const { session } = await requireGoogle();
    return json({ items: await listRecurring(session.email) });
  });
}

/**
 * 定期の編集。
 *  - 金額を空にすると、内容・勘定科目だけを直す（行の金額と日付はそのまま。時期は変えられない）
 *  - 金額を入れると、今日以降の行を消して、新しい内容・金額・時期で入れ直す（過去の行は残す）
 */
export async function PATCH(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const item = await getRecurring(session.email, String(body.id ?? ""));
    if (!item.spreadsheetId || !item.year) throw new BadRequest("この定期は入れ先のスプレッドシートが分かりません。削除して登録し直してください");
    const content = String(body.content ?? "").trim().slice(0, 200);
    if (!content) throw new BadRequest("内容を入れてください");
    const rules = await titleRules(session.email, item.spreadsheetId);
    const accountTitle = item.kind === "income" ? item.accountTitle : String(body.accountTitle ?? "").trim();
    if (item.kind === "expense" && !rules.allowed.has(accountTitle)) throw new BadRequest(`勘定科目「${accountTitle}」は登録されていません`);
    let schedule;
    try {
      schedule = parseSchedule(body.schedule);
    } catch (e) {
      throw new BadRequest((e as Error).message);
    }
    const rawAmount = String(body.amount ?? "").trim();
    const amount = rawAmount ? normalizeAmount(rawAmount) : null;
    if (rawAmount && (amount === null || amount === "0")) throw new BadRequest(`金額「${rawAmount}」が読み取れません`);
    const sameSchedule = JSON.stringify(schedule) === JSON.stringify(item.schedule);
    if (!amount && !sameSchedule) throw new BadRequest("時期を変えるときは、金額も入れてください（金額は保存していないため）");

    const today = todayIso();
    const refs = await findRecurringRows(auth, item.spreadsheetId, item.kind, item.content, item.accountTitle);
    let added = 0;
    if (!amount) {
      await renameRecurringRows(auth, item.spreadsheetId, refs, { content, accountTitle });
    } else {
      // 過去の行は名前だけ直し、今日以降の行は消して入れ直す（先に名前を直さないと、消したあとに行の位置がずれる）
      await renameRecurringRows(auth, item.spreadsheetId, refs.filter((r) => r.date < today), { content, accountTitle });
      await deleteRecurringRows(auth, item.spreadsheetId, refs, today);
      added = await addRecurringToSheetRows(auth, item.spreadsheetId, item.year, { kind: item.kind, content, accountTitle, amount, schedule }, today);
    }
    if (item.kind === "expense") await addSheetTitles(item.spreadsheetId, rules.toRegister(accountTitle));
    await updateRecurring(session.email, item.id, { content, accountTitle, schedule });
    return json({ ok: true, added });
  });
}

/** 定期の削除。removeRows が true なら、今日以降に入れ済みの行もスプレッドシートから消す */
export async function DELETE(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const item = await getRecurring(session.email, String(body.id ?? ""));
    let removed = 0;
    if (body.removeRows && item.spreadsheetId) {
      const refs = await findRecurringRows(auth, item.spreadsheetId, item.kind, item.content, item.accountTitle);
      removed = await deleteRecurringRows(auth, item.spreadsheetId, refs, todayIso());
    }
    await deleteRecurring(session.email, item.id);
    return json({ ok: true, removed });
  });
}
