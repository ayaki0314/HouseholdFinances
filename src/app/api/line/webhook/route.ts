import { validateSignature, type webhook } from "@line/bot-sdk";
import type { NextRequest } from "next/server";
import { env } from "@/lib/server/env";
import { json } from "@/lib/server/http";
import { handleLineText } from "@/lib/server/lineBot";
import { reply } from "@/lib/server/line";

export async function POST(req: NextRequest) {
  const body = await req.text();
  const signature = req.headers.get("x-line-signature") ?? "";
  if (!validateSignature(body, env.lineChannelSecret, signature)) {
    return json({ error: "invalid signature" }, 401);
  }
  const { events } = JSON.parse(body) as webhook.CallbackRequest;
  for (const event of events) {
    try {
      if (event.type === "message" && event.message.type === "text" && event.source?.type === "user" && event.source.userId) {
        await handleLineText(event.source.userId, event.message.text, event.replyToken!);
      } else if (event.type === "follow" && event.replyToken) {
        await reply(
          event.replyToken,
          `友だち追加ありがとうございます。HouseholdFinances です。\nアプリにログインして「LINE連携」のコードを「連携 123456」の形で送ると使えるようになります。\n${env.appUrl}`,
        );
      }
    } catch (e) {
      console.error("LINE イベントの処理に失敗", e);
    }
  }
  return json({ ok: true });
}
