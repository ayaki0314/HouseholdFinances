import { describe, expect, it } from "vitest";
import { occurrences, parseSchedule, scheduleLabel } from "../src/lib/recurring";

describe("定期の日付", () => {
  it("2ヶ月毎・月中と月末なら 1/15, 1/31, 3/15, 3/31 …", () => {
    const s = parseSchedule({ type: "monthly", everyMonths: 2, timings: ["end", "mid"], startDate: "2026-01-01", endMonth: "2026-04" });
    expect(occurrences(s, 2026)).toEqual(["2026-01-15", "2026-01-31", "2026-03-15", "2026-03-31"]);
  });

  it("開始日より前の日付は入れない", () => {
    const s = parseSchedule({ type: "monthly", everyMonths: 1, timings: ["start", "mid", "end"], startDate: "2026-02-10", endMonth: "2026-02" });
    expect(occurrences(s, 2026)).toEqual(["2026-02-15", "2026-02-28"]);
  });

  it("3週間毎・月曜は終了の月まで", () => {
    const s = parseSchedule({ type: "weekly", everyWeeks: 3, weekday: 1, startDate: "2026-01-01", endMonth: "2026-02" });
    // 2026-01-05 が最初の月曜
    expect(occurrences(s, 2026)).toEqual(["2026-01-05", "2026-01-26", "2026-02-16"]);
  });

  it("指定した年の分だけ出す", () => {
    const s = parseSchedule({ type: "monthly", everyMonths: 1, timings: ["end"], startDate: "2026-11-01", endMonth: "2027-02" });
    expect(occurrences(s, 2026)).toEqual(["2026-11-30", "2026-12-31"]);
    expect(occurrences(s, 2027)).toEqual(["2027-01-31", "2027-02-28"]);
  });

  it("範囲外の指定や終了の月なしはエラー", () => {
    const base = { type: "monthly", timings: ["end"], startDate: "2026-01-01", endMonth: "2026-12" };
    expect(() => parseSchedule({ ...base, everyMonths: 37 })).toThrow();
    expect(() => parseSchedule({ ...base, everyMonths: 0 })).toThrow();
    expect(() => parseSchedule({ ...base, everyMonths: 1, timings: [] })).toThrow();
    expect(() => parseSchedule({ ...base, everyMonths: 1, endMonth: "" })).toThrow();
    expect(() => parseSchedule({ type: "weekly", everyWeeks: 5, weekday: 1, startDate: "2026-01-01", endMonth: "2026-02" })).toThrow();
    expect(() => parseSchedule({ type: "weekly", everyWeeks: 1, weekday: 1, startDate: "2026-03-01", endMonth: "2026-02" })).toThrow();
  });

  it("説明文に金額は出ない", () => {
    const s = parseSchedule({ type: "weekly", everyWeeks: 2, weekday: 5, startDate: "2026-01-01", endMonth: "2026-06" });
    expect(scheduleLabel(s)).toBe("2週間毎 金曜日（2026年6月まで）");
  });
});
