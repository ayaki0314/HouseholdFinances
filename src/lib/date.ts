/** 日本時間の日付ユーティリティ（サーバーは UTC で動く前提） */
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

export interface Ymd {
  year: number;
  month: number;
  day: number;
}

export function nowJst(now: Date = new Date()): Ymd & { hour: number; minute: number; weekday: number } {
  const d = new Date(now.getTime() + JST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

export function toIso({ year, month, day }: Ymd): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function fromIso(iso: string): Ymd {
  const [year, month, day] = iso.split("-").map(Number);
  return { year, month, day };
}

export function todayIso(now: Date = new Date()): string {
  return toIso(nowJst(now));
}

export function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function endOfMonthIso(year: number, month: number): string {
  return toIso({ year, month, day: lastDayOfMonth(year, month) });
}

export function addDaysIso(iso: string, days: number): string {
  const { year, month, day } = fromIso(iso);
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return toIso({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

/** 翌月の同じ日（存在しなければ月末）に移した日付 */
export function nextMonthSameDay(iso: string): string {
  const { year, month, day } = fromIso(iso);
  const ny = month === 12 ? year + 1 : year;
  const nm = month === 12 ? 1 : month + 1;
  return toIso({ year: ny, month: nm, day: Math.min(day, lastDayOfMonth(ny, nm)) });
}

export function isLastDayOfMonth(now: Date = new Date()): boolean {
  const t = nowJst(now);
  return t.day === lastDayOfMonth(t.year, t.month);
}
