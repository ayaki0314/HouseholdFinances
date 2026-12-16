import type { NextRequest } from "next/server";
import { todayIso } from "@/lib/date";
import { assignSlotRows, isDeletedSlot, occurrences, parseSchedule, slotDates, startMonthOf, type RecurringItem } from "@/lib/recurring";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { titleRules } from "@/lib/server/recurringService";
import {
  deleteRecurringRows,
  findRecurringRows,
  renameRecurringRows,
  setRecurringAmounts,
  appendEntries,
  type RecurringRowRef,
} from "@/lib/server/sheets";
import { listYearFiles } from "@/lib/server/drive";
import { addSheetTitles, deleteRecurring, getRecurring, getUser, listRecurring, listSharedRecurring, stopRecurring, resumeRecurring, updateRecurring } from "@/lib/server/store";
import { parseSlotAmounts, recurringEntry } from "@/lib/server/validate";
import type { OAuth2Client } from "google-auth-library";

const monthsOf = (dates: string[]) => [...new Set(dates.map((d) => Number(d.slice(5, 7))))].sort((a, b) => a - b);

/** 定期の枠（日付）に当たるスプレッドシートの行。同じ内容・科目の定期があっても、登録順で見分ける */
async function slotRowsOf(auth: OAuth2Client, item: RecurringItem, email: string, extraDates: string[] = []) {
  if (!item.spreadsheetId) return new Map<string, RecurringRowRef>();
  const dates = [...new Set([...slotDates(item), ...extraDates])];
  const refs = await findRecurringRows(auth, item.spreadsheetId, item.kind, item.content, item.accountTitle, monthsOf(dates));
  return assignSlotRows(await listRecurring(email, false), item, refs);
}

/** 通信エラーではなく「スプレッドシートが見つからない」ときだけ true（削除したシートの定期も、一覧から消せるように） */
function isNotFound(e: unknown) {
  const code = (e as { code?: number; status?: number }).code ?? (e as { status?: number }).status;
  return code === 404;
}

/**
 * 定期の一覧（Firestore の内容と時期だけ）。
 * shared は共有相手の定期：自分の HouseholdFinances フォルダにあるスプレッドシートに設定されている、他の人の定期（見るだけ）。
 * ?id= を付けると、その定期の編集用に、枠の日付ごとの金額をスプレッドシートから読んで返す（スプレッドシートが正）。
 */
export async function GET(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      const items = await listRecurring(session.email, false);
      const user = await getUser(session.email);
      const files = user?.folderId ? await listYearFiles(auth, user.folderId).catch(() => []) : [];
      const shared = files.length ? await listSharedRecurring(session.email, files.map((f) => f.id)) : [];
      return json({ items, shared });
    }
    const item = await getRecurring(session.email, id);
    const rows = await slotRowsOf(auth, item, session.email);
    const slots = slotDates(item).map((date) => ({ date, amount: rows.get(date)?.amount ?? "", hasRow: rows.has(date) }));
    return json({ item, slots });
  });
}

/**
 * 定期の編集（金額の確定・内容や勘定科目の変更・終了月の変更）。確定したらスプレッドシートを更新する。
 *  - 開始月と、頻度・時期（月初・曜日など）は変えられない。枠を減らしたいときは、終了月を前にする（それより後の枠の行は消える）
 *  - 日付ごとの金額 amounts を、スプレッドシートの行に反映する。行が無い枠（停止で消えた分・終了月を後ろにした分）は、金額があれば行を足す
 *  - 停止中の定期は、停止した日以降の枠に金額を入れて保存すると、停止から復帰する。
 *    画面からは resume: true で保存する（停止した日以降の枠は、空欄でも金額 0 の枠として行を入れて復帰。停止前の過去の行は書き換えない）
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

    // 終了月だけ変えられる（開始月は変えられない）
    const endMonth = body.endMonth ? String(body.endMonth) : item.schedule.endMonth;
    let schedule;
    try {
      schedule = parseSchedule({ ...item.schedule, endMonth });
    } catch (e) {
      throw new BadRequest((e as Error).message);
    }
    if (startMonthOf(schedule) !== startMonthOf(item.schedule)) throw new BadRequest("開始月は変更できません");
    const oldDates = slotDates(item);
    const newDates = occurrences(schedule, item.year);
    if (!newDates.length) throw new BadRequest(`${item.year}年の中に入れられる日付がありません（終了月を確認してください）`);
    const amounts = parseSlotAmounts(body.amounts, newDates) ?? {};
    // 停止中の編集で復帰するとき（resume: true）：停止した日以降の枠は、金額が空欄でも、金額 0 の枠として行を入れる
    const forceResume = Boolean(item.stoppedAt) && body.resume === true;
    if (forceResume && !newDates.some((d) => d >= item.stoppedAt!)) {
      throw new BadRequest("停止した日以降の日付がありません（終了月を確認してください）");
    }

    const rows = await slotRowsOf(auth, item, session.email, newDates);
    const renamed = content !== item.content || accountTitle !== item.accountTitle;
    const stoppedAt = item.stoppedAt;

    // ① 今ある行の書き換え（行の位置が変わる前に、金額・内容・勘定科目を直す）
    const amountWrites: { month: number; row: number; amount: string }[] = [];
    for (const d of newDates) {
      const ref = rows.get(d);
      if (!ref) continue;
      const next = amounts[d];
      if (next !== undefined && next !== (ref.amount || "0")) amountWrites.push({ month: ref.month, row: ref.row, amount: next });
    }
    await setRecurringAmounts(auth, item.spreadsheetId, item.kind, amountWrites);
    if (renamed) await renameRecurringRows(auth, item.spreadsheetId, newDates.map((d) => rows.get(d)).filter((r): r is RecurringRowRef => Boolean(r)), { content, accountTitle });

    // ② 終了月を前にして外れた枠の行を消す
    const dropped = oldDates.filter((d) => !newDates.includes(d)).map((d) => rows.get(d)).filter((r): r is RecurringRowRef => Boolean(r));
    const removed = await deleteRecurringRows(auth, item.spreadsheetId, dropped, "0000-00-00");

    // ③ 行の無い枠に、行を足す：停止で消えた枠に金額を入れたとき、または終了月を後ろにして増えた枠（停止中の枠は金額があるときだけ）
    //    収支入力で個別に削除した枠（停止した日より前で、行が無い日付）は、金額を入れても入れ直さない
    let added = 0;
    let resume = false;
    const adds = [];
    for (const d of newDates) {
      if (rows.has(d)) continue;
      if (isDeletedSlot(item, d, false)) continue;
      const amount = amounts[d] ?? "0";
      const filled = amount !== "0";
      const inStoppedRange = Boolean(stoppedAt) && d >= stoppedAt!;
      const isNew = !oldDates.includes(d);
      if (filled || (isNew && !inStoppedRange) || (forceResume && inStoppedRange)) {
        adds.push(recurringEntry(item.kind, d, content, accountTitle, amount));
        if ((filled || forceResume) && inStoppedRange) resume = true;
      }
    }
    if (adds.length) {
      await appendEntries(auth, item.spreadsheetId, adds);
      added = adds.length;
    }
    // 停止中でも、行が残っている枠に金額を入れたときは復帰する
    if (forceResume) resume = true;
    if (stoppedAt && !resume) resume = newDates.some((d) => d >= stoppedAt && rows.has(d) && (amounts[d] ?? "0") !== "0");

    if (item.kind === "expense") await addSheetTitles(item.spreadsheetId, rules.toRegister(accountTitle));
    await updateRecurring(session.email, item.id, { content, accountTitle, schedule });
    if (resume) await resumeRecurring(session.email, item.id);
    return json({ ok: true, added, removed, updated: amountWrites.length, resumed: resume });
  });
}

/**
 * 定期の停止。今日以降の入力済みの行をスプレッドシートから消し、Firestore には停止済みの印を付ける（一覧には灰色で残る。通知は止まる）。
 * 枠は残るので、編集で金額を入れ直すと復帰できる。
 */
export async function PUT(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const item = await getRecurring(session.email, String(body.id ?? ""));
    if (item.stoppedAt) throw new BadRequest("すでに停止しています");
    const today = todayIso();
    let removed = 0;
    if (item.spreadsheetId) {
      const rows = await slotRowsOf(auth, item, session.email);
      removed = await deleteRecurringRows(auth, item.spreadsheetId, [...rows.values()], today);
    }
    await stopRecurring(session.email, item.id, today);
    return json({ ok: true, removed });
  });
}

/**
 * 定期の削除。入力済みの行を、過去の分も全部スプレッドシートから消し、Firestore からも消す（通知も無くなる）。
 * スプレッドシートが見つからないとき（削除した・共有を外された）は、Firestore だけを消す。
 */
export async function DELETE(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const item = await getRecurring(session.email, String(body.id ?? ""));
    let removed = 0;
    if (item.spreadsheetId) {
      try {
        const rows = await slotRowsOf(auth, item, session.email);
        removed = await deleteRecurringRows(auth, item.spreadsheetId, [...rows.values()], "0000-00-00");
      } catch (e) {
        if (!isNotFound(e)) throw e;
      }
    }
    await deleteRecurring(session.email, item.id);
    return json({ ok: true, removed });
  });
}
