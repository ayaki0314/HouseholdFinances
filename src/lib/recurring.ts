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
      /** 曜日（0=日〜6=土）。複数選べる（小さい順）。古いデータは weekday（1 つ）で保存されている */
      weekdays: number[];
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

/** 日付 YYYY-MM-DD の曜日（0=日〜6=土） */
export const weekdayOfDate = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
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
    if (!Number.isInteger(everyWeeks) || everyWeeks < 1 || everyWeeks > 4) throw new Error("何週間毎かは 1〜4 で選んでください");
    // 古い形（weekday 1 つ）も読める
    const given: unknown[] = Array.isArray(b.weekdays) ? b.weekdays : b.weekday !== undefined && b.weekday !== null ? [b.weekday] : [];
    const nums = given.map(Number);
    if (nums.some((w) => !Number.isInteger(w) || w < 0 || w > 6)) throw new Error("曜日を選んでください");
    const weekdays = [...new Set(nums)].sort((a, c) => a - c);
    if (!weekdays.length) throw new Error("曜日を選んでください");
    return { type: "weekly", everyWeeks, weekdays, startMonth, endMonth };
  }
  throw new Error("定期の種類（月毎・週毎）を選んでください");
}

function monthIndex(ym: string) {
  return Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
}

/** 保存済みの古い形（startDate）も含めて、開始の月を取り出す */
export function startMonthOf(s: Schedule): string {
  const legacy = (s as unknown as { startDate?: string }).startDate;
  return s.startMonth ?? legacy?.slice(0, 7) ?? s.endMonth;
}

/** 週毎の曜日（保存済みの古い形 weekday も読む） */
export function weekdaysOf(s: Extract<Schedule, { type: "weekly" }>): number[] {
  const legacy = (s as unknown as { weekday?: number }).weekday;
  return Array.isArray(s.weekdays) && s.weekdays.length ? s.weekdays : typeof legacy === "number" ? [legacy] : [];
}

/** 予定の日付を、指定した年の範囲で全部出す（古い順） */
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
    const start = Date.UTC(sy, sm - 1, 1);
    const startWd = new Date(start).getUTCDay();
    const [ey, em] = s.endMonth.split("-").map(Number);
    const endIso = toIso({ year: ey, month: em, day: lastDayOfMonth(ey, em) });
    // 曜日ごとに、開始の月の最初のその曜日から、○週間毎
    for (const wd of weekdaysOf(s)) {
      let t = start + ((wd - startWd + 7) % 7) * 86400000;
      for (let i = 0; i < 2000; i++, t += s.everyWeeks * 7 * 86400000) {
        const d = new Date(t);
        const iso = toIso({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
        if (iso > endIso || iso > yearEnd) break;
        if (iso >= yearStart) out.push(iso);
      }
    }
  }
  return out.sort();
}

type SlotOwner = Pick<RecurringItem, "schedule" | "year" | "stoppedAt">;

/**
 * 定期の「枠」の日付：時期から計算した、行を入れる日付の全部（停止していても同じ）。
 * 登録した最初に、この日付ぶんの行がスプレッドシートに入る。
 */
export function slotDates(item: SlotOwner): string[] {
  const year = item.year ?? Number(startMonthOf(item.schedule).slice(0, 4));
  return occurrences(item.schedule, year);
}

/** 今、スプレッドシートに行が入っているはずの日付（停止していれば、停止した日より前の分だけ） */
export function rowDates(item: SlotOwner): string[] {
  const stopped = item.stoppedAt;
  return stopped ? slotDates(item).filter((d) => d < stopped) : slotDates(item);
}

/**
 * 個別に削除した枠か：枠の日付なのに行が無く、停止で消えた分（停止した日以降）でもないもの。
 * 収支入力で個別に削除した行とみなし、定期一覧の編集で金額を入れても、行を入れ直さない。
 */
export function isDeletedSlot(item: SlotOwner, date: string, hasRow: boolean): boolean {
  if (hasRow || !slotDates(item).includes(date)) return false;
  return !(item.stoppedAt && date >= item.stoppedAt);
}

/**
 * 週毎の定期の編集：曜日の金額欄に出す金額。その曜日の行でいちばん多い金額（同数なら日付の早い方）。行が無ければ空欄。
 * 金額 0 の枠（空欄）は数えない。
 */
export function commonAmount(values: string[]): string {
  const filled = values.filter((v) => v !== "" && v !== "0");
  const count = new Map<string, number>();
  for (const v of filled) count.set(v, (count.get(v) ?? 0) + 1);
  let best = "";
  let max = 0;
  for (const v of filled) {
    const n = count.get(v)!;
    if (n > max) {
      best = v;
      max = n;
    }
  }
  return best;
}

/** 週毎の定期の編集：曜日の金額を変えたとき、その行を書き換えるか。いちばん多い金額のままの行と金額 0 の枠だけ書き換え、ほかと違う金額の行（個別に変えた行）は残す */
export function followsCommonAmount(current: string, common: string): boolean {
  return current === "" || current === "0" || current === common;
}

/**
 * 定期の行を、スプレッドシートの行に結び付ける。
 * 同じ内容・勘定科目の定期は、同じ日付の行が複数並ぶことがある（重複しても枠は取る仕様）。
 * その日付で行を持つ定期を登録順（no）に並べ、target が n 番目なら、その日付の n 番目の行（上から順）を target の行とする。
 * refs は、種類・内容・勘定科目が合う行（日付つき）。
 */
export function assignSlotRows<T extends { date: string; month: number; row: number }>(
  items: RecurringItem[],
  target: RecurringItem,
  refs: T[],
): Map<string, T> {
  const same = items
    .filter(
      (i) =>
        i.kind === target.kind &&
        i.content === target.content &&
        i.accountTitle === target.accountTitle &&
        i.spreadsheetId === target.spreadsheetId,
    )
    .sort((a, b) => a.no - b.no);
  const out = new Map<string, T>();
  for (const date of slotDates(target)) {
    const holders = same.filter((i) => rowDates(i).includes(date));
    const rank = holders.findIndex((i) => i.id === target.id);
    if (rank < 0) continue; // この日付には、target の行が無いはず（停止で消えた分）
    const rows = refs.filter((r) => r.date === date).sort((a, b) => a.month - b.month || a.row - b.row);
    if (rows[rank]) out.set(date, rows[rank]);
  }
  return out;
}

/**
 * スプレッドシートの行が、登録中の定期で作られた行なら、その種類（収入か支出）を返す。
 * 定期の列（収入（定期）・支出（定期））にだけ金額がある行か、金額 0 の枠の行で、種類・内容・勘定科目が登録中の定期と同じもの。
 * 行と定期の結び付けは定期一覧と同じ（種類・内容・勘定科目）。金額はどこにも保存しない。
 */
export function registeredKindOfRow(
  items: Pick<RecurringItem, "kind" | "content" | "accountTitle" | "spreadsheetId">[],
  r: { incomeTemp: string; incomeFixed: string; expense: string; expenseFixed: string; content: string; accountTitle: string },
  spreadsheetId: string,
): RecurringKind | null {
  const zero = (v: string) => !v || v === "0";
  let kinds: RecurringKind[] = [];
  if (zero(r.incomeTemp) && zero(r.expense)) {
    if (!zero(r.expenseFixed) && zero(r.incomeFixed)) kinds = ["expense"];
    else if (!zero(r.incomeFixed) && zero(r.expenseFixed)) kinds = ["income"];
    else if (zero(r.incomeFixed) && zero(r.expenseFixed)) kinds = ["expense", "income"];
  }
  for (const k of kinds) {
    const hit = items.some(
      (i) => i.kind === k && i.content === r.content && i.accountTitle === r.accountTitle && (!i.spreadsheetId || i.spreadsheetId === spreadsheetId),
    );
    if (hit) return k;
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
  return `${s.everyWeeks}週間毎 ${weekdaysOf(s).map((w) => WEEKDAYS[w]).join("・")}曜日（${until}）`;
}
