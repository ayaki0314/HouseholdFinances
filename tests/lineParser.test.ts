import { describe, expect, it } from "vitest";
import { parseLineText, splitFields } from "../src/lib/lineParser";
import { normalizeAmount, amountValue } from "../src/lib/amount";

const titles = new Set(["食費", "趣味費", "交通費", "家賃"]);
const opts = { isValidTitle: (t: string) => titles.has(t), now: new Date("2026-03-05T03:00:00Z") };

describe("parseLineText", () => {
  it("仕様の例をそのまま変換できる", () => {
    const text = [
      "2026",
      "1/1",
      "ご飯、食費、1000",
      "セブン、食費、1000",
      "うち、タバコ、趣味費、640",
      "田町駅と渋谷駅、交通費、209×2",
      "1月売上、臨時収入、1000",
      "割り勘、食費、-500",
    ].join("\n");
    const { entries, errors } = parseLineText(text, opts);
    expect(errors).toEqual([]);
    const rows = entries.map((e) => [e.incomeTemp, e.incomeFixed, e.expense, e.expenseFixed, e.accountTitle, e.content]);
    expect(rows).toEqual([
      ["0", "0", "1000", "0", "食費", "ご飯"],
      ["0", "0", "=1000-640", "0", "食費", "セブン"],
      ["0", "0", "640", "0", "趣味費", "タバコ"],
      ["0", "0", "=209*2", "0", "交通費", "田町駅と渋谷駅"],
      ["1000", "0", "0", "0", "収入", "1月売上"],
      ["0", "0", "-500", "0", "食費", "割り勘"],
    ]);
    expect(entries.every((e) => e.date === "2026-01-01")).toBe(true);
  });

  it("年と日付を省略すると今日（日本時間）になる", () => {
    const { entries } = parseLineText("ご飯、食費、1,000円", opts);
    expect(entries[0].date).toBe("2026-03-05");
    expect(entries[0].expense).toBe("1000");
  });

  it("登録されていない勘定科目はエラーにする", () => {
    const { entries, errors } = parseLineText("ジム、健康費、5000", opts);
    expect(entries).toEqual([]);
    expect(errors[0].reason).toContain("健康費");
  });
});

describe("amount", () => {
  it("正規化と計算", () => {
    expect(normalizeAmount("1,000")).toBe("1000");
    expect(normalizeAmount("¥１０００")).toBe("1000");
    expect(normalizeAmount("209x2")).toBe("=209*2");
    expect(normalizeAmount("abc")).toBeNull();
    expect(amountValue("=1000-640")).toBe(360);
    expect(amountValue("")).toBe(0);
  });
  it("桁区切りのカンマでは区切らない", () => {
    expect(splitFields("家賃,家賃,定期,100,000")).toEqual(["家賃", "家賃", "定期", "100,000"]);
  });
});

describe("一括入力・LINE の定期", () => {
  const text = [
    "2026",
    "1/1",
    "定期支出、12月、家賃、家賃、100,000",
    "定期収入、2026-12、給与、250000",
    "売上、臨時収入、1000",
    "支出、ご飯、食費、800",
    "ご飯、食費、500",
    "定期支出、6月、通信費、家賃、9800、月初・月中",
  ].join("\n");

  it("定期支出・定期収入・臨時収入・（支出）を読み取る", () => {
    const { entries, recurrings, errors } = parseLineText(text, opts);
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.content, e.accountTitle, e.incomeTemp, e.expense])).toEqual([
      ["売上", "収入", "1000", "0"],
      ["ご飯", "食費", "0", "800"],
      ["ご飯", "食費", "0", "500"],
    ]);
    expect(recurrings.map((r) => [r.kind, r.content, r.accountTitle, r.amount])).toEqual([
      ["expense", "家賃", "家賃", "100000"],
      ["income", "給与", "定期収入", "250000"],
      ["expense", "通信費", "家賃", "9800"],
    ]);
  });

  it("定期は、直前の日付の月から終了月まで、毎月・月末（時期は末尾で指定）", () => {
    const { recurrings } = parseLineText(text, opts);
    expect(recurrings[0].schedule).toEqual({ type: "monthly", everyMonths: 1, timings: ["end"], startMonth: "2026-01", endMonth: "2026-12" });
    expect(recurrings[2].schedule).toMatchObject({ startMonth: "2026-01", endMonth: "2026-06" });
    expect(recurrings[2].schedule).toMatchObject({ timings: ["start", "mid"] });
  });

  it("終了月が開始の月より前・読めない行はエラー", () => {
    const r = parseLineText("3/1\n定期支出、2月、家賃、家賃、100000\n定期収入、あした、給与、250000", opts);
    expect(r.recurrings).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });

  it("定期の行で項目が足りないときは、普通の支出にせずエラー", () => {
    const r = parseLineText("3/1\n定期支出、5月、水道光熱費、3000\n定期支出、水道光熱費、3000", opts);
    expect(r.entries).toEqual([]);
    expect(r.recurrings).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });

  it("勘定科目が無い・時期が読めない行はエラー", () => {
    const r = parseLineText("定期支出、12月、ジム、健康費、5000\n定期支出、12月、家賃、家賃、100000、毎週", opts);
    expect(r.recurrings).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });
});
