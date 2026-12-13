import "server-only";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { UnauthorizedError } from "./google";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

/** API 共通のエラー処理。Google 側でトークンが無効なら 401 にしてログインし直してもらう */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    // Next.js 内部の制御用エラー（プリレンダリング中の中断など）はそのまま投げ直す
    unstable_rethrow(e);
    if (e instanceof UnauthorizedError) return json({ error: "ログインが必要です" }, 401);
    const code = (e as { code?: number; status?: number }).code ?? (e as { status?: number }).status;
    if (code === 401) return json({ error: "ログインの有効期限が切れました" }, 401);
    if (code === 403 || code === 404) return json({ error: "スプレッドシートにアクセスできません" }, code);
    console.error(e);
    return json({ error: e instanceof Error ? e.message : "エラーが発生しました" }, 500);
  }
}

export class BadRequest extends Error {}

export async function handleWithValidation(fn: () => Promise<Response>) {
  return handle(async () => {
    try {
      return await fn();
    } catch (e) {
      unstable_rethrow(e);
      if (e instanceof BadRequest) return json({ error: e.message }, 400);
      throw e;
    }
  });
}
