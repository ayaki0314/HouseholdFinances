import { describe, expect, it } from "vitest";
import { assignSlotRows, commonAmount, followsCommonAmount, isDeletedSlot, occurrences, parseSchedule, registeredKindOfRow, rowDates, scheduleLabel, slotDates, type RecurringItem } from "../src/lib/recurring";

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

  it("週毎は曜日を複数選べる（曜日ごとに○週間毎、日付は古い順）", () => {
    const s = parseSchedule({ type: "weekly", everyWeeks: 2, weekdays: [4, 1], startMonth: "2026-01", endMonth: "2026-01" });
    expect(s).toMatchObject({ weekdays: [1, 4] });
    // 最初の月曜 1/5・木曜 1/1 から 2週間毎
    expect(occurrences(s, 2026)).toEqual(["2026-01-01", "2026-01-05", "2026-01-15", "2026-01-19", "2026-01-29"]);
    expect(scheduleLabel(s)).toBe("2週間毎 月・木曜日（2026年1月まで）");
  });

  it("週毎の曜日が無いとエラー。古い形（weekday 1 つ）も読める", () => {
    expect(() => parseSchedule({ type: "weekly", everyWeeks: 1, weekdays: [], startMonth: "2026-01", endMonth: "2026-02" })).toThrow();
    expect(() => parseSchedule({ type: "weekly", everyWeeks: 1, weekdays: [7], startMonth: "2026-01", endMonth: "2026-02" })).toThrow();
    const legacy = { type: "weekly", everyWeeks: 1, weekday: 3, startMonth: "2026-01", endMonth: "2026-01" } as unknown as Parameters<typeof occurrences>[0];
    expect(occurrences(legacy, 2026)).toEqual(["2026-01-07", "2026-01-14", "2026-01-21", "2026-01-28"]);
    expect(scheduleLabel(legacy)).toBe("1週間毎 水曜日（2026年1月まで）");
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

describe("定期の枠と行の結び付け", () => {
  const mk = (id: string, no: number, timings: ("start" | "mid" | "end")[], extra: Partial<RecurringItem> = {}): RecurringItem => ({
    id,
    email: "a@example.com",
    no,
    kind: "expense",
    content: "家賃",
    accountTitle: "家賃",
    schedule: parseSchedule({ type: "monthly", everyMonths: 1, timings, startMonth: "2026-01", endMonth: "2026-03" }),
    active: true,
    spreadsheetId: "s1",
    year: 2026,
    ...extra,
  });
  const ref = (date: string, row: number) => ({ date, month: Number(date.slice(5, 7)), row });

  it("枠の日付は時期から計算する（停止していても全部）", () => {
    expect(slotDates(mk("a", 1, ["end"]))).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    expect(slotDates(mk("a", 1, ["end"], { active: false, stoppedAt: "2026-02-10" }))).toHaveLength(3);
  });

  it("行が入っている日付は、停止した日より前の分だけ", () => {
    expect(rowDates(mk("a", 1, ["end"], { active: false, stoppedAt: "2026-02-28" }))).toEqual(["2026-01-31"]);
  });

  it("時期が違う同じ内容・科目の定期は、日付で見分ける", () => {
    const start = mk("a", 1, ["start"]);
    const end = mk("b", 2, ["end"]);
    const refs = [ref("2026-01-01", 2), ref("2026-01-31", 3), ref("2026-02-01", 2)];
    expect([...assignSlotRows([start, end], start, refs).keys()]).toEqual(["2026-01-01", "2026-02-01"]);
    expect([...assignSlotRows([start, end], end, refs).keys()]).toEqual(["2026-01-31"]);
  });

  it("まったく同じ定期が2つあるときは、登録順に上の行から割り当てる", () => {
    const a = mk("a", 1, ["end"]);
    const b = mk("b", 2, ["end"]);
    const refs = [ref("2026-01-31", 2), ref("2026-01-31", 3)];
    expect(assignSlotRows([a, b], a, refs).get("2026-01-31")?.row).toBe(2);
    expect(assignSlotRows([a, b], b, refs).get("2026-01-31")?.row).toBe(3);
  });

  it("停止した定期の消えた分は、数に入れない", () => {
    const a = mk("a", 1, ["end"], { active: false, stoppedAt: "2026-02-01" });
    const b = mk("b", 2, ["end"]);
    const refs = [ref("2026-01-31", 2), ref("2026-01-31", 3), ref("2026-02-28", 4)];
    expect(assignSlotRows([a, b], b, refs).get("2026-02-28")?.row).toBe(4);
    expect(assignSlotRows([a, b], a, refs).has("2026-02-28")).toBe(false);
  });
});

describe("収支入力の編集：登録中の定期の行か", () => {
  const items = [
    { kind: "expense" as const, content: "家賃", accountTitle: "家賃", spreadsheetId: "s1" },
    { kind: "income" as const, content: "給与", accountTitle: "定期収入", spreadsheetId: "s1" },
  ];
  const row = (k: Partial<Record<"incomeTemp" | "incomeFixed" | "expense" | "expenseFixed", string>>, content: string, accountTitle: string) => ({
    incomeTemp: "0",
    incomeFixed: "0",
    expense: "0",
    expenseFixed: "0",
    ...k,
    content,
    accountTitle,
  });

  it("定期の列に金額がある行、金額 0 の枠の行は、定期の行", () => {
    expect(registeredKindOfRow(items, row({ expenseFixed: "98000" }, "家賃", "家賃"), "s1")).toBe("expense");
    expect(registeredKindOfRow(items, row({ incomeFixed: "=200000" }, "給与", "定期収入"), "s1")).toBe("income");
    expect(registeredKindOfRow(items, row({}, "家賃", "家賃"), "s1")).toBe("expense");
  });

  it("普通の支出の列に金額がある行・内容が違う行・別のスプレッドシートは、定期の行ではない", () => {
    expect(registeredKindOfRow(items, row({ expense: "98000" }, "家賃", "家賃"), "s1")).toBeNull();
    expect(registeredKindOfRow(items, row({ expenseFixed: "98000" }, "駐車場", "家賃"), "s1")).toBeNull();
    expect(registeredKindOfRow(items, row({ expenseFixed: "98000" }, "家賃", "家賃"), "s2")).toBeNull();
  });
});

describe("個別に削除した枠", () => {
  const schedule = parseSchedule({ type: "monthly", everyMonths: 1, timings: ["end"], startMonth: "2026-01", endMonth: "2026-04" });
  const base = { schedule, year: 2026 };

  it("停止していなければ、行が無い枠の日付は個別に削除した枠", () => {
    expect(isDeletedSlot(base, "2026-02-28", false)).toBe(true);
    expect(isDeletedSlot(base, "2026-02-28", true)).toBe(false);
  });

  it("停止した日以降の行が無い枠は、停止で消えた分（入れ直せる）。それより前は個別に削除した枠", () => {
    const stopped = { ...base, stoppedAt: "2026-03-10" };
    expect(isDeletedSlot(stopped, "2026-03-31", false)).toBe(false);
    expect(isDeletedSlot(stopped, "2026-02-28", false)).toBe(true);
  });

  it("枠に無い日付（終了月を後ろにして増えた日付など）は対象外", () => {
    expect(isDeletedSlot(base, "2026-05-31", false)).toBe(false);
  });
});

describe("週毎の定期の編集：個別に変えた金額を上書きしない", () => {
  it("曜日の金額欄には、いちばん多い金額を出す（金額 0 の枠は数えない）", () => {
    expect(commonAmount(["1000", "1500", "1000", "1000"])).toBe("1000");
    expect(commonAmount(["", "0", "800"])).toBe("800");
    expect(commonAmount([])).toBe("");
  });

  it("いちばん多い金額のままの行と枠だけ書き換え、違う金額の行は残す", () => {
    expect(followsCommonAmount("1000", "1000")).toBe(true);
    expect(followsCommonAmount("", "1000")).toBe(true);
    expect(followsCommonAmount("1500", "1000")).toBe(false);
  });
});
