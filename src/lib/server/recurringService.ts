import "server-only";
import type { Auth } from "googleapis";
import { findOverlap, MAX_OCCURRENCES, occurrences, scheduleLabel, type RecurringKind, type Schedule } from "../recurring";
import { allowedTitles } from "../summary";
import { BadRequest } from "./http";
import { appendEntries } from "./sheets";
import { addRecurring, addSheetTitles, getAccountTitles, getSheetTitles, listRecurring } from "./store";
import { recurringEntry } from "./validate";

export interface NewRecurring {
  kind: RecurringKind;
  content: string;
  /** 支出の勘定科目（収入は「定期収入」） */
  accountTitle: string;
  amount: string;
  schedule: Schedule;
}

/**
 * 同じ内容・勘定科目の定期と、入れる日付が重なるときは断る（行がどちらの定期のものか分からなくなるため）。
 * 時期が違って日付が重ならなければ、同じ内容・科目でも登録できる。
 */
export async function assertNoOverlap(
  email: string,
  spreadsheetId: string,
  r: { kind: RecurringKind; content: string; accountTitle: string; dates: string[] },
  excludeId?: string,
) {
  const hit = findOverlap(await listRecurring(email, false), { ...r, spreadsheetId }, excludeId);
  if (hit) {
    throw new BadRequest(
      `同じ内容「${r.content}」・勘定科目で、日付が重なる定期がすでにあります（${scheduleLabel(hit.schedule)}）。時期をずらすか、内容を変えてください`,
    );
  }
}

/** 使える勘定科目（共通＋このスプレッドシート別＋自分の個別） */
export async function titleRules(email: string, spreadsheetId: string) {
  const mine = await getAccountTitles(email);
  return allowedTitles(mine.common, await getSheetTitles(spreadsheetId), mine.user.map((u) => u.name));
}

/**
 * 定期を登録する。スプレッドシートには金額つきで、その年の範囲の日付ぶんを入れ、
 * Firestore には内容と時期だけを保存する（金額は保存しない）。
 */
/** 既にある定期の行だけを入れ直す（Firestore の登録は触らない）。fromDate 以降の日付だけ入れる */
export async function addRecurringToSheetRows(
  auth: Auth.OAuth2Client,
  spreadsheetId: string,
  year: number,
  r: NewRecurring,
  fromDate: string,
) {
  const dates = occurrences(r.schedule, year).filter((d) => d >= fromDate);
  if (dates.length > MAX_OCCURRENCES) throw new BadRequest(`一度に入れられるのは ${MAX_OCCURRENCES} 件までです`);
  if (dates.length) await appendEntries(auth, spreadsheetId, dates.map((d) => recurringEntry(r.kind, d, r.content, r.accountTitle, r.amount)));
  return dates.length;
}

export async function addRecurringToSheet(
  auth: Auth.OAuth2Client,
  spreadsheetId: string,
  email: string,
  year: number,
  r: NewRecurring,
  toRegister: (title: string) => string[],
) {
  const dates = occurrences(r.schedule, year);
  if (!dates.length) throw new BadRequest(`${year}年の中に入れられる日付がありません（開始日・終了の月を確認してください）`);
  if (dates.length > MAX_OCCURRENCES) throw new BadRequest(`一度に入れられるのは ${MAX_OCCURRENCES} 件までです`);
  await assertNoOverlap(email, spreadsheetId, { kind: r.kind, content: r.content, accountTitle: r.accountTitle, dates });
  await appendEntries(auth, spreadsheetId, dates.map((d) => recurringEntry(r.kind, d, r.content, r.accountTitle, r.amount)));
  if (r.kind === "expense") await addSheetTitles(spreadsheetId, toRegister(r.accountTitle));
  await addRecurring(email, { kind: r.kind, content: r.content, accountTitle: r.accountTitle, schedule: r.schedule, spreadsheetId, year });
  return dates;
}
