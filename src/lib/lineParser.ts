import { normalizeAmount } from "./amount";
import { toIso, nowJst, lastDayOfMonth } from "./date";
import { parseSchedule, type RecurringKind, type Schedule, type Timing } from "./recurring";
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
 *   支出、内容、勘定科目、金額         ← 「支出」は省略できる（上の形と同じ）
 *   内容、臨時収入、金額               ← 収入（臨時）（勘定科目の場所に「臨時収入」と書く）
 *   定期支出、終了月、内容、勘定科目、金額  ← 定期の支出。直前の日付の月から終了月まで、毎月・月末（例：定期支出、12月、家賃、家賃、100000）
 *   定期収入、終了月、内容、金額           ← 定期の収入。同上
 *   （終了月は「12月」「12」「2026-12」「2026年12月」など。定期は末尾に「月初」「月中」「月末」を足すと、その時期に入る。「月初・月末」のように複数も可）
 * 何ヶ月毎・何週間毎などの細かい指定は、アプリの「定期一覧」で直せる。
 */

export const TEMP_INCOME_KEYWORD = "臨時収入";
/** 臨時収入の行に付ける勘定科目 */
export const TEMP_INCOME_TITLE = "収入";
/** 定期収入の行に付ける勘定科目 */
export const FIXED_INCOME_TITLE = "定期収入";

export type ParsedEntry = NewEntry;

/** 一括入力・LINE の「定期支出」「定期収入」の行（金額は保存先のスプレッドシートにだけ入る） */
export interface ParsedRecurring {
  kind: RecurringKind;
  content: string;
  /** 支出の勘定科目（収入は「定期収入」） */
  accountTitle: string;
  amount: string;
  schedule: Schedule;
}

export interface ParseResult {
  entries: ParsedEntry[];
  recurrings: ParsedRecurring[];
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
  const recurrings: ParsedRecurring[] = [];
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

    // 定期支出、終了月、内容、勘定科目、金額［、月初・月中・月末］ ／ 定期収入、終了月、内容、金額［、…］
    if ((fields[0] === "定期支出" && (fields.length === 5 || fields.length === 6)) || (fields[0] === "定期収入" && (fields.length === 4 || fields.length === 5))) {
      const kind: RecurringKind = fields[0] === "定期支出" ? "expense" : "income";
      const [, endText, content, ...rest] = fields;
      const title = kind === "expense" ? rest[0] : FIXED_INCOME_TITLE;
      const amount = normalizeAmount(kind === "expense" ? rest[1] : rest[0]);
      const timingText = kind === "expense" ? rest[2] : rest[1];
      const endMonth = parseEndMonth(endText, year);
      if (!endMonth) {
        errors.push({ line: rawLine, reason: "終了月が読み取れません（例：12月、2026-12）" });
        continue;
      }
      if (!amount) {
        errors.push({ line: rawLine, reason: "金額が読み取れません" });
        continue;
      }
      if (kind === "expense" && !opts.isValidTitle(title)) {
        errors.push({ line: rawLine, reason: `勘定科目「${title}」は登録されていません` });
        continue;
      }
      const timings = parseTimings(timingText);
      if (!timings) {
        errors.push({ line: rawLine, reason: "時期は「月初」「月中」「月末」で書いてください" });
        continue;
      }
      try {
        const schedule = parseSchedule({ type: "monthly", everyMonths: 1, timings, startMonth: date.slice(0, 7), endMonth });
        recurrings.push({ kind, content, accountTitle: title, amount, schedule });
      } catch (e) {
        errors.push({ line: rawLine, reason: (e as Error).message });
      }
      continue;
    }

    // 定期の行なのに項目の数が合わないときは、普通の支出として読まずにエラーにする
    if (fields[0] === "定期支出" || fields[0] === "定期収入") {
      errors.push({
        line: rawLine,
        reason: fields[0] === "定期支出" ? "書き方は「定期支出、終了月、内容、勘定科目、金額」です（内容も必要です）" : "書き方は「定期収入、終了月、内容、金額」です（内容も必要です）",
      });
      continue;
    }

    // 支出、内容、勘定科目、金額（「支出」は省略できる）
    if (fields[0] === "支出" && fields.length === 4) fields.shift();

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

  return { entries, recurrings, errors };
}

/** 「12月」「12」「2026-12」「2026年12月」を YYYY-MM に。年がなければ year。読めなければ null */
export function parseEndMonth(text: string | undefined, year: number): string | null {
  const t = (text ?? "").normalize("NFKC").trim();
  let y = year;
  let m: number;
  const full = /^(\d{4})[-\/年](\d{1,2})月?$/.exec(t);
  if (full) {
    y = Number(full[1]);
    m = Number(full[2]);
  } else {
    const short = /^(\d{1,2})月?$/.exec(t);
    if (!short) return null;
    m = Number(short[1]);
  }
  if (m < 1 || m > 12) return null;
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** 「月末」「月初・月中」などを Timing の配列に。省略は月末。読めなければ null */
function parseTimings(text: string | undefined): Timing[] | null {
  if (!text) return ["end"];
  const map: Record<string, Timing> = { 月初: "start", 月中: "mid", 月末: "end" };
  const out: Timing[] = [];
  for (const part of text.split(/[・\/／+＋\s]+/).filter(Boolean)) {
    if (!map[part]) return null;
    if (!out.includes(map[part])) out.push(map[part]);
  }
  return out.length ? out : null;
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
