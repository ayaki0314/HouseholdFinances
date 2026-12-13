"use client";
import { WEEKDAYS, occurrences, parseSchedule, type Schedule, type Timing } from "@/lib/recurring";
import { DateInput, Seg } from "./formParts";

export interface ScheduleForm {
  cycle: "monthly" | "weekly";
  everyMonths: number;
  timings: Timing[];
  everyWeeks: number;
  weekday: number;
  startDate: string;
  endMonth: string;
}

const TIMINGS: [Timing, string][] = [
  ["start", "月初（1日）"],
  ["mid", "月中（15日）"],
  ["end", "月末"],
];

export const defaultScheduleForm = (startDate: string, year: number): ScheduleForm => ({
  cycle: "monthly",
  everyMonths: 1,
  timings: ["end"],
  everyWeeks: 1,
  weekday: 1,
  startDate,
  endMonth: `${year}-12`,
});

export function toSchedule(f: ScheduleForm) {
  return f.cycle === "monthly"
    ? { type: "monthly", everyMonths: f.everyMonths, timings: f.timings, startDate: f.startDate, endMonth: f.endMonth }
    : { type: "weekly", everyWeeks: f.everyWeeks, weekday: f.weekday, startDate: f.startDate, endMonth: f.endMonth };
}

export function fromSchedule(s: Schedule): ScheduleForm {
  return s.type === "monthly"
    ? { cycle: "monthly", everyMonths: s.everyMonths, timings: s.timings, everyWeeks: 1, weekday: 1, startDate: s.startDate, endMonth: s.endMonth }
    : { cycle: "weekly", everyMonths: 1, timings: ["end"], everyWeeks: s.everyWeeks, weekday: s.weekday, startDate: s.startDate, endMonth: s.endMonth };
}

/** 入る日付の一覧（年の範囲）。入力が足りないときは null */
export function previewDates(f: ScheduleForm, year: number): string[] | null {
  try {
    return occurrences(parseSchedule(toSchedule(f)), year);
  } catch {
    return null;
  }
}

export function previewText(dates: string[] | null, year: number) {
  if (!dates) return "時期を入れると、入る日付が表示されます。";
  if (!dates.length) return `${year}年の中に入る日付がありません。開始日・終了の月を確認してください。`;
  const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
  const head = dates.slice(0, 4).map(md).join("、");
  return `${dates.length}件が入ります：${head}${dates.length > 4 ? ` … ${md(dates[dates.length - 1])}` : ""}`;
}

/** 定期の時期の入力欄（月毎か週毎か、いつ入れるか、開始日、終了の月） */
export function ScheduleFields({ value, onChange, year }: { value: ScheduleForm; onChange: (v: ScheduleForm) => void; year: number }) {
  const set = <K extends keyof ScheduleForm>(k: K, v: ScheduleForm[K]) => onChange({ ...value, [k]: v });
  const toggle = (t: Timing) => set("timings", value.timings.includes(t) ? value.timings.filter((x) => x !== t) : [...value.timings, t]);
  return (
    <div className="space-y-3">
      <Seg value={value.cycle} onChange={(v) => set("cycle", v)} options={[["monthly", "月毎"], ["weekly", "週毎"]]} />
      {value.cycle === "monthly" ? (
        <>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">何ヶ月毎か（1〜36）</span>
            <select className="input" value={value.everyMonths} onChange={(e) => set("everyMonths", Number(e.target.value))}>
              {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? "毎月" : `${n}ヶ月毎`}
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend className="mb-1 text-xs font-semibold text-muted">いつ入れるか（複数選べます）</legend>
            <div className="flex flex-wrap gap-3">
              {TIMINGS.map(([t, label]) => (
                <label key={t} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={value.timings.includes(t)} onChange={() => toggle(t)} />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">何週間毎か（1〜4）</span>
            <select className="input" value={value.everyWeeks} onChange={(e) => set("everyWeeks", Number(e.target.value))}>
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n}週間毎
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">曜日</span>
            <select className="input" value={value.weekday} onChange={(e) => set("weekday", Number(e.target.value))}>
              {WEEKDAYS.map((w, i) => (
                <option key={w} value={i}>
                  {w}曜日
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <DateInput label="開始日（この日以降に入ります）" value={value.startDate} onChange={(v) => set("startDate", v)} year={year} />
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">終了の月（必須）</span>
          <input className="input" type="month" required value={value.endMonth} min={value.startDate.slice(0, 7)} onChange={(e) => set("endMonth", e.target.value)} />
        </label>
      </div>
    </div>
  );
}
