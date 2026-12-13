import { lastDayOfMonth, toIso } from "./date";

/**
 * 定期の収入・支出の予定。
 * Firestore には「誰の・どんな内容を・いつ」だけを保存し、金額は保存しない。
 * 金額はスプレッドシートにだけ入る（登録時、ログイン中に書き込む）。
 */
export type RecurringKind = "income" | "expense";
export type Timing = "start" | "mid" | "end";

export type Schedule =
  | {
      type: "monthly";
      /** 何ヶ月毎か（1〜36） */
      everyMonths: number;
      /** 月初（1日）・月中（15日）・月末 */
      timings: Timing[];
      /** 開始日 YYYY-MM-DD（これより前の日付は入れない） */
      startDate: string;
      /** 終了の月 YYYY-MM（その月末まで） */
      endMonth: string;
    }
  | {
      type: "weekly";
      /** 何週間毎か（1〜4） */
      everyWeeks: number;
      /** 曜日（0=日〜6=土） */
      weekday: number;
      startDate: string;
      endMonth: string;
    };

export interface RecurringItem {
  id: string;
  email: string;
  /** ユーザー内での通し番号 */
  no: number;
  kind: RecurringKind;
  content: string;
  /** 支出の勘定科目（収入は「定期収入」） */
  accountTitle: string;
  schedule: Schedule;
  active: boolean;
  /** 行を入れたスプレッドシート（定期一覧から編集・削除するときに使う）と、その年 */
  spreadsheetId?: string;
  year?: number;
}

export const MAX_OCCURRENCES = 400;
export const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const TIMING_LABEL: Record<Timing, string> = { start: "月初", mid: "月中", end: "月末" };
const TIMING_ORDER: Timing[] = ["start", "mid", "end"];

const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isMonth = (s: unknown): s is string => typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** 画面やAPIから来た値を検証して Schedule にする。不正なら理由を投げる */
export function parseSchedule(raw: unknown): Schedule {
  const b = (raw ?? {}) as Record<string, unknown>;
  const startDate = b.startDate;
  const endMonth = b.endMonth;
  if (!isDate(startDate)) throw new Error("開始日を入れてください");
  if (!isMonth(endMonth)) throw new Error("終了の月を入れてください");
  if (endMonth < startDate.slice(0, 7)) throw new Error("終了の月は開始日の月以降にしてください");
  if (b.type === "monthly") {
    const everyMonths = Number(b.everyMonths);
    if (!Number.isInteger(everyMonths) || everyMonths < 1 || everyMonths > 36) throw new Error("何ヶ月毎かは 1〜36 で選んでください");
    const given = Array.isArray(b.timings) ? b.timings : [];
    const timings = TIMING_ORDER.filter((t) => given.includes(t));
    if (!timings.length) throw new Error("月初・月中・月末のどれかを選んでください");
    return { type: "monthly", everyMonths, timings, startDate, endMonth };
  }
  if (b.type === "weekly") {
    const everyWeeks = Number(b.everyWeeks);
    const weekday = Number(b.weekday);
    if (!Number.isInteger(everyWeeks) || everyWeeks < 1 || everyWeeks > 4) throw new Error("何週間毎かは 1〜4 で選んでください");
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new Error("曜日を選んでください");
    return { type: "weekly", everyWeeks, weekday, startDate, endMonth };
  }
  throw new Error("定期の種類（月毎・週毎）を選んでください");
}

function monthIndex(ym: string) {
  return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
}

/** 予定の日付を、指定した年の範囲で全部出す（古い順） */
export function occurrences(s: Schedule, year: number): string[] {
  const out: string[] = [];
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  if (s.type === "monthly") {
    const first = monthIndex(s.startDate.slice(0, 7));
    const last = monthIndex(s.endMonth);
    for (let mi = first; mi <= last; mi += s.everyMonths) {
      const y = Math.floor(mi / 12);
      const m = (mi % 12) + 1;
      if (y !== year) continue;
      for (const t of s.timings) {
        const day = t === "start" ? 1 : t === "mid" ? 15 : lastDayOfMonth(y, m);
        const iso = toIso({ year: y, month: m, day });
        if (iso >= s.startDate) out.push(iso);
      }
    }
  } else {
    const [sy, sm, sd] = s.startDate.split("-").map(Number);
    const start = Date.UTC(sy, sm - 1, sd);
    const startWd = new Date(start).getUTCDay();
    let t = start + ((s.weekday - startWd + 7) % 7) * 86400000;
    const [ey, em] = s.endMonth.split("-").map(Number);
    const endIso = toIso({ year: ey, month: em, day: lastDayOfMonth(ey, em) });
    for (let i = 0; i < 2000; i++, t += s.everyWeeks * 7 * 86400000) {
      const d = new Date(t);
      const iso = toIso({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
      if (iso > endIso || iso > yearEnd) break;
      if (iso >= yearStart) out.push(iso);
    }
  }
  return out.sort();
}

/** 通知・一覧に出す「いつ」の説明（金額は含めない） */
export function scheduleLabel(s: Schedule): string {
  const until = `${s.endMonth.slice(0, 4)}年${Number(s.endMonth.slice(5, 7))}月まで`;
  if (s.type === "monthly") {
    const every = s.everyMonths === 1 ? "毎月" : `${s.everyMonths}ヶ月毎`;
    return `${every} ${s.timings.map((t) => TIMING_LABEL[t]).join("・")}（${until}）`;
  }
  return `${s.everyWeeks}週間毎 ${WEEKDAYS[s.weekday]}曜日（${until}）`;
}
