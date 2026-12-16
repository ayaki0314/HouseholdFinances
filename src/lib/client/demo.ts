import { summarizeMonth, summarizeYear } from "../summary";
import type { EntryWithValues } from "../types";
import type { HomeState, Me, YearData } from "./types";

/**
 * デモ表示用のダミーデータ（NEXT_PUBLIC_DEMO=1 のときだけ使われる）。
 * Google・Firebase・LINE につながずに画面のデザインを確認できる。
 */
const YEAR = 2026;
const FILE = { id: "demo", name: `${YEAR}年家計簿_山田`, year: YEAR, modifiedTime: "2026-12-01T00:00:00Z", shared: false };

function row(no: number, day: number, month: number, title: string, content: string, k: Partial<Record<"it" | "if" | "e" | "ef", number>>): EntryWithValues {
  const v = { incomeTemp: k.it ?? 0, incomeFixed: k.if ?? 0, expense: k.e ?? 0, expenseFixed: k.ef ?? 0 };
  return {
    no,
    date: `${YEAR}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    accountTitle: title,
    content,
    incomeTemp: String(v.incomeTemp),
    incomeFixed: String(v.incomeFixed),
    expense: String(v.expense),
    expenseFixed: String(v.expenseFixed),
    values: v,
  };
}

function monthRows(m: number): EntryWithValues[] {
  const w = (m * 37) % 7;
  const list: [number, string, string, Partial<Record<"it" | "if" | "e" | "ef", number>>][] = [
    [1, "定期収入", "給与", { if: 280000 }],
    [1, "家賃", "家賃", { ef: 98000 }],
    [1, "通信費", "スマホ・光回線", { ef: 9800 }],
    [2, "食費", "ランチ", { e: 850 + w * 20 }],
    [3, "食費", "スーパー", { e: 3200 + w * 150 }],
    [4, "交通費", "田町駅と渋谷駅", { e: 418 }],
    [6, "趣味費", "映画", { e: 1900 }],
    [8, "食費", "コンビニ", { e: 540 + w * 30 }],
    [9, "日用品", "洗剤・ティッシュ", { e: 2480 }],
    [11, "交際費", "飲み会", { e: 4500 + w * 300 }],
    [13, "食費", "ランチ", { e: 980 }],
    [15, "水道光熱費", "電気代", { ef: 7200 + w * 120 }],
    [16, "食費", "スーパー", { e: 5100 + w * 90 }],
    [18, "衣服費", "シャツ", { e: m % 3 === 0 ? 6800 : 0 }],
    [20, "医療費", "歯医者", { e: m % 4 === 0 ? 3200 : 0 }],
    [22, "食費", "夕食", { e: 2400 }],
    [25, "収入", "副業", { it: m % 2 === 0 ? 30000 : 12000 }],
  ];
  return list
    .filter(([, , , k]) => Object.values(k).some((v) => v && v !== 0))
    .map(([d, t, c, k], i) => row(i + 1, d, m, t, c, k));
}

export function demoData(): YearData {
  const summaries = Array.from({ length: 12 }, (_, i) => summarizeMonth(i + 1, monthRows(i + 1)));
  return { id: FILE.id, name: FILE.name, year: YEAR, summaries, total: summarizeYear(summaries) };
}

export async function demoApi(path: string): Promise<unknown> {
  if (path === "/api/me") return { loggedIn: true, email: "demo@example.com", name: "山田", lineLinked: true } satisfies Me;
  if (path === "/api/home") {
    const files = [
      FILE,
      { ...FILE, id: "demo-2025", name: "2025年家計簿_山田", year: 2025 },
      { ...FILE, id: "demo-shared", name: "2026年家計簿_山田家(共有)", shared: true },
    ];
    return { files, selected: FILE, importedShares: [], appliedLineEntries: 2 } satisfies HomeState;
  }
  if (path.startsWith("/api/sheets/")) {
    const m = Number(new URL(path, "http://demo").searchParams.get("month"));
    return m >= 1 && m <= 12 ? { rows: monthRows(m) } : demoData();
  }
  if (path.startsWith("/api/recurring?id=")) {
    const slots = Array.from({ length: 12 }, (_, i) => ({ date: `${YEAR}-${String(i + 1).padStart(2, "0")}-28`, amount: i % 2 ? "100000" : "=90000+10000", hasRow: true }));
    return { slots };
  }
  if (path.startsWith("/api/recurring")) {
    const schedule = { type: "monthly", everyMonths: 1, timings: ["end"], startMonth: `${YEAR}-01`, endMonth: `${YEAR}-12` } as const;
    return {
      items: [
        { id: "r1", email: "demo@example.com", no: 1, kind: "expense", content: "家賃", accountTitle: "家賃", schedule, active: true, spreadsheetId: "demo", year: YEAR },
        { id: "r2", email: "demo@example.com", no: 2, kind: "income", content: "給与", accountTitle: "定期収入", schedule: { ...schedule, timings: ["start"] }, active: true, spreadsheetId: "demo", year: YEAR },
      ],
    };
  }
  if (path.startsWith("/api/account-titles")) {
    const common = ["食費", "日用品", "交通費", "家賃", "水道光熱費", "通信費", "趣味費", "交際費", "医療費", "衣服費", "収入", "定期収入"];
    const user = [{ id: "u1", name: "ジム代" }];
    const sheet = ["ジム代"];
    return { common, user, sheet, choices: [...common, ...sheet] };
  }
  if (path.startsWith("/api/share")) {
    return {
      isOwner: true,
      owner: { email: "demo@example.com", name: "山田" },
      shares: [{ id: "p1", email: "partner@example.com", name: "パートナー", role: "writer" }],
    };
  }
  return { ok: true };
}
