import "server-only";
import { google } from "googleapis";
import { env } from "./env";
import { getSession, saveSession, type Session } from "./session";

/**
 * drive: 共有されたスプレッドシートを探して自分の HouseholdFinances フォルダに入れるため、
 *        drive.file ではなくドライブ全体の権限が必要。
 * spreadsheets: シートの読み書き。
 */
export const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/spreadsheets",
];

export function oauthClient() {
  return new google.auth.OAuth2(
    env.googleClientId,
    env.googleClientSecret,
    `${env.appUrl}/api/auth/callback`,
  );
}

export class UnauthorizedError extends Error {
  constructor() {
    super("ログインが必要です");
  }
}

/** ログイン中のユーザーの Google API クライアント。期限切れならリフレッシュする */
export async function requireGoogle(): Promise<{ session: Session; auth: InstanceType<typeof google.auth.OAuth2> }> {
  const session = await getSession();
  if (!session) throw new UnauthorizedError();
  const auth = oauthClient();
  auth.setCredentials({
    access_token: session.accessToken,
    refresh_token: session.refreshToken,
    expiry_date: session.expiresAt,
  });
  if (Date.now() > session.expiresAt - 60_000) {
    if (!session.refreshToken) throw new UnauthorizedError();
    const { credentials } = await auth.refreshAccessToken();
    session.accessToken = credentials.access_token!;
    session.expiresAt = credentials.expiry_date ?? Date.now() + 3600_000;
    await saveSession(session);
    auth.setCredentials(credentials);
  }
  return { session, auth };
}

/** Google 側でトークンを失効させる（ログアウト時） */
export async function revokeTokens(session: Session) {
  const tokens = [session.refreshToken, session.accessToken].filter(Boolean) as string[];
  await Promise.all(
    tokens.map((token) =>
      fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
      }).catch(() => undefined),
    ),
  );
}
