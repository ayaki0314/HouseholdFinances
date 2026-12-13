import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "./env";

/**
 * ログイン中だけ Google のトークンを持つためのセッション。
 * トークンはサーバーに保存せず、AES-256-GCM で暗号化した httpOnly Cookie にだけ置く。
 * ログアウトボタンを押すまではセッションを残す（期限で自動的に消さない）。
 * ログアウト時は Google 側でトークンを失効（revoke）させたうえで Cookie を消すので、
 * ログアウト後はアプリから Google ドライブに一切アクセスできない。
 */

export const SESSION_COOKIE = "hf_session";
/** ブラウザを閉じても残るよう、Cookie の期限はブラウザが許す最長（約 400 日）にする */
const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;

export interface Session {
  email: string;
  name: string;
  picture?: string;
  accessToken: string;
  refreshToken?: string;
  /** アクセストークンの有効期限（ms） */
  expiresAt: number;
  createdAt: number;
}

function key() {
  return createHash("sha256").update(env.sessionSecret).digest();
}

export function seal(data: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url");
}

export function unseal<T>(value: string): T | null {
  try {
    const buf = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", key(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    const dec = Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
    return JSON.parse(dec.toString("utf8")) as T;
  } catch {
    return null;
  }
}

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

export async function getSession(): Promise<Session | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE)?.value;
  if (!raw) return null;
  const s = unseal<Session>(raw);
  if (!s) return null;
  return s;
}

export async function saveSession(s: Session) {
  const store = await cookies();
  store.set(SESSION_COOKIE, seal(s), { ...cookieOptions, maxAge: COOKIE_MAX_AGE_S });
}

export async function clearSession() {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export { cookieOptions };
