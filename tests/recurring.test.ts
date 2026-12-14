import { describe, expect, it } from "vitest";
import { findOverlap, itemDates, occurrences, parseSchedule, rowsOfItem, scheduleLabel, type RecurringItem } from "../src/lib/recurring";

describe("定期の日付", () => {
  it("2ヶ月毎・月中と月末なら 1/15, 1/31, 3/15, 3/31 …", () => {
    const s = parseSchedule({ type: "monthly", everyMonths: 2, timings: ["end", "mid"], startMonth: "2026-01", endMonth: "2026-04" });
    expect(occurrences(s, 2026)).toEqual(["2026-01-15", "2026-01-31", "2026-03-15", "2026-03-31"]);
  });

  it("開始の月の月初から入る（開始日は持たない）", () => {
    const s = parseSchedule({ type: "monthly", everyMonths: 1, timings: ["start", "mid", "end"], startMonth: "2026-02", endMonth: "2026-02" });
    expect(occurrences(s, 2026)).toEqual(["2026-02-01", "2026-02-15", "2026-02-28"]);
  });

  it("3週間毎・月曜は終了の月まで", () => {
    const s = parseSchedule({ type: "weekly", everyWeeks: 3, weekday: 1, startMonth: "2026-01", endMonth: "2026-02" });
    // 2026-01-05 が最初の月曜
    expect(occurrences(s, 2026)).toEqual(["2026-01-05", "2026-01-26", "2026-02-16"]);
  });

  it("指定した年の分だけ出す", () => {
    const s = parseSchedule({ type: "monthly", everyMonths: 1, timings: ["end"], startMonth: "2026-11", endMonth: "2027-02" });
    expect(occurrences(s, 2026)).toEqual(["2026-11-30", "2026-12-31"]);
    expect(occurrences(s, 2027)).toEqual(["2027-01-31", "2027-02-28"]);
  });

  it("範囲外の指定や終了の月なしはエラー", () => {
    const base = { type: "monthly", timings: ["end"], startMonth: "2026-01", endMonth: "2026-12" };
    expect(() => parseSchedule({ ...base, everyMonths: 37 })).toThrow();
    expect(() => parseSchedule({ ...base, everyMonths: 0 })).toThrow();
    expect(() => parseSchedule({ ...base, everyMonths: 1, timings: [] })).toThrow();
    expect(() => parseSchedule({ ...base, everyMonths: 1, endMonth: "" })).toThrow();
    expect(() => parseSchedule({ type: "weekly", everyWeeks: 5, weekday: 1, startMonth: "2026-01", endMonth: "2026-02" })).toThrow();
    expect(() => parseSchedule({ type: "weekly", everyWeeks: 1, weekday: 1, startMonth: "2026-03", endMonth: "2026-02" })).toThrow();
  });

  it("説明文に金額は出ない", () => {
    const s = parseSchedule({ type: "weekly", everyWeeks: 2, weekday: 5, startMonth: "2026-01", endMonth: "2026-06" });
    expect(scheduleLabel(s)).toBe("2週間毎 金曜日（2026年6月まで）");
  });
});

describe("定期の仕様変更", () => {
  it("古い形（startDate）も読める", () => {
    const s = parseSchedule({ type: "monthly", everyMonths: 1, timings: ["end"], startDate: "2026-03-10", endMonth: "2026-04" });
    expect(s).toMatchObject({ startMonth: "2026-03" });
  });
  it("何ヶ月毎かは 1〜12", () => {
    const base = { type: "monthly", timings: ["end"], startMonth: "2026-01", endMonth: "2026-12" };
    expect(() => parseSchedule({ ...base, everyMonths: 13 })).toThrow();
    expect(() => parseSchedule({ ...base, everyMonths: 12 })).not.toThrow();
  });
});

describe("同じ内容・科目の定期の見分け", () => {
  const mk = (id: string, timings: ("start" | "mid" | "end")[], extra: Partial<RecurringItem> = {}): RecurringItem => ({
    id,
    email: "a@example.com",
    no: 1,
    kind: "expense",
    content: "家賃",
    accountTitle: "家賃",
    schedule: parseSchedule({ type: "monthly", everyMonths: 1, timings, startMonth: "2026-01", endMonth: "2026-03" }),
    active: true,
    spreadsheetId: "s1",
    year: 2026,
    ...extra,
  });

  it("行は、その定期の日付のものだけに絞る", () => {
    const start = mk("a", ["start"]);
    const rows = [{ date: "2026-01-01" }, { date: "2026-01-31" }, { date: "2026-02-01" }];
    expect(rowsOfItem(rows, start)).toEqual([{ date: "2026-01-01" }, { date: "2026-02-01" }]);
  });

  it("時期が違えば同じ内容・科目でも両立できる", () => {
    const end = mk("b", ["end"]);
    expect(findOverlap([end], { kind: "expense", content: "家賃", accountTitle: "家賃", spreadsheetId: "s1", dates: itemDates(mk("a", ["start"])) })).toBeNull();
  });

  it("日付が重なるときは見つかる。自分自身は除ける", () => {
    const start = mk("a", ["start"]);
    const cand = { kind: "expense" as const, content: "家賃", accountTitle: "家賃", spreadsheetId: "s1", dates: itemDates(start) };
    expect(findOverlap([start], cand)?.id).toBe("a");
    expect(findOverlap([start], cand, "a")).toBeNull();
  });

  it("内容・科目・種類・シートが違えば重ならない", () => {
    const start = mk("a", ["start"]);
    const dates = itemDates(start);
    expect(findOverlap([start], { kind: "expense", content: "光熱費", accountTitle: "家賃", spreadsheetId: "s1", dates })).toBeNull();
    expect(findOverlap([start], { kind: "income", content: "家賃", accountTitle: "家賃", spreadsheetId: "s1", dates })).toBeNull();
    expect(findOverlap([start], { kind: "expense", content: "家賃", accountTitle: "家賃", spreadsheetId: "s2", dates })).toBeNull();
  });

  it("停止済みの定期は、停止した日までの日付だけを持つ", () => {
    const stopped = mk("a", ["end"], { active: false, stoppedAt: "2026-02-10" });
    expect(itemDates(stopped)).toEqual(["2026-01-31"]);
  });
});
