import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { google } from "googleapis";
import { env } from "@/lib/server/env";
import { oauthClient } from "@/lib/server/google";
import { saveSession } from "@/lib/server/session";
import { upsertUser } from "@/lib/server/store";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const store = await cookies();
  const expected = store.get("hf_oauth_state")?.value;
  store.delete("hf_oauth_state");
  if (!code || !state || state !== expected) {
    return NextResponse.redirect(`${env.appUrl}/?error=login`);
  }
  const client = oauthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);
  const me = await google.oauth2({ version: "v2", auth: client }).userinfo.get();
  const email = me.data.email!;
  await saveSession({
    email: email.toLowerCase(),
    name: me.data.name || email.split("@")[0],
    picture: me.data.picture ?? undefined,
    accessToken: tokens.access_token!,
    refreshToken: tokens.refresh_token ?? undefined,
    expiresAt: tokens.expiry_date ?? Date.now() + 3600_000,
    createdAt: Date.now(),
  });
  await upsertUser(email, { name: me.data.name ?? undefined });
  return NextResponse.redirect(`${env.appUrl}/`);
}
