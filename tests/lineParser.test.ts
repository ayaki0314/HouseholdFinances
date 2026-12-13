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
