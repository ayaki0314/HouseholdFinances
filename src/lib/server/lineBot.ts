import "server-only";
import { amountValue } from "../amount";
import { scheduleLabel } from "../recurring";
import { looksLikeEntryText, parseLineText, type ParsedEntry } from "../lineParser";
import { env } from "./env";
import { ENTRY_HOWTO, recurringListText, reply, yen } from "./line";
import {
  addPendingEntries,
  addPendingRecurring,
  findUserByLineId,
  getAccountTitles,
  linkLineByCode,
  listRecurring,
  titleSet,
} from "./store";

const SAVED_NOTE = "※ 次にアプリへログインしたときにスプレッドシートへ反映されます。";

/** LINE のテキストメッセージ 1 件を処理して返信する（返信は無料枠の通数にカウントされない） */
export async function handleLineText(lineUserId: string, text: string, replyToken: string) {
  const t = text.normalize("NFKC").trim();

  // 「連携 123456」「連携123456」「123456」のどれでも受け付ける（6 桁だけ送る人が多いため）
  const link = /^(?:連携[\s:：、,]*)?(\d{6})$/.exec(t);
  if (link) {
    const user = await linkLineByCode(link[1], lineUserId);
    await reply(
      replyToken,
      user
        ? `連携しました（${user.email}）。\n\n${ENTRY_HOWTO}`
        : "連携コードが正しくないか、期限切れです。アプリの「LINE連携」から新しいコードを発行してください。",
    );
    return;
  }

  const user = await findUserByLineId(lineUserId);
  if (!user) {
    await reply(
      replyToken,
      `まだアプリと連携されていません。\nアプリの画面下「LINE連携」→「連携コードを発行」で出る6桁の数字を、このトークにそのまま送ってください（例：連携 123456）。コードは10分で切れます。\n${env.appUrl}`,
    );
    return;
  }

  if (/^(ヘルプ|help|使い方)$/i.test(t)) {
    await reply(replyToken, ENTRY_HOWTO);
    return;
  }
  if (/^勘定科目$/.test(t)) {
    const titles = await getAccountTitles(user.email);
    await reply(replyToken, `使える勘定科目：\n${[...titleSet(titles)].join("、")}`);
    return;
  }
  if (/^定期(一覧)?$/.test(t)) {
    const list = await listRecurring(user.email, false);
    await reply(
      replyToken,
      list.length ? `定期の一覧（金額は保存していません）\n${recurringListText(list)}\n\n変更はアプリにログインして行えます。\n${env.appUrl}` : "定期の登録はありません。",
    );
    return;
  }

  if (looksLikeEntryText(t)) {
    const titles = titleSet(await getAccountTitles(user.email));
    const { entries, recurrings, errors } = parseLineText(t, { isValidTitle: (x) => titles.has(x) });
    if (entries.length) await addPendingEntries(user.email, entries);
    if (recurrings.length) await addPendingRecurring(user.email, recurrings);
    const lines: string[] = [];
    const count = entries.length + recurrings.length;
    if (count) {
      lines.push(`${count}件を受け付けました。`);
      for (const e of entries) lines.push(`${e.date.slice(5).replace("-", "/")} ${e.content}（${e.accountTitle}） ${entryLabel(e)}`);
      for (const r of recurrings) {
        lines.push(`定期${r.kind === "income" ? "収入" : "支出"} ${r.content} ${yen(amountValue(r.amount))}（${scheduleLabel(r.schedule)}）`);
      }
      lines.push("", SAVED_NOTE);
    }
    if (errors.length) {
      lines.push("", "登録できなかった行：");
      for (const er of errors) lines.push(`・${er.line} → ${er.reason}`);
      lines.push("", "勘定科目の一覧は「勘定科目」と送ると確認できます。");
    }
    await reply(replyToken, lines.join("\n").trim());
    return;
  }

  await reply(replyToken, `読み取れませんでした。\n\n${ENTRY_HOWTO}`);
}

function entryLabel(e: ParsedEntry) {
  if (e.incomeTemp !== "0") return `臨時収入 ${yen(amountValue(e.incomeTemp))}`;
  return yen(amountValue(e.expense));
}
