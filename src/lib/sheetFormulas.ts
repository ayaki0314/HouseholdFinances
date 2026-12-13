import type { MonthSummary } from "./types";

/**
 * スプレッドシートの集計（output / total）の関数と、total の読み取り。
 * 関数は SUM と SUMIF だけ。input は 1 行目がヘッダー、データは 2 行目から（範囲は C:C のように列全体で参照する。行挿入で範囲がずれないよう、書き込みは OVERWRITE のみ）。
 */
export const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
export const inputSheet = (m: number) => `${m}月_input`;
export const outputSheet = (m: number) => `${m}月_output`;
export const TOTAL_SHEET = "total";
/** 集計の関数版の目印（total の H1） */
export const TOTAL_VERSION = "v4";

/** 収入の勘定科目は固定（臨時収入は「収入」、定期収入は「定期収入」） */
export const INCOME_TITLES = ["収入", "定期収入"];
/** 一覧にない科目（手で入れた・削除した科目）の差額を出す行の名前 */
export const OTHER_LABEL = "（一覧にない科目）";

// output の行：収入は 12〜14 行目（その他・収入・定期収入）、支出は 12 行目（その他）＋13 行目から科目
const OUT_FIRST = 12;
const OUT_TITLE_FIRST = 13;
const OUT_LAST = 300;
// total の行：収入の表は 4〜6 行目、支出の表は 9 行目がヘッダーで 10 行目（その他）＋11 行目から科目
const TOT_INCOME_FIRST = 4;
const TOT_EXPENSE_HEADER = 9;
const TOT_EXPENSE_FIRST = 10;
const TOT_LAST = 400;
/** total の列：I が勘定科目、J〜U が 1〜12 月、V が年計 */
const TOT_TITLE_COL = 9;

const q = (name: string) => `'${name}'`;
const colName = (n: number) => String.fromCharCode(64 + n); // 1→A … 26→Z

/** 支出の勘定科目の一覧：共通（収入用の科目を除く）＋個別・スプレッドシート別。重複なし、並びは保つ */
export function expenseTitleList(...lists: string[][]): string[] {
  const skip = new Set(INCOME_TITLES);
  return [...new Set(lists.flat().filter((t) => t && !skip.has(t)))];
}

/** 科目の値は文字として入れる（「=」で始まる科目名などが式にならないように） */
const text = (s: string) => (/^[=+\-@]/.test(s) ? `'${s}` : s);

const sumif = (I: string, titleCell: string, a: string, b: string) =>
  `=SUMIF(${I}!$F:$F,${titleCell},${I}!$${a}:$${a})+SUMIF(${I}!$F:$F,${titleCell},${I}!$${b}:$${b})`;

/** output の支出の科目行（row 行目）：F が科目名、G が月計 */
function outputExpenseRow(m: number, row: number, title: string): string[] {
  return [title ? text(title) : "", sumif(q(inputSheet(m)), `F${row}`, "D", "E")];
}

/**
 * output シート（月ごと）。値ではなく関数なので、input を変えても自動で集計される。
 *   B3〜B9      : 月計と合計
 *   A11:C14     : 収入（定期も込み）。12 行目が「一覧にない科目」、13〜14 行目が「収入」「定期収入」
 *   E11:G…      : 支出（定期も込み）。12 行目が「一覧にない科目」、13 行目から勘定科目（増えたら下に足す）
 */
export function outputFormulaRows(m: number, expenseTitles: string[]): string[][] {
  const I = q(inputSheet(m));
  const rows: string[][] = [
    ["月", `${m}月`],
    [],
    ["収入（定期）の月計", `=SUM(${I}!C:C)`],
    ["収入（臨時）の月計", `=SUM(${I}!B:B)`],
    ["収入の合計", "=B3+B4"],
    [],
    ["支出（定期）の月計", `=SUM(${I}!E:E)`],
    ["支出の月計", `=SUM(${I}!D:D)`],
    ["支出の合計", "=B7+B8"],
    [],
    ["収入（定期も込み）", "勘定科目", "月計", "", "支出（定期も込み）", "勘定科目", "月計"],
  ];
  const incomeRow = (title: string, row: number) => [title, sumif(I, `B${row}`, "B", "C")];
  // 12 行目：その他
  rows.push(["", OTHER_LABEL, `=B5-SUM(C13:C14)`, "", "", OTHER_LABEL, `=B9-SUM(G${OUT_TITLE_FIRST}:G${OUT_LAST})`]);
  expenseTitles.forEach((t, i) => {
    const row = OUT_TITLE_FIRST + i;
    const r: string[] = ["", "", "", "", "", ...outputExpenseRow(m, row, t)];
    if (i < INCOME_TITLES.length) {
      const [name, f] = incomeRow(INCOME_TITLES[i], row);
      r[1] = name;
      r[2] = f;
    }
    rows.push(r);
  });
  // 科目が収入の数（2）より少ないときも、収入の行は必ず作る
  for (let i = expenseTitles.length; i < INCOME_TITLES.length; i++) {
    const row = OUT_TITLE_FIRST + i;
    const [name, f] = incomeRow(INCOME_TITLES[i], row);
    rows.push(["", name, f]);
  }
  return rows;
}

/** 科目が増えたとき、output の下に足す書き込み。startIndex は今ある支出の科目の数 */
export function outputAppendWrites(titles: string[], startIndex: number) {
  return MONTHS.flatMap((m) =>
    titles.map((t, k) => {
      const row = OUT_TITLE_FIRST + startIndex + k;
      return { range: `'${outputSheet(m)}'!F${row}`, values: [outputExpenseRow(m, row, t)] };
    }),
  );
}

/** total の 1 行（科目名と、1〜12 月の各 output のセルへの参照、年計） */
function totalMatrixRow(titleRef: string, valueRefs: string[], row: number): string[] {
  return [titleRef, ...valueRefs, `=SUM(${colName(TOT_TITLE_COL + 1)}${row}:${colName(TOT_TITLE_COL + 12)}${row})`];
}

function totalExpenseRow(outRow: number, totRow: number) {
  return totalMatrixRow(
    `=${q(outputSheet(1))}!F${outRow}`,
    MONTHS.map((m) => `=${q(outputSheet(m))}!G${outRow}`),
    totRow,
  );
}

/**
 * total シート：12 か月分の output のセルを、そのまま参照して 1 枚にまとめる（アプリはこのシートだけを 1 回で読む）。
 *   A3:G16 : 月別の合計表（4〜15 行が 1〜12 月、16 行が年計）
 *   I3:V6  : 収入の勘定科目別（I が科目、J〜U が 1〜12 月、V が年計）
 *   I9:V…  : 支出の勘定科目別（10 行目が「一覧にない科目」、11 行目から科目）
 */
export function totalFormulaRows(expenseTitles: string[]): string[][] {
  const rows: string[][] = [];
  const set = (r: number, c: number, values: string[]) => {
    rows[r - 1] = rows[r - 1] ?? [];
    values.forEach((v, i) => (rows[r - 1][c - 1 + i] = v));
  };
  set(1, 1, ["total（各月の output から自動集計。ここは書き換えないでください）", "", "", "", "", "", "", TOTAL_VERSION]);
  set(3, 1, ["月", "収入（定期）", "収入（臨時）", "収入の合計", "支出（定期）", "支出", "支出の合計"]);
  MONTHS.forEach((m, i) => {
    const o = q(outputSheet(m));
    set(4 + i, 1, [`${m}月`, `=${o}!B3`, `=${o}!B4`, `=${o}!B5`, `=${o}!B7`, `=${o}!B8`, `=${o}!B9`]);
  });
  set(16, 1, ["年計", ...["B", "C", "D", "E", "F", "G"].map((c) => `=SUM(${c}4:${c}15)`)]);

  const header = ["勘定科目", ...MONTHS.map((m) => `${m}月`), "年計"];
  set(3, TOT_TITLE_COL, ["収入の勘定科目", ...header.slice(1)]);
  // 収入：その他（output の 12 行目）、収入、定期収入（13〜14 行目）
  [12, 13, 14].forEach((outRow, i) => {
    const r = TOT_INCOME_FIRST + i;
    set(r, TOT_TITLE_COL, totalMatrixRow(`=${q(outputSheet(1))}!B${outRow}`, MONTHS.map((m) => `=${q(outputSheet(m))}!C${outRow}`), r));
  });
  set(TOT_EXPENSE_HEADER, TOT_TITLE_COL, ["支出の勘定科目", ...header.slice(1)]);
  // 支出：その他（12 行目）と科目（13 行目から）。total の行は output の行 − 2
  for (let i = 0; i <= expenseTitles.length; i++) {
    const outRow = OUT_FIRST + i;
    set(TOT_EXPENSE_FIRST + i, TOT_TITLE_COL, totalExpenseRow(outRow, TOT_EXPENSE_FIRST + i));
  }
  // 穴のある配列を、空文字で埋めた配列にそろえる
  return Array.from({ length: rows.length }, (_, i) => Array.from(rows[i] ?? [], (v) => v ?? ""));
}

/** 科目が増えたとき、total の下に足す書き込み */
export function totalAppendWrites(titles: string[], startIndex: number) {
  return titles.map((_, k) => {
    const i = startIndex + k + 1; // 0 番目は「その他」
    const totRow = TOT_EXPENSE_FIRST + i;
    return { range: `'${TOTAL_SHEET}'!${colName(TOT_TITLE_COL)}${totRow}`, values: [totalExpenseRow(OUT_FIRST + i, totRow)] };
  });
}

/** 読み取りの結果 */
export type TotalRead =
  | { ok: true; summaries: MonthSummary[]; expenseTitles: string[] }
  | { ok: false; reason: "stale" | "broken"; detail: string };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** total シートの A1:V… の値から、月別の集計を作る */
export function parseTotal(grid: unknown[][] | undefined): TotalRead {
  const g = grid ?? [];
  const cell = (r: number, c: number) => g[r - 1]?.[c - 1];
  if (cell(1, 8) !== TOTAL_VERSION) return { ok: false, reason: "stale", detail: "total シートが最新の形ではありません" };

  const incomeBy = new Map<number, Record<string, number>>();
  const expenseBy = new Map<number, Record<string, number>>();
  const put = (map: Map<number, Record<string, number>>, m: number, title: string, v: unknown) => {
    if (!isNum(v) || v === 0) return;
    map.set(m, { ...(map.get(m) ?? {}), [title]: (map.get(m)?.[title] ?? 0) + v });
  };
  const readRows = (first: number, last: number, map: Map<number, Record<string, number>>) => {
    const titles: string[] = [];
    for (let r = first; r <= last; r++) {
      const title = cell(r, TOT_TITLE_COL);
      if (typeof title !== "string" || title === "") break;
      titles.push(title);
      for (const m of MONTHS) put(map, m, title, cell(r, TOT_TITLE_COL + m));
    }
    return titles;
  };
  readRows(TOT_INCOME_FIRST, TOT_INCOME_FIRST + 2, incomeBy);
  const expenseTitles = readRows(TOT_EXPENSE_FIRST, TOT_LAST, expenseBy).slice(1); // 先頭は「一覧にない科目」

  const summaries: MonthSummary[] = [];
  for (const m of MONTHS) {
    const r = 3 + m;
    const nums = [2, 3, 4, 5, 6, 7].map((c) => cell(r, c));
    if (!nums.every(isNum)) {
      return { ok: false, reason: "broken", detail: `total シートの ${r} 行目（${m}月）の合計が数値になっていません。${m}月の output の B3〜B9 を確認してください` };
    }
    const [incomeFixed, incomeTemp, incomeTotal, expenseFixed, expense, expenseTotal] = nums as number[];
    summaries.push({
      month: m,
      incomeFixed,
      incomeTemp,
      incomeTotal,
      expenseFixed,
      expense,
      expenseTotal,
      incomeByTitle: incomeBy.get(m) ?? {},
      expenseByTitle: expenseBy.get(m) ?? {},
    });
  }
  return { ok: true, summaries, expenseTitles };
}
