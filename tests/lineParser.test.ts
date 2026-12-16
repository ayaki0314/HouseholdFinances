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
      "収入、1月売上、1000",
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

  it("新しい書き方の例をそのまま読める（「,」の桁区切りも可）", () => {
    const text = [
      "1/1",
      "ドラッグストア、日用品費、1,000",
      "うち、飲み物、食費、500",
      "1/17",
      "収入、1月副業、30000",
      "定期支出、1月、6月、1か月、月末、定期家賃、家賃、50,000",
      "定期収入、1月、6月、1か月、月末、1月売上、200000",
    ].join("\n");
    const { entries, recurrings, errors } = parseLineText(text, { ...opts, isValidTitle: (t) => ["日用品費", "食費", "家賃"].includes(t) });
    expect(errors).toEqual([]);
    expect(entries.map((e) => [e.date, e.content, e.accountTitle, e.incomeTemp, e.expense])).toEqual([
      ["2026-01-01", "ドラッグストア", "日用品費", "0", "=1000-500"],
      ["2026-01-01", "飲み物", "食費", "0", "500"],
      ["2026-01-17", "1月副業", "収入", "30000", "0"],
    ]);
    expect(recurrings.map((r) => [r.kind, r.content, r.accountTitle, r.amount])).toEqual([
      ["expense", "定期家賃", "家賃", "50000"],
      ["income", "1月売上", "定期収入", "200000"],
    ]);
    expect(recurrings[0].schedule).toEqual({ type: "monthly", everyMonths: 1, timings: ["end"], startMonth: "2026-01", endMonth: "2026-06" });
  });

  it("「収入」は省略できない（省略すると勘定科目として読まれ、エラーになる）", () => {
    const { entries, errors } = parseLineText("1月副業、臨時収入、30000", opts);
    expect(entries).toEqual([]);
    expect(errors[0].reason).toContain("臨時収入");
  });

  it("区切りが半角の「,」だけの行は、全角の「、」を案内する", () => {
    const { errors } = parseLineText("ご飯,食費,1000", opts);
    expect(errors[0].reason).toContain("全角");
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
    expect(splitFields("家賃、家賃、100,000")).toEqual(["家賃", "家賃", "100,000"]);
  });
});

describe("テキスト入力・LINE の定期", () => {
  const text = [
    "2026",
    "1/1",
    "定期支出、1月、12月、1か月、月末、家賃、家賃、100,000",
    "定期収入、2026-01、2026-12、1か月、月初、給与、250000",
    "収入、売上、1000",
    "支出、ご飯、食費、800",
    "ご飯、食費、500",
    "定期支出、1月、6月、2か月、月初・月中、通信費、家賃、9800",
    "定期支出、2月、4月、2週間、月曜日、ジム、食費、3000",
    "定期収入、2月、4月、1週間、金、手伝い、5000",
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
      ["expense", "ジム", "食費", "3000"],
      ["income", "手伝い", "定期収入", "5000"],
    ]);
  });

  it("開始月・終了月・頻度・定期（月初など／曜日）を読む", () => {
    const { recurrings } = parseLineText(text, opts);
    expect(recurrings[0].schedule).toEqual({ type: "monthly", everyMonths: 1, timings: ["end"], startMonth: "2026-01", endMonth: "2026-12" });
    expect(recurrings[1].schedule).toMatchObject({ timings: ["start"], startMonth: "2026-01" });
    expect(recurrings[2].schedule).toMatchObject({ everyMonths: 2, timings: ["start", "mid"], endMonth: "2026-06" });
    expect(recurrings[3].schedule).toEqual({ type: "weekly", everyWeeks: 2, weekdays: [1], startMonth: "2026-02", endMonth: "2026-04" });
    expect(recurrings[4].schedule).toMatchObject({ type: "weekly", everyWeeks: 1, weekdays: [5] });
  });

  it("終了月が開始月より前・読めない行はエラー", () => {
    const r = parseLineText("定期支出、3月、2月、1か月、月末、家賃、家賃、100000\n定期収入、1月、あした、1か月、月末、給与、250000", opts);
    expect(r.recurrings).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });

  it("定期の行で項目が足りないときは、普通の支出にせずエラー", () => {
    const r = parseLineText("定期支出、5月、水道光熱費、3000\n定期支出、水道光熱費、3000", opts);
    expect(r.entries).toEqual([]);
    expect(r.recurrings).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });

  it("勘定科目が無い・頻度や定期が読めない行はエラー", () => {
    const r = parseLineText(
      [
        "定期支出、1月、12月、1か月、月末、ジム、健康費、5000",
        "定期支出、1月、12月、毎月、月末、家賃、家賃、100000",
        "定期支出、1月、12月、1か月、毎週、家賃、家賃、100000",
        "定期支出、1月、12月、2週間、月末、家賃、家賃、100000",
      ].join("\n"),
      opts,
    );
    expect(r.recurrings).toEqual([]);
    expect(r.errors).toHaveLength(4);
  });

  it("頻度の範囲外（13か月・5週間）はエラー", () => {
    const r = parseLineText("定期収入、1月、12月、13か月、月末、給与、1\n定期収入、1月、12月、5週間、月、給与、1", opts);
    expect(r.recurrings).toEqual([]);
    expect(r.errors).toHaveLength(2);
  });
});
