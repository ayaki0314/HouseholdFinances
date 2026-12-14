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
      /** 何ヶ月毎か（1〜12） */
      everyMonths: number;
      /** 月初（1日）・月中（15日）・月末 */
      timings: Timing[];
      /** 開始の月 YYYY-MM（その月から。開始日は持たない） */
      startMonth: string;
      /** 終了の月 YYYY-MM（その月末まで） */
      endMonth: string;
    }
  | {
      type: "weekly";
      /** 何週間毎か（1〜4） */
      everyWeeks: number;
      /** 曜日（0=日〜6=土） */
      weekday: number;
      startMonth: string;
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
  /** 停止した日 YYYY-MM-DD（停止すると、この日の翌日以降の行をスプレッドシートから消す）。停止していなければ無い */
  stoppedAt?: string;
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
  // 古いデータ（startDate）も読める
  const startMonth = isMonth(b.startMonth) ? b.startMonth : isDate(b.startDate) ? b.startDate.slice(0, 7) : null;
  const endMonth = b.endMonth;
  if (!startMonth) throw new Error("開始の月を入れてください");
  if (!isMonth(endMonth)) throw new Error("終了の月を入れてください");
  if (endMonth < startMonth) throw new Error("終了の月は開始の月以降にしてください");
  if (b.type === "monthly") {
    const everyMonths = Number(b.everyMonths);
    if (!Number.isInteger(everyMonths) || everyMonths < 1 || everyMonths > 12) throw new Error("何ヶ月毎かは 1〜12 で選んでください");
    const given = Array.isArray(b.timings) ? b.timings : [];
    const timings = TIMING_ORDER.filter((t) => given.includes(t));
    if (!timings.length) throw new Error("月初・月中・月末のどれかを選んでください");
    return { type: "monthly", everyMonths, timings, startMonth, endMonth };
  }
  if (b.type === "weekly") {
    const everyWeeks = Number(b.everyWeeks);
    const weekday = Number(b.weekday);
    if (!Number.isInteger(everyWeeks) || everyWeeks < 1 || everyWeeks > 4) throw new Error("何週間毎かは 1〜4 で選んでください");
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) throw new Error("曜日を選んでください");
    return { type: "weekly", everyWeeks, weekday, startMonth, endMonth };
  }
  throw new Error("定期の種類（月毎・週毎）を選んでください");
}

function monthIndex(ym: string) {
  return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
}

/** 予定の日付を、指定した年の範囲で全部出す（古い順） */
/** 保存済みの古い形（startDate）も含めて、開始の月を取り出す */
export function startMonthOf(s: Schedule): string {
  const legacy = (s as unknown as { startDate?: string }).startDate;
  return s.startMonth ?? legacy?.slice(0, 7) ?? s.endMonth;
}

export function occurrences(s: Schedule, year: number): string[] {
  const out: string[] = [];
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  if (s.type === "monthly") {
    const first = monthIndex(startMonthOf(s));
    const last = monthIndex(s.endMonth);
    for (let mi = first; mi <= last; mi += s.everyMonths) {
      const y = Math.floor(mi / 12);
      const m = (mi % 12) + 1;
      if (y !== year) continue;
      for (const t of s.timings) {
        const day = t === "start" ? 1 : t === "mid" ? 15 : lastDayOfMonth(y, m);
        out.push(toIso({ year: y, month: m, day }));
      }
    }
  } else {
    const [sy, sm] = startMonthOf(s).split("-").map(Number);
    const sd = 1;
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

/**
 * 定期が、スプレッドシートに行を入れている日付（停止済みなら停止した日まで）。
 * 同じ内容・勘定科目の定期を見分けるために、行を探すときはこの日付の行だけを対象にする。
 */
export function itemDates(item: { schedule: Schedule; year?: number; stoppedAt?: string }): string[] {
  const year = item.year ?? Number(startMonthOf(item.schedule).slice(0, 4));
  const all = occurrences(item.schedule, year);
  const stopped = item.stoppedAt;
  return stopped ? all.filter((d) => d <= stopped) : all;
}

/** 行の日付が、その定期の日付に入っているものだけにする */
export function rowsOfItem<T extends { date: string }>(rows: T[], item: { schedule: Schedule; year?: number; stoppedAt?: string }): T[] {
  const dates = new Set(itemDates(item));
  return rows.filter((r) => dates.has(r.date));
}

/**
 * 同じスプレッドシートで、種類・内容・勘定科目が同じで、入れる日付も重なる定期（他の定期と見分けがつかなくなる）。
 * 時期が違って日付が重ならなければ、同じ内容・科目でも両立できる。
 */
export function findOverlap(
  items: RecurringItem[],
  cand: { kind: RecurringKind; content: string; accountTitle: string; spreadsheetId: string; dates: string[] },
  excludeId?: string,
): RecurringItem | null {
  const mine = new Set(cand.dates);
  for (const it of items) {
    if (it.id === excludeId || it.spreadsheetId !== cand.spreadsheetId) continue;
    if (it.kind !== cand.kind || it.content !== cand.content || it.accountTitle !== cand.accountTitle) continue;
    if (itemDates(it).some((d) => mine.has(d))) return it;
  }
  return null;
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
