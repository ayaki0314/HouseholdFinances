import type { NextRequest } from "next/server";
import { addDaysIso, todayIso } from "@/lib/date";
import { occurrences, parseSchedule, rowsOfItem, startMonthOf } from "@/lib/recurring";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { addRecurringToSheetRows, assertNoOverlap, titleRules } from "@/lib/server/recurringService";
import { deleteRecurringRows, findRecurringRows, renameRecurringRows } from "@/lib/server/sheets";
import { addSheetTitles, deleteRecurring, getRecurring, listRecurring, stopRecurring, updateRecurring } from "@/lib/server/store";
import { normalizeAmount } from "@/lib/amount";

/** 登録中の定期（内容と時期だけ。金額は保存していない） */
export async function GET() {
  return handleWithValidation(async () => {
    const { session } = await requireGoogle();
    return json({ items: await listRecurring(session.email, false) });
  });
}

/**
 * 定期の編集。
 *  - 時期（開始の月・終了の月・間隔など）が変わるときは、スプレッドシートの定期の行を全部消して、新しい時期で入れ直す。
 *    金額は、入力があればそれ、なければ今ある行の金額（いちばん新しい日付の行）を使う
 *  - 時期が同じなら、内容・勘定科目だけを直す（金額と日付はそのまま）。金額を入れたときは入れ直す
 */
export async function PATCH(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const item = await getRecurring(session.email, String(body.id ?? ""));
    if (item.stoppedAt) throw new BadRequest("停止済みの定期は編集できません。削除して登録し直してください");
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
    if (startMonthOf(schedule).slice(0, 4) !== String(item.year)) throw new BadRequest(`開始の月は${item.year}年にしてください`);
    const rawAmount = String(body.amount ?? "").trim();
    const given = rawAmount ? normalizeAmount(rawAmount) : null;
    if (rawAmount && (given === null || given === "0")) throw new BadRequest(`金額「${rawAmount}」が読み取れません`);
    const sameSchedule = JSON.stringify(schedule) === JSON.stringify(parseSchedule(item.schedule));

    // 同じ内容・科目の別の定期と日付が重なるときは断る。行を探すときも、この定期の日付の行だけを対象にする
    await assertNoOverlap(session.email, item.spreadsheetId, { kind: item.kind, content, accountTitle, dates: occurrences(schedule, item.year) }, item.id);
    const refs = rowsOfItem(await findRecurringRows(auth, item.spreadsheetId, item.kind, item.content, item.accountTitle), item);
    let added = 0;
    if (sameSchedule && !given) {
      await renameRecurringRows(auth, item.spreadsheetId, refs, { content, accountTitle });
    } else {
      const latest = [...refs].sort((a, b) => b.date.localeCompare(a.date))[0];
      const amount = given ?? latest?.amount;
      if (!amount) throw new BadRequest("今ある行が見つからないので、金額を入れてください");
      // 古い行を全部消して、新しい時期で入れ直す
      await deleteRecurringRows(auth, item.spreadsheetId, refs, "0000-00-00");
      added = await addRecurringToSheetRows(auth, item.spreadsheetId, item.year, { kind: item.kind, content, accountTitle, amount, schedule }, "0000-00-00");
    }
    if (item.kind === "expense") await addSheetTitles(item.spreadsheetId, rules.toRegister(accountTitle));
    await updateRecurring(session.email, item.id, { content, accountTitle, schedule });
    return json({ ok: true, added });
  });
}

/** 定期の停止。停止した日の翌日以降の行をスプレッドシートから消し、Firestore には停止済みの印を付ける（一覧には残る） */
export async function PUT(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const item = await getRecurring(session.email, String(body.id ?? ""));
    if (item.stoppedAt) throw new BadRequest("すでに停止しています");
    const today = todayIso();
    let removed = 0;
    if (item.spreadsheetId) {
      const refs = rowsOfItem(await findRecurringRows(auth, item.spreadsheetId, item.kind, item.content, item.accountTitle), item);
      removed = await deleteRecurringRows(auth, item.spreadsheetId, refs, addDaysIso(today, 1));
    }
    await stopRecurring(session.email, item.id, today);
    return json({ ok: true, removed });
  });
}

/**
 * 定期の削除。
 *  - 停止済みの定期：Firestore から完全に消す（スプレッドシートは触らない）
 *  - それ以外：removeRows が true なら、今日以降に入れ済みの行もスプレッドシートから消す
 */
export async function DELETE(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const item = await getRecurring(session.email, String(body.id ?? ""));
    let removed = 0;
    if (!item.stoppedAt && body.removeRows && item.spreadsheetId) {
      const refs = rowsOfItem(await findRecurringRows(auth, item.spreadsheetId, item.kind, item.content, item.accountTitle), item);
      removed = await deleteRecurringRows(auth, item.spreadsheetId, refs, todayIso());
    }
    await deleteRecurring(session.email, item.id);
    return json({ ok: true, removed });
  });
}
