import "server-only";
import type { Auth } from "googleapis";
import { MAX_OCCURRENCES, occurrences, type RecurringKind, type Schedule } from "../recurring";
import { allowedTitles } from "../summary";
import { BadRequest } from "./http";
import { appendEntries } from "./sheets";
import { addRecurring, addSheetTitles, getAccountTitles, getSheetTitles } from "./store";
import { recurringEntry } from "./validate";

export interface NewRecurring {
  kind: RecurringKind;
  content: string;
  /** 支出の勘定科目（収入は「定期収入」） */
  accountTitle: string;
  /** 全部の日付に同じ金額を入れるとき（テキスト入力・LINE）。amounts が無い日付はこの金額 */
  amount?: string;
  /** 日付ごとの金額（画面で、月ごとに違う金額を入れたとき）。"0" は金額を入れていない枠 */
  amounts?: Record<string, string>;
  schedule: Schedule;
}

/** 使える勘定科目（共通＋このスプレッドシート別＋自分の個別） */
export async function titleRules(email: string, spreadsheetId: string) {
  const mine = await getAccountTitles(email);
  return allowedTitles(mine.common, await getSheetTitles(spreadsheetId), mine.user.map((u) => u.name));
}

/** その日付に入れる金額（個別の指定 → 全部同じ金額 → 枠だけ "0"） */
export function amountFor(r: Pick<NewRecurring, "amount" | "amounts">, date: string) {
  return r.amounts?.[date] ?? r.amount ?? "0";
}

/**
 * 定期を登録する。枠（時期から決まる日付）の行を、スプレッドシートの空いている行に、最初に全部追加する。
 * 既にある行は調べない（同じ内容の定期を重ねても、枠は取る）。Firestore には内容と時期だけを保存し、金額は保存しない。
 */
export async function addRecurringToSheet(
  auth: Auth.OAuth2Client,
  spreadsheetId: string,
  email: string,
  year: number,
  r: NewRecurring,
  toRegister: (title: string) => string[],
) {
  const dates = occurrences(r.schedule, year);
  if (!dates.length) throw new BadRequest(`${year}年の中に入れられる日付がありません（開始月・終了月を確認してください）`);
  if (dates.length > MAX_OCCURRENCES) throw new BadRequest(`一度に入れられるのは ${MAX_OCCURRENCES} 件までです`);
  await appendEntries(auth, spreadsheetId, dates.map((d) => recurringEntry(r.kind, d, r.content, r.accountTitle, amountFor(r, d))));
  if (r.kind === "expense") await addSheetTitles(spreadsheetId, toRegister(r.accountTitle));
  await addRecurring(email, { kind: r.kind, content: r.content, accountTitle: r.accountTitle, schedule: r.schedule, spreadsheetId, year });
  return dates;
}
