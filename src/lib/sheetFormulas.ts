import type { MonthSummary } from "./types";

/**
 * スプレッドシートの集計（output / total）の関数と、total の読み取り。
 * input は 1 行目がヘッダー、データは 2 行目から（範囲は C2:C のように 2 行目から参照する）。
 */
export const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
export const inputSheet = (m: number) => `${m}月_input`;
export const outputSheet = (m: number) => `${m}月_output`;
export const TOTAL_SHEET = "total";
/** 集計の関数版の目印（total の H1） */
export const TOTAL_VERSION = "v3";
/** output の勘定科目別は 12 行目から、300 行目まで */
const BLOCK_FIRST = 12;
const BLOCK_LAST = 300;

const q = (name: string) => `'${name}'`;

/**
 * output シート（月ごと）。値ではなく関数なので、input を変えても自動で集計される。
 *   B3〜B9 : 月計と合計
 *   A11:C  : 収入（定期も込み）の勘定科目別（B12 から下へ広がる：B 科目、C 月計）
 *   E11:G  : 支出（定期も込み）の勘定科目別（F12 から下へ広がる：F 科目、G 月計）
 */
export function outputFormulaRows(m: number): string[][] {
  const I = q(inputSheet(m));
  const titles = (amount: string) => `=IFERROR(SORT(UNIQUE(FILTER(${I}!F2:F,${I}!F2:F<>"",ARRAYFORMULA(${amount})<>0))),"")`;
  const sums = (titleCol: string, a: string, b: string) =>
    `=IFERROR(ARRAYFORMULA(IF(${titleCol}${BLOCK_FIRST}:${titleCol}${BLOCK_LAST}="","",SUMIF(${I}!F2:F,${titleCol}${BLOCK_FIRST}:${titleCol}${BLOCK_LAST},${I}!${a}2:${a})+SUMIF(${I}!F2:F,${titleCol}${BLOCK_FIRST}:${titleCol}${BLOCK_LAST},${I}!${b}2:${b}))),"")`;
  return [
    ["月", `${m}月`],
    [],
    ["収入（定期）の月計", `=SUM(${I}!C2:C)`],
    ["収入（臨時）の月計", `=SUM(${I}!B2:B)`],
    ["収入の合計", "=B3+B4"],
    [],
    ["支出（定期）の月計", `=SUM(${I}!E2:E)`],
    ["支出の月計", `=SUM(${I}!D2:D)`],
    ["支出の合計", "=B7+B8"],
    [],
    ["収入（定期も込み）", "勘定科目", "月計", "", "支出（定期も込み）", "勘定科目", "月計"],
    [
      "",
      titles(`${I}!B2:B+${I}!C2:C`),
      sums("B", "B", "C"),
      "",
      "",
      titles(`${I}!D2:D+${I}!E2:E`),
      sums("F", "D", "E"),
    ],
  ];
}

/** 12 か月分の output の同じ範囲を縦につなげた配列（FILTER の条件にも、値にも使う） */
function stack(col: string, wrapMonth: boolean) {
  return `{${MONTHS.map((m) => {
    const range = `${q(outputSheet(m))}!${col}${BLOCK_FIRST}:${col}${BLOCK_LAST}`;
    return wrapMonth ? `ARRAYFORMULA(IF(${range}="","",${m}))` : range;
  }).join(";")}}`;
}

function longTable(titleCol: string, amountCol: string) {
  // 月・勘定科目・金額 の 3 列を、12 か月ぶん縦につなげて、科目が空の行を除く
  const rows = `{${MONTHS.map((m) => {
    const t = `${q(outputSheet(m))}!${titleCol}${BLOCK_FIRST}:${titleCol}${BLOCK_LAST}`;
    const a = `${q(outputSheet(m))}!${amountCol}${BLOCK_FIRST}:${amountCol}${BLOCK_LAST}`;
    return `ARRAYFORMULA(IF(${t}="","",${m})),${t},${a}`;
  }).join(";")}}`;
  return `=IFERROR(FILTER(${rows},${stack(titleCol, false)}<>""),"")`;
}

/**
 * total シート：12 か月分の output を 1 枚にまとめる（アプリはこのシートだけを 1 回で読む）。
 *   A3:G16  : 月別の合計表（4〜15 行が 1〜12 月、16 行が年計）
 *   I3:K…   : 収入の「月・勘定科目・金額」（I4 から下へ広がる）
 *   M3:O…   : 支出の「月・勘定科目・金額」（M4 から下へ広がる）
 *   Q3:R…/T3:U… : 年の勘定科目別（人が見る用。アプリは読まない）
 */
export function totalFormulaRows(): string[][] {
  const rows: string[][] = [];
  rows[0] = ["total（各月の output から自動集計。ここは書き換えないでください）", "", "", "", "", "", "", TOTAL_VERSION];
  rows[1] = [];
  rows[2] = [
    "月", "収入（定期）", "収入（臨時）", "収入の合計", "支出（定期）", "支出", "支出の合計", "",
    "月", "収入の勘定科目", "金額", "",
    "月", "支出の勘定科目", "金額", "",
    "年の収入の勘定科目別", "年計", "",
    "年の支出の勘定科目別", "年計",
  ];
  MONTHS.forEach((m, i) => {
    const o = q(outputSheet(m));
    const r = [`${m}月`, `=${o}!B3`, `=${o}!B4`, `=${o}!B5`, `=${o}!B7`, `=${o}!B8`, `=${o}!B9`];
    if (i === 0) {
      // I 列：収入の長い表、M 列：支出の長い表、Q 列・T 列：年の勘定科目別（人が見る用）
      r.push("", longTable("B", "C"), "", "", "", longTable("F", "G"), "", "", "");
      r.push(`=IFERROR(QUERY(I4:K,"select Col2, sum(Col3) where Col2 <> '' group by Col2 order by sum(Col3) desc label sum(Col3) ''",0),"")`, "", "");
      r.push(`=IFERROR(QUERY(M4:O,"select Col2, sum(Col3) where Col2 <> '' group by Col2 order by sum(Col3) desc label sum(Col3) ''",0),"")`);
    }
    rows[3 + i] = r;
  });
  rows[15] = ["年計", ...["B", "C", "D", "E", "F", "G"].map((c) => `=SUM(${c}4:${c}15)`)];
  return rows;
}

/** 読み取りの結果 */
export type TotalRead =
  | { ok: true; summaries: MonthSummary[] }
  | { ok: false; reason: "stale" | "broken"; detail: string };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** total シートの A1:O… の値から、月別の集計を作る */
export function parseTotal(grid: unknown[][] | undefined): TotalRead {
  const g = grid ?? [];
  const cell = (r: number, c: number) => g[r - 1]?.[c - 1];
  if (cell(1, 8) !== TOTAL_VERSION) return { ok: false, reason: "stale", detail: "total シートが関数版ではありません" };

  const byMonth = (monthCol: number) => {
    const out = new Map<number, Record<string, number>>();
    for (let r = 4; r <= g.length; r++) {
      const m = cell(r, monthCol);
      const title = cell(r, monthCol + 1);
      const amount = cell(r, monthCol + 2);
      if (!isNum(m)) break;
      if (typeof title !== "string" || !isNum(amount)) continue;
      out.set(m, { ...(out.get(m) ?? {}), [title]: (out.get(m)?.[title] ?? 0) + amount });
    }
    return out;
  };
  const incomeBy = byMonth(9);
  const expenseBy = byMonth(13);

  const summaries: MonthSummary[] = [];
  for (const m of MONTHS) {
    const r = 3 + m;
    const nums = [2, 3, 4, 5, 6, 7].map((c) => cell(r, c));
    if (!nums.every(isNum)) {
      return { ok: false, reason: "broken", detail: `total シートの ${r} 行目（${m}月）の合計が数値になっていません。各月の output の B3〜B9 を確認してください` };
    }
    const [incomeFixed, incomeTemp, incomeTotal, expenseFixed, expense, expenseTotal] = nums as number[];
    const incomeByTitle = incomeBy.get(m) ?? {};
    const expenseByTitle = expenseBy.get(m) ?? {};
    if (incomeTotal !== 0 && !Object.keys(incomeByTitle).length) {
      return { ok: false, reason: "broken", detail: `${m}月の output の収入の勘定科目別（B12 から下）が空です。式（UNIQUE・SUMIF）のエラーを確認してください` };
    }
    if (expenseTotal !== 0 && !Object.keys(expenseByTitle).length) {
      return { ok: false, reason: "broken", detail: `${m}月の output の支出の勘定科目別（F12 から下）が空です。式（UNIQUE・SUMIF）のエラーを確認してください` };
    }
    summaries.push({ month: m, incomeFixed, incomeTemp, incomeTotal, expenseFixed, expense, expenseTotal, incomeByTitle, expenseByTitle });
  }
  return { ok: true, summaries };
}
