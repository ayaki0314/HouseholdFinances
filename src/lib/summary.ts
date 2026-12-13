import type { EntryWithValues, MonthSummary } from "./types";

export function summarizeMonth(month: number, rows: EntryWithValues[]): MonthSummary {
  const s: MonthSummary = {
    month,
    incomeFixed: 0,
    incomeTemp: 0,
    incomeTotal: 0,
    expenseFixed: 0,
    expense: 0,
    expenseTotal: 0,
    incomeByTitle: {},
    expenseByTitle: {},
  };
  for (const r of rows) {
    const v = r.values;
    s.incomeFixed += v.incomeFixed;
    s.incomeTemp += v.incomeTemp;
    s.expenseFixed += v.expenseFixed;
    s.expense += v.expense;
    const inc = v.incomeFixed + v.incomeTemp;
    const exp = v.expenseFixed + v.expense;
    const title = r.accountTitle || "未分類";
    if (inc !== 0) s.incomeByTitle[title] = (s.incomeByTitle[title] ?? 0) + inc;
    if (exp !== 0) s.expenseByTitle[title] = (s.expenseByTitle[title] ?? 0) + exp;
  }
  s.incomeTotal = s.incomeFixed + s.incomeTemp;
  s.expenseTotal = s.expenseFixed + s.expense;
  return s;
}

export function summarizeYear(months: MonthSummary[]) {
  const total = {
    incomeTotal: 0,
    expenseTotal: 0,
    incomeByTitle: {} as Record<string, number>,
    expenseByTitle: {} as Record<string, number>,
  };
  for (const m of months) {
    total.incomeTotal += m.incomeTotal;
    total.expenseTotal += m.expenseTotal;
    for (const [k, v] of Object.entries(m.incomeByTitle)) total.incomeByTitle[k] = (total.incomeByTitle[k] ?? 0) + v;
    for (const [k, v] of Object.entries(m.expenseByTitle)) total.expenseByTitle[k] = (total.expenseByTitle[k] ?? 0) + v;
  }
  return total;
}

/** output シートに書く表（仕様の並び順） */
export function outputSheetValues(s: MonthSummary): (string | number)[][] {
  const rows: (string | number)[][] = [
    ["月", `${s.month}月`],
    [],
    ["収入（定期）の月計", s.incomeFixed],
    ["収入（臨時）の月計", s.incomeTemp],
    ["収入の合計", s.incomeTotal],
    [],
    ["支出（定期）の月計", s.expenseFixed],
    ["支出の月計", s.expense],
    ["支出の合計", s.expenseTotal],
    [],
    ["収入（定期も込み）", "勘定科目", "月計"],
  ];
  for (const [k, v] of Object.entries(s.incomeByTitle)) rows.push(["", k, v]);
  rows.push([], ["支出（定期も込み）", "勘定科目", "月計"]);
  for (const [k, v] of Object.entries(s.expenseByTitle).sort((a, b) => b[1] - a[1])) rows.push(["", k, v]);
  return rows;
}

export const SPREADSHEET_NAME_RE = /^(\d{4})年家計簿_(.+)$/;

export function spreadsheetName(year: number, userName: string) {
  return `${year}年家計簿_${userName}`;
}

export function yearOfName(name: string): number | null {
  const m = SPREADSHEET_NAME_RE.exec(name);
  return m ? Number(m[1]) : null;
}

/** HOME 初期表示で開くファイル：今年の最新 → 無ければ今年に一番近い年の最新 */
export function pickFileForYear<T extends { year: number; modifiedTime: string }>(files: T[], year: number): T | null {
  if (!files.length) return null;
  const minDist = Math.min(...files.map((f) => Math.abs(f.year - year)));
  const candidates = files.filter((f) => Math.abs(f.year - year) === minDist);
  // 同じ距離なら新しい年を優先し、その中で更新日時が最新のもの
  const maxYear = Math.max(...candidates.map((f) => f.year));
  return candidates
    .filter((f) => f.year === maxYear)
    .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))[0];
}

/**
 * 共有先に見せるスプレッドシート名。
 * 指定の文言があれば「2026年家計簿_山田家(共有)」の形にする（「(共有)」は自動で付ける）。
 * 何も指定が無ければ null（名前を変えずにそのまま共有）。
 */
export function sharedDisplayName(year: number, custom: string | undefined | null): string | null {
  const text = (custom ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[(（]共有[)）]\s*$/, "")
    .trim()
    .slice(0, 40);
  return text ? `${year}年家計簿_${text}(共有)` : null;
}

/**
 * このスプレッドシートで使える勘定科目。
 * 共通＋スプレッドシート別。ユーザー個別のものは、使った時にスプレッドシート別へ追加される。
 */
export function allowedTitles(common: string[], sheet: string[], userOwn: string[]) {
  return {
    /** 画面の選択肢（個別も選べる） */
    choices: [...new Set([...common, ...sheet, ...userOwn])],
    /** 保存を許可する科目 */
    allowed: new Set([...common, ...sheet, ...userOwn]),
    /** 保存時にスプレッドシート別へ追加が必要な科目を返す */
    toRegister(title: string) {
      return common.includes(title) || sheet.includes(title) ? [] : userOwn.includes(title) ? [title] : [];
    },
  };
}
