import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { GOOGLE_SCOPES, oauthClient } from "@/lib/server/google";
import { cookieOptions } from "@/lib/server/session";

export async function GET() {
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("hf_oauth_state", state, { ...cookieOptions, maxAge: 600 });
  const url = oauthClient().generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GOOGLE_SCOPES,
    state,
    include_granted_scopes: false,
  });
  return NextResponse.redirect(url);
}
