import { normalizeAmount } from "./amount";
import { toIso, nowJst, lastDayOfMonth } from "./date";
import { parseSchedule, type RecurringKind, type Schedule, type Timing } from "./recurring";
import type { NewEntry } from "./types";

/**
 * LINE・テキスト入力で送られたテキストを家計簿の行に変換する（ルールベース、AI なし）。
 *
 * 書き方（区切りは必ず全角の「、」。金額の「,」はあってもなくても可。日付の行や内容の行は必ず改行する）:
 *   1/1                                  ← 日付（mm/dd）。省略時は当日。以降の行に適用。途中で何度でも書ける
 *   ドラッグストア、日用品費、1,000        ← 支出：内容、勘定科目、金額（先頭に「支出、」を付けてもよい）
 *   うち、飲み物、食費、500               ← 直前の支出から差し引いて別行にする
 *   収入、1月副業、30000                  ← 収入（臨時）：収入、内容、金額（「収入」は省略不可）
 *   定期支出、1月、6月、1か月、月末、定期家賃、家賃、50,000
 *       ← 定期支出、開始月、終了月、頻度、定期、内容、勘定科目、金額
 *   定期収入、1月、6月、1か月、月末、1月売上、200000
 *       ← 定期収入、開始月、終了月、頻度、定期、内容、金額
 *   頻度は「○か月」（1〜12）か「○週間」（1〜4）。定期は、○か月なら月初・月中・月末（「月初・月末」のように複数も可）、
 *   ○週間なら曜日（月・火・…・日。「月曜」「月曜日」でも可）。開始月・終了月は「1月」「2026-01」「2026年1月」など。
 * 金額は「209×2」「1000-640」のような式や、「-500」のマイナスも使える。
 */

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

/** 全角の「、」だけで区切る（金額の「1,000」の「,」は桁区切りとして残る） */
export function splitFields(line: string): string[] {
  return line
    .split("、")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

export function looksLikeEntryText(text: string): boolean {
  return text.split(/\r?\n/).some((l) => splitFields(l.normalize("NFKC")).length >= 3);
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

    // 定期支出、開始月、終了月、頻度、定期、内容、勘定科目、金額 ／ 定期収入、開始月、終了月、頻度、定期、内容、金額
    if ((fields[0] === "定期支出" && fields.length === 8) || (fields[0] === "定期収入" && fields.length === 7)) {
      const kind: RecurringKind = fields[0] === "定期支出" ? "expense" : "income";
      const [, startText, endText, freqText, whenText, content, ...rest] = fields;
      const title = kind === "expense" ? rest[0] : FIXED_INCOME_TITLE;
      const amount = normalizeAmount(kind === "expense" ? rest[1] : rest[0]);
      const startMonth = parseEndMonth(startText, year);
      const endMonth = parseEndMonth(endText, year);
      if (!startMonth) {
        errors.push({ line: rawLine, reason: "開始月が読み取れません（例：1月、2026-01）" });
        continue;
      }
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
      const freq = parseFrequency(freqText);
      if (!freq) {
        errors.push({ line: rawLine, reason: "頻度は「1か月」（1〜12）か「2週間」（1〜4）の形で書いてください" });
        continue;
      }
      try {
        let schedule: Schedule;
        if (freq.unit === "month") {
          const timings = parseTimings(whenText);
          if (!timings) {
            errors.push({ line: rawLine, reason: "「○か月」のときの定期は、「月初」「月中」「月末」で書いてください" });
            continue;
          }
          schedule = parseSchedule({ type: "monthly", everyMonths: freq.n, timings, startMonth, endMonth });
        } else {
          const weekday = parseWeekday(whenText);
          if (weekday === null) {
            errors.push({ line: rawLine, reason: "「○週間」のときの定期は、曜日（月・火・水・木・金・土・日）で書いてください" });
            continue;
          }
          schedule = parseSchedule({ type: "weekly", everyWeeks: freq.n, weekdays: [weekday], startMonth, endMonth });
        }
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
        reason:
          fields[0] === "定期支出"
            ? "書き方は「定期支出、開始月、終了月、頻度、定期、内容、勘定科目、金額」です"
            : "書き方は「定期収入、開始月、終了月、頻度、定期、内容、金額」です",
      });
      continue;
    }

    // 収入、内容、金額（臨時の収入。「収入」は省略できない）
    if (fields[0] === "収入") {
      if (fields.length !== 3) {
        errors.push({ line: rawLine, reason: "書き方は「収入、内容、金額」です" });
        continue;
      }
      const amount = normalizeAmount(fields[2]);
      if (!amount) {
        errors.push({ line: rawLine, reason: "金額が読み取れません" });
        continue;
      }
      entries.push(row({ content: fields[1], accountTitle: TEMP_INCOME_TITLE, date, incomeTemp: amount }));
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
      if (!opts.isValidTitle(title)) {
        errors.push({ line: rawLine, reason: `勘定科目「${title}」は登録されていません` });
        continue;
      }
      entries.push(row({ content, accountTitle: title, date, expense: amount }));
      continue;
    }

    errors.push({
      line: rawLine,
      reason: line.includes(",") && !line.includes("、") ? "区切りは全角の「、」にしてください（例：ご飯、食費、1000）" : "書き方が読み取れません（内容、勘定科目、金額）",
    });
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

/** 「1か月」「2ヶ月」「3週間」を読む。月は 1〜12、週は 1〜4 は parseSchedule が確かめる */
function parseFrequency(text: string | undefined): { unit: "month" | "week"; n: number } | null {
  const t = (text ?? "").normalize("NFKC").trim();
  const m = /^(\d{1,2})\s*[かカヶヵケ]月毎?$/.exec(t);
  if (m) return { unit: "month", n: Number(m[1]) };
  const w = /^(\d{1,2})\s*週間?毎?$/.exec(t);
  if (w) return { unit: "week", n: Number(w[1]) };
  return null;
}

/** 「月」「月曜」「月曜日」を 0（日）〜6（土）に */
function parseWeekday(text: string | undefined): number | null {
  const m = /^([日月火水木金土])(?:曜日?)?$/.exec((text ?? "").normalize("NFKC").trim());
  return m ? "日月火水木金土".indexOf(m[1]) : null;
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
