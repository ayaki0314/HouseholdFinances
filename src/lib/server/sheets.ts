import "server-only";
import { google, type Auth, type sheets_v4 } from "googleapis";
import { amountValue, safeText } from "../amount";
import { outputSheetValues, spreadsheetName, summarizeMonth } from "../summary";
import type { EntryRow, EntryWithValues, NewEntry } from "../types";
import { rebuildLedger } from "./store";
import { moveToFolder } from "./drive";

type OAuth2Client = Auth.OAuth2Client;

export const INPUT_HEADER = ["No", "収入（臨時）", "収入（定期）", "支出", "支出（定期）", "勘定科目", "内容", "日付"];
export const inputSheet = (m: number) => `${m}月_input`;
export const outputSheet = (m: number) => `${m}月_output`;
const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

function api(auth: OAuth2Client) {
  return google.sheets({ version: "v4", auth });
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
      valueInputOption: "RAW",
      data: MONTHS.flatMap((m) => [
        { range: `'${inputSheet(m)}'!A1:H1`, values: [INPUT_HEADER] },
        { range: `'${outputSheet(m)}'!A1`, values: outputSheetValues(summarizeMonth(m, [])) },
      ]),
    },
  });
  await moveToFolder(auth, id, folderId);
  return { id, name: res.data.properties!.title! };
}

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
    const headers = missing.filter((t) => t.endsWith("_input"));
    if (headers.length) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: "RAW",
          data: headers.map((t) => ({ range: `'${t}'!A1:H1`, values: [INPUT_HEADER] })),
        },
      });
    }
  }
  return titles;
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

function toRows(formulaRows: unknown[][] = [], valueRows: unknown[][] = []): EntryWithValues[] {
  const out: EntryWithValues[] = [];
  formulaRows.forEach((r, i) => {
    if (!r || r.every((c) => c === "" || c === null || c === undefined)) return;
    const vals = valueRows[i] ?? [];
    const row: EntryRow = {
      no: Number(r[0]) || i + 1,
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
  return out;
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
  const result: Record<number, EntryWithValues[]> = {};
  months.forEach((m, i) => {
    result[m] = toRows(
      formulas.data.valueRanges?.[i]?.values as unknown[][],
      values.data.valueRanges?.[i]?.values as unknown[][],
    );
  });
  return result;
}

export async function readYear(auth: OAuth2Client, spreadsheetId: string) {
  const sheets = api(auth);
  await ensureMonthSheets(sheets, spreadsheetId);
  return readRanges(sheets, spreadsheetId, MONTHS);
}

export async function readMonth(auth: OAuth2Client, spreadsheetId: string, month: number) {
  return (await readRanges(api(auth), spreadsheetId, [month]))[month];
}

function entryCells(no: number, e: NewEntry) {
  return [no, e.incomeTemp || "0", e.incomeFixed || "0", e.expense || "0", e.expenseFixed || "0", safeText(e.accountTitle), safeText(e.content), e.date];
}

/** output シートと通知用記録を作り直す */
async function refreshMonth(auth: OAuth2Client, spreadsheetId: string, month: number) {
  const sheets = api(auth);
  const rows = await readMonth(auth, spreadsheetId, month);
  await sheets.spreadsheets.values.clear({ spreadsheetId, range: `'${outputSheet(month)}'!A:Z` });
  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `'${outputSheet(month)}'!A1`,
    valueInputOption: "RAW",
    requestBody: { values: outputSheetValues(summarizeMonth(month, rows)) },
  });
  await rebuildLedger(spreadsheetId, month, rows);
  return rows;
}

/** 月ごとに行を追加する（No は入力順の連番） */
export async function appendEntries(auth: OAuth2Client, spreadsheetId: string, entries: NewEntry[]) {
  const sheets = api(auth);
  await ensureMonthSheets(sheets, spreadsheetId);
  const byMonth = new Map<number, NewEntry[]>();
  for (const e of entries) {
    const m = Number(e.date.slice(5, 7));
    byMonth.set(m, [...(byMonth.get(m) ?? []), e]);
  }
  for (const [month, list] of byMonth) {
    const current = await readMonth(auth, spreadsheetId, month);
    let no = current.reduce((max, r) => Math.max(max, r.no), 0);
    await sheets.spreadsheets.values.append({
      spreadsheetId,
      range: `'${inputSheet(month)}'!A:H`,
      valueInputOption: "USER_ENTERED",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: list.map((e) => entryCells(++no, e)) },
    });
    await refreshMonth(auth, spreadsheetId, month);
  }
}

async function rowIndexOf(auth: OAuth2Client, spreadsheetId: string, month: number, no: number) {
  const res = await api(auth).spreadsheets.values.get({
    spreadsheetId,
    range: `'${inputSheet(month)}'!A2:A`,
    valueRenderOption: "UNFORMATTED_VALUE",
  });
  const idx = (res.data.values ?? []).findIndex((r) => Number(r[0]) === no);
  if (idx < 0) throw new Error(`No.${no} の行が見つかりません`);
  return idx + 2; // 1 行目はヘッダー
}

export async function updateEntry(auth: OAuth2Client, spreadsheetId: string, month: number, no: number, e: NewEntry) {
  const newMonth = Number(e.date.slice(5, 7));
  if (newMonth !== month) {
    // 月が変わったら元の月から消して新しい月に追加
    await deleteEntry(auth, spreadsheetId, month, no);
    await appendEntries(auth, spreadsheetId, [e]);
    return;
  }
  const row = await rowIndexOf(auth, spreadsheetId, month, no);
  await api(auth).spreadsheets.values.update({
    spreadsheetId,
    range: `'${inputSheet(month)}'!A${row}:H${row}`,
    valueInputOption: "USER_ENTERED",
    requestBody: { values: [entryCells(no, e)] },
  });
  await refreshMonth(auth, spreadsheetId, month);
}

export async function deleteEntry(auth: OAuth2Client, spreadsheetId: string, month: number, no: number) {
  const sheets = api(auth);
  const titles = await ensureMonthSheets(sheets, spreadsheetId);
  const row = await rowIndexOf(auth, spreadsheetId, month, no);
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [
        {
          deleteDimension: {
            range: { sheetId: titles.get(inputSheet(month)), dimension: "ROWS", startIndex: row - 1, endIndex: row },
          },
        },
      ],
    },
  });
  // No を入力順の連番に振り直す
  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: `'${inputSheet(month)}'!A2:A` });
  const count = res.data.values?.length ?? 0;
  if (count) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: `'${inputSheet(month)}'!A2:A${count + 1}`,
      valueInputOption: "RAW",
      requestBody: { values: Array.from({ length: count }, (_, i) => [i + 1]) },
    });
  }
  await refreshMonth(auth, spreadsheetId, month);
}
