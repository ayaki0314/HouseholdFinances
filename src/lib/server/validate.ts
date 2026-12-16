import "server-only";
import { normalizeAmount } from "../amount";
import { FIXED_INCOME_TITLE, TEMP_INCOME_TITLE } from "../lineParser";
import type { NewEntry } from "../types";
import { BadRequest } from "./http";

export function parseEntryBody(body: unknown, titles: Set<string>, year: number): NewEntry {
  const b = (body ?? {}) as Record<string, unknown>;
  const date = String(b.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) !== year) {
    throw new BadRequest(`日付は ${year} 年の日付を入れてください`);
  }
  const accountTitle = String(b.accountTitle ?? "").trim();
  if (!titles.has(accountTitle)) throw new BadRequest(`勘定科目「${accountTitle}」は登録されていません`);
  const content = String(b.content ?? "").trim().slice(0, 200);
  const amount = (k: string) => {
    const raw = String(b[k] ?? "0").trim() || "0";
    const v = normalizeAmount(raw);
    if (v === null) throw new BadRequest(`金額「${raw}」が読み取れません`);
    return v;
  };
  return {
    date,
    accountTitle,
    content,
    incomeTemp: amount("incomeTemp"),
    incomeFixed: amount("incomeFixed"),
    expense: amount("expense"),
    expenseFixed: amount("expenseFixed"),
  };
}

export function isEmail(s: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}

function dateIn(year: number, v: unknown) {
  const date = String(v ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) !== year) {
    throw new BadRequest(`日付は ${year} 年の日付を入れてください`);
  }
  return date;
}

function amountOf(v: unknown) {
  const raw = String(v ?? "").trim();
  const n = raw ? normalizeAmount(raw) : null;
  if (n === null || n === "0") throw new BadRequest(raw ? `金額「${raw}」が読み取れません` : "金額を入れてください");
  return n;
}

/** 収支入力の「収入」「支出」：支出は支出の列、収入は収入（臨時）の列に入る */
export function parseSimpleEntry(body: unknown, kind: "income" | "expense", titles: Set<string>, year: number): NewEntry {
  const b = (body ?? {}) as Record<string, unknown>;
  const date = dateIn(year, b.date);
  const content = String(b.content ?? "").trim().slice(0, 200);
  const amount = amountOf(b.amount);
  if (kind === "income") {
    return { date, accountTitle: TEMP_INCOME_TITLE, content, incomeTemp: amount, incomeFixed: "0", expense: "0", expenseFixed: "0" };
  }
  const accountTitle = String(b.accountTitle ?? "").trim();
  if (!titles.has(accountTitle)) throw new BadRequest(`勘定科目「${accountTitle}」は登録されていません`);
  return { date, accountTitle, content, incomeTemp: "0", incomeFixed: "0", expense: amount, expenseFixed: "0" };
}

/** 定期の登録：収入は「収入（定期）」、支出は「支出（定期）」の列に入る */
export function recurringEntry(kind: "income" | "expense", date: string, content: string, accountTitle: string, amount: string): NewEntry {
  return {
    date,
    content,
    accountTitle: kind === "income" ? FIXED_INCOME_TITLE : accountTitle,
    incomeTemp: "0",
    incomeFixed: kind === "income" ? amount : "0",
    expense: "0",
    expenseFixed: kind === "expense" ? amount : "0",
  };
}

/** 定期の金額の入力欄（空欄は「金額を入れていない枠」で "0"）を、シートに書ける形にする */
export function slotAmount(raw: unknown, date?: string): string {
  const t = String(raw ?? "").trim();
  if (!t) return "0";
  const v = normalizeAmount(t);
  if (v === null) throw new BadRequest(`${date ? `${date.slice(5).replace("-", "/")} の` : ""}金額「${t}」が読み取れません`);
  return v;
}

/** 日付ごとの金額 { "2026-01-31": "50,000", … } を検証する（日付は枠の日付だけ） */
export function parseSlotAmounts(raw: unknown, allowedDates: string[]): Record<string, string> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new BadRequest("日付ごとの金額の形が正しくありません");
  const allowed = new Set(allowedDates);
  const out: Record<string, string> = {};
  for (const [date, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!allowed.has(date)) continue;
    out[date] = slotAmount(v, date);
  }
  return out;
}

/** 定期の登録：金額は日付ごと（amounts）。空欄の日付は、金額を入れていない枠になる */
export function parseRecurringBody(body: unknown, titles: Set<string>) {
  const b = (body ?? {}) as Record<string, unknown>;
  const kind = b.kind === "income" ? "income" : b.kind === "expense" ? "expense" : null;
  if (!kind) throw new BadRequest("収入か支出を選んでください");
  const content = String(b.content ?? "").trim().slice(0, 200);
  if (!content) throw new BadRequest("内容を入れてください");
  const accountTitle = kind === "income" ? FIXED_INCOME_TITLE : String(b.accountTitle ?? "").trim();
  if (kind === "expense" && !titles.has(accountTitle)) throw new BadRequest(`勘定科目「${accountTitle}」は登録されていません`);
  return { kind, content, accountTitle, amountsRaw: b.amounts, scheduleRaw: b.schedule } as const;
}
