import "server-only";
import { messagingApi } from "@line/bot-sdk";
import { env } from "./env";
import { scheduleLabel, type RecurringItem } from "../recurring";

let client: messagingApi.MessagingApiClient | null = null;
export function lineClient() {
  client ??= new messagingApi.MessagingApiClient({ channelAccessToken: env.lineChannelAccessToken });
  return client;
}

/** LINE のテキストは 5000 文字まで */
const clip = (t: string) => (t.length > 4900 ? t.slice(0, 4900) + "\n…" : t);

export async function reply(replyToken: string, text: string) {
  await lineClient().replyMessage({ replyToken, messages: [{ type: "text", text: clip(text) }] });
}

/** プッシュ通知（無料枠の通数にカウントされるので 1 回 1 通にまとめる） */
export async function push(lineUserId: string, text: string) {
  await lineClient().pushMessage({ to: lineUserId, messages: [{ type: "text", text: clip(text) }] });
}

export const yen = (n: number) => `${Math.round(n).toLocaleString("ja-JP")}円`;

/** 定期の一覧（内容と時期だけ。金額は保存していないので出さない） */
export function recurringListText(list: RecurringItem[]) {
  return list
    .map((r) => `・${r.content}（${r.kind === "income" ? "収入" : `支出・${r.accountTitle}`}） ${scheduleLabel(r.schedule)}`)
    .join("\n");
}

export const ENTRY_HOWTO = [
  "収支の送り方（1行に1件）：",
  "2026        ← 年（省略可）",
  "1/1         ← 日付（省略時は今日）",
  "ご飯、食費、1000",
  "うち、タバコ、趣味費、640",
  "田町駅と渋谷駅、交通費、209×2",
  "1月売上、臨時収入、1000",
  "",
  "定期の収入・支出は、アプリの収支入力で登録します。",
  "その他のコマンド：「定期一覧」「勘定科目」「ヘルプ」",
].join("\n");
