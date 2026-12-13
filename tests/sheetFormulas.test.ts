import { describe, expect, it } from "vitest";
import {
  TOTAL_VERSION,
  expenseTitleList,
  outputAppendWrites,
  outputFormulaRows,
  parseTotal,
  totalAppendWrites,
  totalFormulaRows,
} from "../src/lib/sheetFormulas";

const titles = ["食費", "家賃", "交通費"];

describe("output / total の関数（SUM と SUMIF だけ）", () => {
  it("複雑な関数を使わず、input は 2 行目から参照する", () => {
    const text = JSON.stringify([outputFormulaRows(3, titles), totalFormulaRows(titles)]);
    for (const f of ["UNIQUE", "FILTER", "SORT", "QUERY", "ARRAYFORMULA", "IFERROR"]) expect(text).not.toContain(f);
    expect(text).toContain("'3月_input'!C2:C");
    expect(text).toContain("'3月_input'!$F$2:$F");
    expect(text).not.toMatch(/_input'!\$?[A-H]\$?3[^0-9]/);
  });

  it("支出の科目は 13 行目から並び、12 行目が一覧にない科目、収入は 2 行を固定", () => {
    const rows = outputFormulaRows(1, titles);
    expect(rows[11][5]).toBe("（一覧にない科目）");
    expect(rows[11][6]).toBe("=B9-SUM(G13:G300)");
    expect(rows[12][5]).toBe("食費");
    expect(rows[12][6]).toBe("=SUMIF('1月_input'!$F$2:$F,F13,'1月_input'!$D$2:$D)+SUMIF('1月_input'!$F$2:$F,F13,'1月_input'!$E$2:$E)");
    expect(rows[14][5]).toBe("交通費");
    expect([rows[12][1], rows[13][1]]).toEqual(["収入", "定期収入"]);
    expect(rows[11][2]).toBe("=B5-SUM(C13:C14)");
  });

  it("科目が 0 件でも、収入の行は作る", () => {
    const rows = outputFormulaRows(1, []);
    expect([rows[12][1], rows[13][1]]).toEqual(["収入", "定期収入"]);
  });

  it("total は各月の output のセルを直接参照する", () => {
    const rows = totalFormulaRows(titles);
    expect(rows[3][1]).toBe("='1月_output'!B3");
    expect(rows[14][6]).toBe("='12月_output'!B9");
    expect(rows[15][0]).toBe("年計");
    expect(rows[0][7]).toBe(TOTAL_VERSION);
    expect(rows[9][8]).toBe("='1月_output'!F12");
    expect(rows[9][9]).toBe("='1月_output'!G12");
    expect(rows[10][8]).toBe("='1月_output'!F13");
    expect(rows[12][20]).toBe("='12月_output'!G15");
  });

  it("科目が増えたとき、output と total の下に足す位置が合っている", () => {
    const o = outputAppendWrites(["保険"], 3);
    expect(o).toHaveLength(12);
    expect(o[0].range).toBe("'1月_output'!F16");
    expect(o[0].values[0][1]).toContain("F16");
    const t = totalAppendWrites(["保険"], 3);
    expect(t[0].range).toBe("'total'!I14");
    expect(t[0].values[0][0]).toBe("='1月_output'!F16");
  });

  it("支出の科目の一覧は、収入用の科目と重複を除く", () => {
    expect(expenseTitleList(["食費", "収入", "定期収入", "家賃"], ["食費", "ジム代"])).toEqual(["食費", "家賃", "ジム代"]);
  });
});

describe("total の読み取り", () => {
  const build = (monthly: number[], inc: Record<number, Record<string, number>> = {}, exp: Record<number, Record<string, number>> = {}, expTitles = ["食費"]) => {
    const g: unknown[][] = Array.from({ length: 20 }, () => []);
    g[0][7] = TOTAL_VERSION;
    for (let m = 1; m <= 12; m++) {
      monthly.forEach((v, i) => (g[2 + m][1 + i] = v));
    }
    ["（一覧にない科目）", "収入", "定期収入"].forEach((t, i) => (g[3 + i][8] = t));
    ["（一覧にない科目）", ...expTitles].forEach((t, i) => (g[9 + i][8] = t));
    for (const [m, o] of Object.entries(inc)) Object.entries(o).forEach(([t, v]) => (g[3 + ["（一覧にない科目）", "収入", "定期収入"].indexOf(t)][8 + Number(m)] = v));
    for (const [m, o] of Object.entries(exp)) Object.entries(o).forEach(([t, v]) => (g[9 + ["（一覧にない科目）", ...expTitles].indexOf(t)][8 + Number(m)] = v));
    return g;
  };

  it("月別の合計と、勘定科目別（0 は除く）と、output にある支出の科目を読む", () => {
    const r = parseTotal(build([0, 1000, 1000, 98000, 2400, 100400], { 1: { 収入: 1000 } }, { 1: { 食費: 2400, "（一覧にない科目）": 98000 } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.summaries[0]).toMatchObject({ month: 1, incomeTotal: 1000, expenseTotal: 100400, incomeByTitle: { 収入: 1000 }, expenseByTitle: { 食費: 2400, "（一覧にない科目）": 98000 } });
    expect(r.summaries[11].expenseByTitle).toEqual({});
    expect(r.expenseTitles).toEqual(["食費"]);
  });

  it("目印が違えば作り直し（stale）、合計が数値でなければ原因の月を示す（broken）", () => {
    expect(parseTotal([[]])).toMatchObject({ ok: false, reason: "stale" });
    const g = build([0, 0, 0, 0, 0, 0]);
    g[4][2] = "#REF!";
    const r = parseTotal(g);
    expect(r).toMatchObject({ ok: false, reason: "broken" });
    if (!r.ok) expect(r.detail).toContain("2月");
  });
});
