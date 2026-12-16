import "server-only";
import { google, type Auth, type sheets_v4 } from "googleapis";
import { amountValue, safeText } from "../amount";
import {
  MONTHS,
  TOTAL_SHEET,
  inputSheet,
  outputAppendWrites,
  outputFormulaRows,
  outputSheet,
  parseTotal,
  totalAppendWrites,
  totalFormulaRows,
} from "../sheetFormulas";
import { spreadsheetName, summarizeYear } from "../summary";
import type { EntryRow, EntryWithValues, NewEntry } from "../types";
import { moveToFolder } from "./drive";

type OAuth2Client = Auth.OAuth2Client;

export const INPUT_HEADER = ["No", "収入（臨時）", "収入（定期）", "支出", "支出（定期）", "勘定科目", "内容", "日付"];
/** No の列は「行番号 − 1」の関数にする（行を消しても自動で詰まり、アプリが振り直さなくてよい） */
export const NO_FORMULA = "=ROW()-1";


function api(auth: OAuth2Client) {
  return google.sheets({ version: "v4", auth });
}

/** 関数の広がる先に古い値が残っていると展開できない（#REF!）ので、集計用のシートは先に全部消す */
async function clearAggregateSheets(sheets: sheets_v4.Sheets, spreadsheetId: string) {
  await sheets.spreadsheets.values.batchClear({
    spreadsheetId,
    requestBody: { ranges: [...MONTHS.map((m) => `'${outputSheet(m)}'!A1:Z1000`), `'${TOTAL_SHEET}'!A1:Z1000`] },
  });
}

function outputWrites(expenseTitles: string[]) {
  return [
    ...MONTHS.map((m) => ({ range: `'${outputSheet(m)}'!A1`, values: outputFormulaRows(m, expenseTitles) })),
    { range: `'${TOTAL_SHEET}'!A1`, values: totalFormulaRows(expenseTitles) },
  ];
}

/** 新しい年のスプレッドシートを作り、HouseholdFinances フォルダに入れる */
export async function createYearSpreadsheet(auth: OAuth2Client, folderId: string, year: number, userName: string, expenseTitles: string[]) {
  const sheets = api(auth);
  const res = await sheets.spreadsheets.create({
    requestBody: {
      properties: { title: spreadsheetName(year, userName), locale: "ja_JP", timeZone: "Asia/Tokyo" },
      sheets: MONTHS.flatMap((m) => [
        { properties: { title: inputSheet(m), gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: outputSheet(m) } },
      ]).concat([{ properties: { title: TOTAL_SHEET } }]),
    },
    fields: "spreadsheetId,properties.title",
  });
  const id = res.data.spreadsheetId!;
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: id,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: [...MONTHS.map((m) => ({ range: `'${inputSheet(m)}'!A1:H1`, values: [INPUT_HEADER] })), ...outputWrites(expenseTitles)],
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
  const missing = [...MONTHS.flatMap((m) => [inputSheet(m), outputSheet(m)]), TOTAL_SHEET].filter((t) => !titles.has(t));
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

// ---------- 集計（HOME・収支入力の月一覧）：total シートを 1 回読むだけ ----------
const TOTAL_RANGE = `'${TOTAL_SHEET}'!A1:V400`;

async function readTotal(sheets: sheets_v4.Sheets, spreadsheetId: string) {
  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: TOTAL_RANGE, valueRenderOption: "UNFORMATTED_VALUE" });
  return parseTotal(res.data.values as unknown[][] | undefined);
}

export class TotalSheetError extends Error {}

/**
 * 1 年分の月別集計。total シート（各月の output を参照して 1 枚にまとめたもの）を 1 回の読み取りで読む。
 * - 最新の形になっていない家計簿（total が無い・目印が違う）や、関数が動いていないときは、
 *   集計用のシートを消して作り直す（1 回だけ）。それでも直らなければ、原因のセルを示すエラーにする。
 * - expectedTitles（共通＋スプレッドシート別の支出の勘定科目）のうち、output にまだ無いものは、下に行を足す。
 *   足りないかどうかは、いま読んだ total の内容と比べるだけなので、追加の読み取りはない。
 */
export async function readYearSummaries(auth: OAuth2Client, spreadsheetId: string, expectedTitles: string[]) {
  const sheets = api(auth);
  let read: Awaited<ReturnType<typeof readTotal>>;
  try {
    read = await readTotal(sheets, spreadsheetId);
  } catch {
    read = { ok: false, reason: "stale", detail: "total シートがありません" }; // シートが無いと範囲が読めない
  }
  if (!read.ok) {
    await ensureMonthSheets(sheets, spreadsheetId);
    await clearAggregateSheets(sheets, spreadsheetId);
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: { valueInputOption: "USER_ENTERED", data: outputWrites(expectedTitles) },
    });
    read = await readTotal(sheets, spreadsheetId);
  } else {
    const known = read.expenseTitles;
    const missing = expectedTitles.filter((t) => !known.includes(t));
    if (missing.length) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: "USER_ENTERED",
          data: [...outputAppendWrites(missing, known.length), ...totalAppendWrites(missing, known.length)],
        },
      });
      read = await readTotal(sheets, spreadsheetId);
    }
  }
  if (!read.ok) throw new TotalSheetError(`集計シートが計算できていません：${read.detail}`);
  return { summaries: read.summaries, total: summarizeYear(read.summaries) };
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
      insertDataOption: "OVERWRITE",
      requestBody: { values: list.map(entryCells) },
    });
  }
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
}

// ---------- 定期の行の探索・削除・書き換え（定期一覧から使う） ----------
export interface RecurringRowRef {
  month: number;
  /** input の行の位置（1 始まり。ヘッダーが 1） */
  row: number;
  date: string;
  /** その行の金額（数値か「=1000-640」のような式） */
  amount: string;
}

const isBlank = (v: unknown) => {
  const t = cellToString(v);
  return t === "" || t === "0";
};

/**
 * 定期の行（枠）を探す。内容・勘定科目・種類が合い、定期の列だけに金額（空や 0 の「枠だけ」も含む）がある行。
 * 普通の支出・臨時収入の行（ほかの金額の列に値がある行）は対象にしない。
 * months を渡すと、その月の input だけを読む（定期の日付が分かっているときは、その月だけで足りる）。
 */
export async function findRecurringRows(
  auth: OAuth2Client,
  spreadsheetId: string,
  kind: "income" | "expense",
  content: string,
  accountTitle: string,
  months: number[] = MONTHS,
): Promise<RecurringRowRef[]> {
  if (!months.length) return [];
  const sheets = api(auth);
  const res = await sheets.spreadsheets.values.batchGet({
    spreadsheetId,
    ranges: months.map((m) => `'${inputSheet(m)}'!A2:H`),
    valueRenderOption: "FORMULA",
    dateTimeRenderOption: "SERIAL_NUMBER",
  });
  const out: RecurringRowRef[] = [];
  months.forEach((m, i) => {
    (res.data.valueRanges?.[i]?.values as unknown[][] | undefined)?.forEach((r, idx) => {
      if (!r) return;
      // 列：B 収入（臨時）, C 収入（定期）, D 支出, E 支出（定期）
      const slot = kind === "income" ? r[2] : r[4];
      const others = kind === "income" ? [r[1], r[3], r[4]] : [r[1], r[2], r[3]];
      if (!others.every(isBlank)) return;
      if (cellToString(r[6]) === content && cellToString(r[5]) === accountTitle) {
        out.push({ month: m, row: idx + 2, date: cellToIsoDate(r[7]), amount: cellToString(slot) });
      }
    });
  });
  return out;
}

/** 定期の行の金額だけを書き換える（行の位置はそのまま）。kind で、収入（定期）か支出（定期）の列を選ぶ */
export async function setRecurringAmounts(
  auth: OAuth2Client,
  spreadsheetId: string,
  kind: "income" | "expense",
  items: { month: number; row: number; amount: string }[],
) {
  if (!items.length) return;
  const col = kind === "income" ? "C" : "E";
  await api(auth).spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "USER_ENTERED",
      data: items.map((it) => ({ range: `'${inputSheet(it.month)}'!${col}${it.row}`, values: [[it.amount]] })),
    },
  });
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
