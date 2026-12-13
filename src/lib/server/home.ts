import "server-only";
import type { Auth } from "googleapis";
import { nowJst } from "../date";
import { pickFileForYear } from "../summary";
import type { SheetFile } from "../types";
import { ensureFolder, importSharedSpreadsheet, listYearFiles } from "./drive";
import type { Session } from "./session";
import { appendEntries, createYearSpreadsheet } from "./sheets";
import {
  completePendingShares,
  addSheetTitles,
  getAccountTitles,
  getUser,
  inheritUserTitles,
  listPendingEntries,
  listPendingShares,
  removePendingEntries,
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

/** LINE で受け付けた入力を、その年の家計簿（無ければ作る）に追加する */
async function applyPendingEntries(session: Session, auth: Auth.OAuth2Client, folderId: string, files: SheetFile[]) {
  const pending = await listPendingEntries(session.email);
  if (!pending.length) return 0;
  const byYear = new Map<number, typeof pending>();
  for (const p of pending) {
    const y = Number(p.entry.date.slice(0, 4));
    byYear.set(y, [...(byYear.get(y) ?? []), p]);
  }
  let count = 0;
  for (const [year, list] of byYear) {
    // 自分の家計簿を優先（共有されたものしか無ければそれに入れる）
    const candidates = files.filter((f) => f.year === year);
    let target = candidates.find((f) => !f.shared) ?? candidates[0];
    if (!target) {
      const created = await createYearSpreadsheet(auth, folderId, year, session.name);
      await inheritUserTitles(session.email, created.id);
      target = { id: created.id, name: created.name, year, modifiedTime: new Date().toISOString(), shared: false };
      files.push(target);
    }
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
    const titles = await getAccountTitles(session.email);
    const common = new Set(titles.common);
    await addSheetTitles(
      target.id,
      list.map((p) => p.entry.accountTitle).filter((t) => !common.has(t)),
    );
    await removePendingEntries(list.map((p) => p.id));
    count += list.length;
  }
  return count;
}
