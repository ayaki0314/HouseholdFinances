import "server-only";
import type { Auth } from "googleapis";
import { nowJst } from "../date";
import { allowedTitles, pickFileForYear } from "../summary";
import type { SheetFile } from "../types";
import { ensureFolder, importSharedSpreadsheet, listYearFiles } from "./drive";
import type { Session } from "./session";
import { addRecurringToSheet } from "./recurringService";
import { appendEntries, createYearSpreadsheet } from "./sheets";
import {
  completePendingShares,
  addSheetTitles,
  getAccountTitles,
  getUser,
  inheritUserTitles,
  listPendingEntries,
  listPendingRecurring,
  listPendingShares,
  removePendingEntries,
  removePendingRecurring,
  upsertUser,
} from "./store";

export interface HomeState {
  files: SheetFile[];
  selected: SheetFile;
  importedShares: string[];
  appliedLineEntries: number;
}

/**
 * ログイン後の HOME 初期表示の準備。
 * ① 共有待ちがあれば、共有されたスプレッドシートを HouseholdFinances フォルダに入れる
 * ②③ 今年（無ければ今年に一番近い年）の家計簿を選ぶ。同名なら更新日時が最新のもの
 * ④ 1 つも無ければ今年の家計簿を作る
 * ＋ LINE から届いた未反映の入力をシートに書き込む
 */
export async function prepareHome(session: Session, auth: Auth.OAuth2Client): Promise<HomeState> {
  const user = await getUser(session.email);
  const folderId = await ensureFolder(auth, user?.folderId);

  const importedShares: string[] = [];
  if (user?.sharePending) {
    const shares = await listPendingShares(session.email);
    const done: string[] = [];
    for (const s of shares) {
      if (await importSharedSpreadsheet(auth, folderId, s)) {
        done.push(s.id);
        importedShares.push(s.spreadsheetName);
      }
    }
    // 見つからなかった共有は残し、次回ログイン時にもう一度探す
    if (done.length === shares.length) await completePendingShares(session.email, done);
    else if (done.length) await completePendingShares(session.email, done).then(() => upsertUser(session.email, { sharePending: true }));
  }

  let files = await listYearFiles(auth, folderId);
  const thisYear = nowJst().year;
  if (!files.length) {
    const created = await createYearSpreadsheet(auth, folderId, thisYear, session.name);
    await inheritUserTitles(session.email, created.id);
    files = [{ id: created.id, name: created.name, year: thisYear, modifiedTime: new Date().toISOString(), shared: false }];
  }

  const appliedLineEntries = await applyPendingEntries(session, auth, folderId, files);
  if (appliedLineEntries) files = await listYearFiles(auth, folderId);

  const selected = pickFileForYear(files, thisYear)!;
  await upsertUser(session.email, {
    name: session.name,
    folderId,
    registered: true,
    spreadsheetIds: files.map((f) => f.id),
  });
  return { files, selected, importedShares, appliedLineEntries };
}

/** 自分の家計簿を優先（共有されたものしか無ければそれ）。その年が無ければ作る */
async function targetFor(session: Session, auth: Auth.OAuth2Client, folderId: string, files: SheetFile[], year: number) {
  const candidates = files.filter((f) => f.year === year);
  let target = candidates.find((f) => !f.shared) ?? candidates[0];
  if (!target) {
    const created = await createYearSpreadsheet(auth, folderId, year, session.name);
    await inheritUserTitles(session.email, created.id);
    target = { id: created.id, name: created.name, year, modifiedTime: new Date().toISOString(), shared: false };
    files.push(target);
  }
  return target;
}

/** LINE で受け付けた入力（収支・定期）を、その年の家計簿（無ければ作る）に追加する */
async function applyPendingEntries(session: Session, auth: Auth.OAuth2Client, folderId: string, files: SheetFile[]) {
  const [pending, pendingRecurring] = await Promise.all([listPendingEntries(session.email), listPendingRecurring(session.email)]);
  if (!pending.length && !pendingRecurring.length) return 0;
  const titles = await getAccountTitles(session.email);
  const common = new Set(titles.common);
  const rules = allowedTitles(titles.common, [], titles.user.map((u) => u.name));
  let count = 0;

  const byYear = new Map<number, typeof pending>();
  for (const p of pending) {
    const y = Number(p.entry.date.slice(0, 4));
    byYear.set(y, [...(byYear.get(y) ?? []), p]);
  }
  for (const [year, list] of byYear) {
    const target = await targetFor(session, auth, folderId, files, year);
    await appendEntries(
      auth,
      target.id,
      list.map(({ entry }) => ({
        date: entry.date,
        accountTitle: entry.accountTitle,
        content: entry.content,
        incomeTemp: entry.incomeTemp,
        incomeFixed: entry.incomeFixed,
        expense: entry.expense,
        expenseFixed: entry.expenseFixed,
      })),
    );
    // LINE で使った勘定科目のうち共通ではないものは、そのスプレッドシートの勘定科目に加える
    await addSheetTitles(
      target.id,
      list.map((p) => p.entry.accountTitle).filter((t) => !common.has(t)),
    );
    await removePendingEntries(list.map((p) => p.id));
    count += list.length;
  }

  // 定期：行を金額つきで入れ、Firestore には内容と時期だけを残す。金額はここで消える
  const doneRecurring: string[] = [];
  for (const p of pendingRecurring) {
    const year = Number(p.recurring.schedule.startDate.slice(0, 4));
    try {
      const target = await targetFor(session, auth, folderId, files, year);
      await addRecurringToSheet(auth, target.id, session.email, year, p.recurring, rules.toRegister);
      count++;
    } catch (e) {
      console.error("LINE の定期の反映に失敗", e);
    }
    doneRecurring.push(p.id);
  }
  await removePendingRecurring(doneRecurring);
  return count;
}
