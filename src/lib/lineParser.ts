import { normalizeAmount } from "./amount";
import { toIso, nowJst, lastDayOfMonth } from "./date";
import type { NewEntry } from "./types";

/**
 * LINE で送られたテキストを家計簿の行に変換する（ルールベース、AI なし）。
 *
 * 書き方:
 *   2026            ← 年（省略時は今年）
 *   1/1             ← 日付（省略時は今日）。以降の行に適用。途中で何度でも書ける
 *   ご飯、食費、1000                 ← 内容、勘定科目、金額
 *   うち、タバコ、趣味費、640         ← 直前の支出から差し引いて別行にする
 *   田町駅と渋谷駅、交通費、209×2     ← 式もOK
 *   1月売上、臨時収入、1000           ← 収入（臨時）
 *   割り勘、食費、-500                ← マイナスもOK
 *
 * 定期の収入・支出は、スケジュール（何ヶ月毎・何週間毎など）が要るので、アプリの収支入力で登録する。
 */

export const TEMP_INCOME_KEYWORD = "臨時収入";
/** 臨時収入の行に付ける勘定科目 */
export const TEMP_INCOME_TITLE = "収入";
/** 定期収入の行に付ける勘定科目 */
export const FIXED_INCOME_TITLE = "定期収入";

export type ParsedEntry = NewEntry;

export interface ParseResult {
  entries: ParsedEntry[];
  errors: { line: string; reason: string }[];
}

export interface ParseOptions {
  now?: Date;
  /** 勘定科目が使えるか（共通＋ユーザー独自の科目） */
  isValidTitle: (title: string) => boolean;
}

/** 「、」「，」と、桁区切りではない「,」で区切る */
export function splitFields(line: string): string[] {
  return line
    .split(/[、，]|(?<!\d),|,(?!\d{3}(?:\D|$))/)
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

export function looksLikeEntryText(text: string): boolean {
  return text.split(/\r?\n/).some((l) => splitFields(l).length >= 3);
}

export function parseLineText(text: string, opts: ParseOptions): ParseResult {
  const today = nowJst(opts.now);
  let year = today.year;
  let month = today.month;
  let day = today.day;
  const entries: ParsedEntry[] = [];
  const errors: ParseResult["errors"] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.normalize("NFKC").trim();
    if (line === "") continue;

    if (/^\d{4}年?$/.test(line)) {
      year = Number(line.slice(0, 4));
      continue;
    }
    const dm = /^(\d{1,2})[\/月](\d{1,2})日?$/.exec(line);
    if (dm) {
      const m = Number(dm[1]);
      const d = Number(dm[2]);
      if (m < 1 || m > 12 || d < 1 || d > lastDayOfMonth(year, m)) {
        errors.push({ line: rawLine, reason: "日付が正しくありません" });
      } else {
        month = m;
        day = d;
      }
      continue;
    }

    const fields = splitFields(line);
    const date = toIso({ year, month, day });

    // うち、内容、勘定科目、金額
    if (fields[0] === "うち" && fields.length === 4) {
      const [, content, title, rawAmount] = fields;
      const amount = normalizeAmount(rawAmount);
      const prev = entries[entries.length - 1];
      if (!amount) {
        errors.push({ line: rawLine, reason: "金額が読み取れません" });
        continue;
      }
      if (!prev || prev.expense === "0") {
        errors.push({ line: rawLine, reason: "「うち」の前に支出の行が必要です" });
        continue;
      }
      if (!opts.isValidTitle(title)) {
        errors.push({ line: rawLine, reason: `勘定科目「${title}」は登録されていません` });
        continue;
      }
      prev.expense = `=${prev.expense.replace(/^=/, "")}-${amount.replace(/^=/, "")}`;
      entries.push(row({ content, accountTitle: title, date, expense: amount }));
      continue;
    }

    // 内容、勘定科目、金額
    if (fields.length === 3) {
      const [content, title, rawAmount] = fields;
      const amount = normalizeAmount(rawAmount);
      if (!amount) {
        errors.push({ line: rawLine, reason: "金額が読み取れません" });
        continue;
      }
      if (title === TEMP_INCOME_KEYWORD) {
        entries.push(row({ content, accountTitle: TEMP_INCOME_TITLE, date, incomeTemp: amount }));
        continue;
      }
      if (!opts.isValidTitle(title)) {
        errors.push({ line: rawLine, reason: `勘定科目「${title}」は登録されていません` });
        continue;
      }
      entries.push(row({ content, accountTitle: title, date, expense: amount }));
      continue;
    }

    errors.push({ line: rawLine, reason: "書き方が読み取れません（内容、勘定科目、金額）" });
  }

  return { entries, errors };
}

function row(p: {
  content: string;
  accountTitle: string;
  date: string;
  incomeTemp?: string;
  expense?: string;
}): ParsedEntry {
  return {
    content: p.content,
    accountTitle: p.accountTitle,
    date: p.date,
    incomeTemp: p.incomeTemp ?? "0",
    incomeFixed: "0",
    expense: p.expense ?? "0",
    expenseFixed: "0",
  };
}
