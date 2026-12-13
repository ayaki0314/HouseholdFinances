import "server-only";
import { google, type Auth, type sheets_v4 } from "googleapis";
import { amountValue, safeText } from "../amount";
import { spreadsheetName, summarizeMonth, summarizeYear } from "../summary";
import type { EntryRow, EntryWithValues, MonthSummary, NewEntry } from "../types";
import { ledgerAdd, ledgerRemove } from "./store";
import { moveToFolder } from "./drive";

type OAuth2Client = Auth.OAuth2Client;

export const INPUT_HEADER = ["No", "収入（臨時）", "収入（定期）", "支出", "支出（定期）", "勘定科目", "内容", "日付"];
export const inputSheet = (m: number) => `${m}月_input`;
export const outputSheet = (m: number) => `${m}月_output`;
/** No の列は「行番号 − 1」の関数にする（行を消しても自動で詰まり、アプリが振り直さなくてよい） */
export const NO_FORMULA = "=ROW()-1";
/** output シートが関数版になっていることの目印（D1） */
const OUTPUT_VERSION = "v2";
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

function api(auth: OAuth2Client) {
  return google.sheets({ version: "v4", auth });
}

/**
 * output シートの中身。値ではなく関数にして、input を変えても自動で集計される（アプリは書き直さない）。
 *   B3〜B9   : 月計と合計
 *   A11:C…   : 収入（定期も込み）の勘定科目別（QUERY が B12 から下へ広がる）
 *   E11:G…   : 支出（定期も込み）の勘定科目別（QUERY が F12 から下へ広がる）
 */
function outputFormulaRows(m: number): string[][] {
  const I = `'${inputSheet(m)}'`;
  const byTitle = (sum: string) =>
    `=IFERROR(QUERY({ARRAYFORMULA(IF(${I}!F2:F="","未分類",${I}!F2:F)),ARRAYFORMULA(${sum})},"select Col1, sum(Col2) where Col2 <> 0 group by Col1 order by sum(Col2) desc label sum(Col2) ''",0),"")`;
  return [
    ["月", `${m}月`, "", OUTPUT_VERSION],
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
    ["", byTitle(`${I}!B2:B+${I}!C2:C`), "", "", "", byTitle(`${I}!D2:D+${I}!E2:E`)],
  ];
}

function outputWrites() {
  return MONTHS.map((m) => ({ range: `'${outputSheet(m)}'!A1`, values: outputFormulaRows(m) }));
}

/** 新しい年のスプレッドシートを作り、HouseholdFinances フォルダに入れる */
export async function createYearSpreadsheet(auth: OAuth2Client, folderId: string, year: number, userName: string) {
  const sheets = api(auth);
  const res = await sheets.spreadsheets.create({
    requestBody: {
      properties: { title: spreadsheetName(year, userName), locale: "ja_JP", timeZone: "Asia/Tokyo" },
      sheets: MONTHS.flatMap((m) => [
        { properties: { title: inputSheet(m), gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: outputSheet(m) } },
      ]),
    },
    fields: "spreadsheetId,properties.title",
  });
  const id = res.data.spreadsheetId!;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: id,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: [...MONTHS.map((m) => ({ range: `'${inputSheet(m)}'!A1:H1`, values: [INPUT_HEADER] })), ...outputWrites()],
    },
  });
  await moveToFolder(auth, id, folderId);
  return { id, name: res.data.properties!.title! };
}

// シート名 → sheetId は変わらないので、少しの間だけ覚えておく（読み取り回数を減らす）
const sheetIdCache = new Map<string, { at: number; ids: Map<string, number> }>();
const SHEET_ID_TTL_MS = 10 * 60_000;

/** 足りない月のシートを作る（手で消された場合など） */
async function ensureMonthSheets(sheets: sheets_v4.Sheets, spreadsheetId: string) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties(sheetId,title)" });
  const titles = new Map((meta.data.sheets ?? []).map((s) => [s.properties!.title!, s.properties!.sheetId!]));
  const missing = MONTHS.flatMap((m) => [inputSheet(m), outputSheet(m)]).filter((t) => !titles.has(t));
  if (missing.length) {
    const r = await sheets.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) },
    });
    r.data.replies?.forEach((rep) => titles.set(rep.addSheet!.properties!.title!, rep.addSheet!.properties!.sheetId!));
    const inputs = missing.filter((t) => t.endsWith("_input"));
    if (inputs.length) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: { valueInputOption: "RAW", data: inputs.map((t) => ({ range: `'${t}'!A1:H1`, values: [INPUT_HEADER] })) },
      });
    }
  }
  sheetIdCache.set(spreadsheetId, { at: Date.now(), ids: titles });
  return titles;
}

async function sheetIdOf(sheets: sheets_v4.Sheets, spreadsheetId: string, title: string) {
  const hit = sheetIdCache.get(spreadsheetId);
  if (hit && Date.now() - hit.at < SHEET_ID_TTL_MS && hit.ids.has(title)) return hit.ids.get(title)!;
  const ids = await ensureMonthSheets(sheets, spreadsheetId);
  return ids.get(title)!;
}

function cellToString(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

/** シリアル値や "2026/1/1" を YYYY-MM-DD に */
export function cellToIsoDate(v: unknown): string {
  if (typeof v === "number") {
    const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
    return d.toISOString().slice(0, 10);
  }
  const m = /(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(String(v ?? ""));
  return m ? `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : "";
}

/** A2:H の行を画面用に。No は「行の位置」（1 行目のデータが 1）で決める */
function toRows(formulaRows: unknown[][] = [], valueRows: unknown[][] = []): { rows: EntryWithValues[]; legacyNo: boolean; count: number } {
  const out: EntryWithValues[] = [];
  let legacyNo = false;
  formulaRows.forEach((r, i) => {
    if (!r || r.every((c) => c === "" || c === null || c === undefined)) return;
    const vals = valueRows[i] ?? [];
    // 以前のアプリは No を固定の数字で書いていた。関数でなければ「古い形式」として、あとで直す
    if (!(typeof r[0] === "string" && r[0].startsWith("="))) legacyNo = true;
    const row: EntryRow = {
      no: i + 1,
      incomeTemp: cellToString(r[1]) || "0",
      incomeFixed: cellToString(r[2]) || "0",
      expense: cellToString(r[3]) || "0",
      expenseFixed: cellToString(r[4]) || "0",
      accountTitle: cellToString(r[5]),
      content: cellToString(r[6]),
      date: cellToIsoDate(vals[7] ?? r[7]),
    };
    const num = (c: unknown, f: string) => (typeof c === "number" ? c : amountValue(f));
    out.push({
      ...row,
      values: {
        incomeTemp: num(vals[1], row.incomeTemp),
        incomeFixed: num(vals[2], row.incomeFixed),
        expense: num(vals[3], row.expense),
        expenseFixed: num(vals[4], row.expenseFixed),
      },
    });
  });
  return { rows: out, legacyNo, count: formulaRows.length };
}

async function readRanges(sheets: sheets_v4.Sheets, spreadsheetId: string, months: number[]) {
  const ranges = months.map((m) => `'${inputSheet(m)}'!A2:H`);
  const [formulas, values] = await Promise.all([
    sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges,
      valueRenderOption: "FORMULA",
      dateTimeRenderOption: "SERIAL_NUMBER",
    }),
    sheets.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges,
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "SERIAL_NUMBER",
    }),
  ]);
  const result: Record<number, ReturnType<typeof toRows>> = {};
  months.forEach((m, i) => {
    result[m] = toRows(
      formulas.data.valueRanges?.[i]?.values as unknown[][],
      values.data.valueRanges?.[i]?.values as unknown[][],
    );
  });
  return result;
}

/** 1 か月分の input を読む（収支入力の月詳細用。読み取り 2 回） */
export async function readMonthFull(auth: OAuth2Client, spreadsheetId: string, month: number) {
  return (await readRanges(api(auth), spreadsheetId, [month]))[month];
}

export async function readMonth(auth: OAuth2Client, spreadsheetId: string, month: number) {
  return (await readMonthFull(auth, spreadsheetId, month)).rows;
}

/** 1 年分の input を全部読む（output が読めないときの最後の手段） */
export async function readYear(auth: OAuth2Client, spreadsheetId: string) {
  const sheets = api(auth);
  await ensureMonthSheets(sheets, spreadsheetId);
  const all = await readRanges(sheets, spreadsheetId, MONTHS);
  return Object.fromEntries(MONTHS.map((m) => [m, all[m].rows])) as Record<number, EntryWithValues[]>;
}

// ---------- 集計（HOME）：output シートを読むだけ ----------
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** output の読み取り結果。stale: 関数版になっていない／読めない → 書き直す。suspect: 合計はあるのに科目別が空 → 関数が動いていない疑い */
type OutputRead = { list: MonthSummary[] | null; stale: boolean; suspect: boolean };

function parseOutput(month: number, grid: unknown[][] | undefined): { summary: MonthSummary | null; suspect: boolean } {
  const g = grid ?? [];
  const cell = (r: number, c: number) => g[r - 1]?.[c - 1];
  if (cell(1, 4) !== OUTPUT_VERSION) return { summary: null, suspect: false };
  const nums = [3, 4, 5, 7, 8, 9].map((r) => cell(r, 2));
  if (!nums.every(isNum)) return { summary: null, suspect: false };
  const byTitle = (titleCol: number) => {
    const out: Record<string, number> = {};
    for (let r = 12; r <= g.length; r++) {
      const k = cell(r, titleCol);
      const v = cell(r, titleCol + 1);
      if (typeof k !== "string" || k === "") break;
      if (isNum(v)) out[k] = v;
    }
    return out;
  };
  const summary: MonthSummary = {
    month,
    incomeFixed: nums[0] as number,
    incomeTemp: nums[1] as number,
    incomeTotal: nums[2] as number,
    expenseFixed: nums[3] as number,
    expense: nums[4] as number,
    expenseTotal: nums[5] as number,
    incomeByTitle: byTitle(2),
    expenseByTitle: byTitle(6),
  };
  const suspect =
    (summary.incomeTotal !== 0 && Object.keys(summary.incomeByTitle).length === 0) ||
    (summary.expenseTotal !== 0 && Object.keys(summary.expenseByTitle).length === 0);
  return { summary, suspect };
}

async function readOutputs(sheets: sheets_v4.Sheets, spreadsheetId: string): Promise<OutputRead> {
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: MONTHS.map((m) => `'${outputSheet(m)}'!A1:G300`),
    valueRenderOption: "UNFORMATTED_VALUE",
  });
  const parsed = MONTHS.map((m, i) => parseOutput(m, res.data.valueRanges?.[i]?.values as unknown[][]));
  if (parsed.some((p) => !p.summary)) return { list: null, stale: true, suspect: false };
  return { list: parsed.map((p) => p.summary as MonthSummary), stale: false, suspect: parsed.some((p) => p.suspect) };
}

/**
 * HOME・収支入力の月一覧に使う、1 年分の月別集計。output シートを 1 回の読み取りで読む。
 * 関数になっていない古い output は、ここで 1 回だけ関数に書き換える。
 * 関数が動いていない疑いがあるときは、input から計算する（読み取りは増えるが正しい値を出す）。
 */
export async function readYearSummaries(auth: OAuth2Client, spreadsheetId: string) {
  const sheets = api(auth);
  let read: OutputRead;
  try {
    read = await readOutputs(sheets, spreadsheetId);
  } catch {
    read = { list: null, stale: true, suspect: false }; // 月のシートが足りないとき（範囲が読めない）
  }
  if (read.stale) {
    await ensureMonthSheets(sheets, spreadsheetId);
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: "USER_ENTERED", data: outputWrites() },
    });
    read = await readOutputs(sheets, spreadsheetId);
  }
  let list = read.list;
  if (!list || read.suspect) {
    const months = await readYear(auth, spreadsheetId);
    list = MONTHS.map((m) => summarizeMonth(m, months[m]));
  }
  return { summaries: list, total: summarizeYear(list) };
}

function entryCells(e: NewEntry) {
  return [NO_FORMULA, e.incomeTemp || "0", e.incomeFixed || "0", e.expense || "0", e.expenseFixed || "0", safeText(e.accountTitle), safeText(e.content), e.date];
}

/** 月ごとに、いちばん下に行を足す（読み取りなし。No は関数なので数えなくてよい） */
export async function appendEntries(auth: OAuth2Client, spreadsheetId: string, entries: NewEntry[]) {
  const sheets = api(auth);
  const byMonth = new Map<number, NewEntry[]>();
  for (const e of entries) {
    const m = Number(e.date.slice(5, 7));
    byMonth.set(m, [...(byMonth.get(m) ?? []), e]);
  }
  for (const [month, list] of [...byMonth].sort((a, b) => a[0] - b[0])) {
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `'${inputSheet(month)}'!A:H`,
      valueInputOption: "USER_ENTERED",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: list.map(entryCells) },
    });
  }
  await ledgerAdd(spreadsheetId, entries);
}

export type RowContext = Awaited<ReturnType<typeof readMonthFull>>;

export function rowOf(ctx: RowContext, no: number) {
  return ctx.rows.find((r) => r.no === no);
}

/** 行を直接指定して書き換える（行の位置 = No + 1） */
export async function updateEntry(
  auth: OAuth2Client,
  spreadsheetId: string,
  month: number,
  no: number,
  e: NewEntry,
  ctx: RowContext,
) {
  const before = rowOf(ctx, no);
  if (!before) throw new Error(`No.${no} の行が見つかりません`);
  const newMonth = Number(e.date.slice(5, 7));
  if (newMonth !== month) {
    // 月が変わったら元の月から消して新しい月に足す
    await deleteEntry(auth, spreadsheetId, month, no, ctx);
    await appendEntries(auth, spreadsheetId, [e]);
    return;
  }
  const row = no + 1; // 1 行目はヘッダー
  await api(auth).spreadsheets.values.update({
    spreadsheetId,
    range: `'${inputSheet(month)}'!A${row}:H${row}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [entryCells(e)] },
  });
  await ledgerRemove(spreadsheetId, before);
  await ledgerAdd(spreadsheetId, [e]);
}

/** 行をまとめて消す（下の行から）。rows は input の行の位置（No + 1） */
async function deleteRows(sheets: sheets_v4.Sheets, spreadsheetId: string, month: number, rows: number[]) {
  if (!rows.length) return;
  const sheetId = await sheetIdOf(sheets, spreadsheetId, inputSheet(month));
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [...rows]
        .sort((a, b) => b - a)
        .map((row) => ({ deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: row - 1, endIndex: row } } })),
    },
  });
}

/** 古い形式（No が固定の数字）の列を、関数に直す */
async function fixNoColumn(sheets: sheets_v4.Sheets, spreadsheetId: string, month: number, count: number) {
  if (count < 1) return;
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `'${inputSheet(month)}'!A2:A${count + 1}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: Array.from({ length: count }, () => [NO_FORMULA]) },
  });
}

export async function deleteEntry(auth: OAuth2Client, spreadsheetId: string, month: number, no: number, ctx: RowContext) {
  const before = rowOf(ctx, no);
  if (!before) throw new Error(`No.${no} の行が見つかりません`);
  const sheets = api(auth);
  await deleteRows(sheets, spreadsheetId, month, [no + 1]);
  // 関数の No は自動で詰まる。古い形式のときだけ、残りを関数に直す
  if (ctx.legacyNo) await fixNoColumn(sheets, spreadsheetId, month, ctx.count - 1);
  await ledgerRemove(spreadsheetId, before);
}

// ---------- 定期の行の探索・削除・書き換え（定期一覧から使う） ----------
export interface RecurringRowRef {
  month: number;
  /** input の行の位置（1 始まり。ヘッダーが 1） */
  row: number;
  date: string;
}

/** 定期の列（収入（定期）／支出（定期））で、内容と勘定科目が合う行を全月から探す。読み取り 1 回 */
export async function findRecurringRows(
  auth: OAuth2Client,
  spreadsheetId: string,
  kind: "income" | "expense",
  content: string,
  accountTitle: string,
): Promise<RecurringRowRef[]> {
  const sheets = api(auth);
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: MONTHS.map((m) => `'${inputSheet(m)}'!A2:H`),
    valueRenderOption: "FORMULA",
    dateTimeRenderOption: "SERIAL_NUMBER",
  });
  const out: RecurringRowRef[] = [];
  MONTHS.forEach((m, i) => {
    (res.data.valueRanges?.[i]?.values as unknown[][] | undefined)?.forEach((r, idx) => {
      if (!r) return;
      const amountCol = kind === "income" ? r[2] : r[4];
      const has = cellToString(amountCol) !== "" && cellToString(amountCol) !== "0";
      if (has && cellToString(r[6]) === content && cellToString(r[5]) === accountTitle) {
        out.push({ month: m, row: idx + 2, date: cellToIsoDate(r[7]) });
      }
    });
  });
  return out;
}

/** 定期の行を消す（fromDate 以降のものだけ）。定期の金額は通知用の記録に入れていないので、記録の更新は要らない */
export async function deleteRecurringRows(auth: OAuth2Client, spreadsheetId: string, refs: RecurringRowRef[], fromDate: string) {
  const sheets = api(auth);
  const target = refs.filter((r) => r.date >= fromDate);
  const byMonth = new Map<number, number[]>();
  for (const r of target) byMonth.set(r.month, [...(byMonth.get(r.month) ?? []), r.row]);
  for (const [month, rows] of byMonth) await deleteRows(sheets, spreadsheetId, month, rows);
  return target.length;
}

/** 定期の行の内容・勘定科目を書き換える（金額と日付はそのまま） */
export async function renameRecurringRows(
  auth: OAuth2Client,
  spreadsheetId: string,
  refs: RecurringRowRef[],
  to: { content: string; accountTitle: string },
) {
  if (!refs.length) return;
  await api(auth).spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: refs.map((r) => ({ range: `'${inputSheet(r.month)}'!F${r.row}:G${r.row}`, values: [[safeText(to.accountTitle), safeText(to.content)]] })),
    },
  });
}
