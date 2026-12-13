import { describe, expect, it } from "vitest";
import { TOTAL_VERSION, outputFormulaRows, parseTotal, totalFormulaRows } from "../src/lib/sheetFormulas";

describe("output / total の関数", () => {
  it("input は 2 行目（ヘッダーの次）から参照し、3 行目からにはなっていない", () => {
    const text = JSON.stringify(outputFormulaRows(3));
    expect(text).toContain("'3月_input'!C2:C");
    expect(text).toContain("'3月_input'!F2:F");
    expect(text).not.toMatch(/_input'![A-H]3/);
  });

  it("total は 12 か月ぶんの output を参照し、1〜12 月の行と年計がある", () => {
    const rows = totalFormulaRows();
    expect(rows[3][1]).toBe("='1月_output'!B3");
    expect(rows[14][6]).toBe("='12月_output'!B9");
    expect(rows[15][0]).toBe("年計");
    expect(rows[0][7]).toBe(TOTAL_VERSION);
    expect(rows[3][8]).toContain("'12月_output'!B12:B300");
  });
});

describe("total の読み取り", () => {
  const grid = (months: (number | string)[][], inc: unknown[][], exp: unknown[][]) => {
    const g: unknown[][] = [[], [], []];
    g[0] = ["", "", "", "", "", "", "", TOTAL_VERSION];
    months.forEach((m, i) => (g[3 + i] = [`${i + 1}月`, ...m]));
    inc.forEach((r, i) => {
      g[3 + i] = g[3 + i] ?? [];
      r.forEach((v, c) => (g[3 + i][8 + c] = v));
    });
    exp.forEach((r, i) => {
      g[3 + i] = g[3 + i] ?? [];
      r.forEach((v, c) => (g[3 + i][12 + c] = v));
    });
    return g;
  };
  const zero = [0, 0, 0, 0, 0, 0];

  it("月別の合計と、勘定科目別を読む", () => {
    const months = Array.from({ length: 12 }, () => zero);
    months[0] = [0, 1000, 1000, 98000, 2400, 100400];
    const r = parseTotal(grid(months, [[1, "収入", 1000]], [[1, "家賃", 98000], [1, "食費", 2400]]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.summaries[0]).toMatchObject({ month: 1, incomeTotal: 1000, expenseTotal: 100400, expenseByTitle: { 家賃: 98000, 食費: 2400 } });
    expect(r.summaries[11].expenseTotal).toBe(0);
  });

  it("目印が無ければ作り直し（stale）、合計があるのに科目別が空なら原因を示す（broken）", () => {
    expect(parseTotal([[]])).toMatchObject({ ok: false, reason: "stale" });
    const months = Array.from({ length: 12 }, () => zero);
    months[1] = [0, 0, 0, 0, 500, 500];
    const r = parseTotal(grid(months, [], []));
    expect(r).toMatchObject({ ok: false, reason: "broken" });
    if (!r.ok) expect(r.detail).toContain("2月");
  });
});
