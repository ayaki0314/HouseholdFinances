import { revokeTokens } from "@/lib/server/google";
import { json } from "@/lib/server/http";
import { clearSession, getSession } from "@/lib/server/session";

/** ログアウト：Google 側でトークンを失効させ、セッション Cookie を消す */
export async function POST() {
  const session = await getSession();
  if (session) await revokeTokens(session);
  await clearSession();
  return json({ ok: true });
}
