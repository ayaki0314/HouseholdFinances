"use client";

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  // デモ表示（NEXT_PUBLIC_DEMO=1）：サーバーにつながず、ダミーデータを返す
  if (process.env.NEXT_PUBLIC_DEMO === "1") {
    const { demoApi } = await import("./demo");
    return (await demoApi(path)) as T;
  }
  const res = await fetch(path, {
    method: init?.method ?? "GET",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? "エラーが発生しました", res.status);
  return data as T;
}

export const yen = (n: number) => `¥${Math.round(n).toLocaleString("ja-JP")}`;

/** カテゴリ色（固定順。8 件を超えたら「その他」にまとめる） */
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const OTHER = "#9ca3af";

export function topWithOther(byTitle: Record<string, number>, max = 7) {
  const sorted = Object.entries(byTitle)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, max).map(([name, value]) => ({ name, value }));
  const rest = sorted.slice(max).reduce((s, [, v]) => s + v, 0);
  if (rest > 0) top.push({ name: "その他", value: rest });
  return top;
}

/** 勘定科目ごとに色を固定する（年をまたいでも同じ科目は同じ色） */
export function colorFor(name: string, order: string[]) {
  if (name === "その他") return OTHER;
  const i = order.indexOf(name);
  return i >= 0 && i < SERIES.length ? SERIES[i] : OTHER;
}
