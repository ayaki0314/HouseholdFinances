import "server-only";
import { addDaysIso, fromIso, lastDayOfMonth, todayIso } from "../date";
import { scheduleLabel, type RecurringItem } from "../recurring";
import { env } from "./env";
import { push, yen } from "./line";
import {
  deactivateRecurring,
  getUser,
  ledgerBetween,
  listAllActiveRecurring,
  listLineUsers,
  listPendingEntries,
} from "./store";

/**
 * 定期通知。Cloud Scheduler（タイムゾーン Asia/Tokyo）から呼ぶ。
 *   weekly         毎週月曜 9:00 先週（月〜日）の支出を勘定科目毎に合計
 *   month-end      毎日 15:00   月末の前日だけ、定期の収入・支出の内容（金額なし）を送る
 *   recurring-end  （廃止。残っていても何もしない）
 *   login-reminder 毎日 12:00   共有待ち・未反映の LINE 入力がある人にログインを促す
 * プッシュ通知は無料枠（月 200 通）を使うので、1 人につき 1 回 1 通にまとめている。
 */
export type CronJob = "recurring-end" | "weekly" | "month-end" | "login-reminder";

export async function runCron(job: CronJob, now = new Date()) {
  switch (job) {
    case "recurring-end":
      return { sent: 0, skipped: "廃止されました（month-end に統合）" };
    case "weekly":
      return weekly(now);
    case "month-end":
      return monthEndEve(now);
    case "login-reminder":
      return loginReminder();
  }
}

async function weekly(now: Date) {
  const to = addDaysIso(todayIso(now), -1);
  const from = addDaysIso(to, -6);
  let sent = 0;
  for (const user of await listLineUsers()) {
    const rows = await ledgerBetween(user, from, to);
    const byTitle = new Map<string, number>();
    for (const r of rows) byTitle.set(r.accountTitle, (byTitle.get(r.accountTitle) ?? 0) + r.expense);
    const total = [...byTitle.values()].reduce((a, b) => a + b, 0);
    const lines = [...byTitle.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `・${k}：${yen(v)}`);
    await push(
      user.lineUserId!,
      [
        `先週（${from.slice(5).replace("-", "/")}〜${to.slice(5).replace("-", "/")}）の支出`,
        "",
        ...(lines.length ? lines : ["支出の記録はありません"]),
        "",
        `合計：${yen(total)}`,
      ].join("\n"),
    );
    sent++;
  }
  return { sent };
}

/**
 * 月末の前日 15:00 に、定期の内容（金額なし）を LINE で知らせる。
 * 終了の月が今月の定期は「今月で終了」と添えて、送ったあとに無効にする（以後の通知対象から外す）。
 */
async function monthEndEve(now: Date) {
  const tomorrow = addDaysIso(todayIso(now), 1);
  const t = fromIso(tomorrow);
  if (t.day !== lastDayOfMonth(t.year, t.month)) return { sent: 0, skipped: "月末の前日ではありません" };
  const thisMonth = todayIso(now).slice(0, 7);

  const all = await listAllActiveRecurring();
  const byEmail = new Map<string, RecurringItem[]>();
  for (const r of all) byEmail.set(r.email, [...(byEmail.get(r.email) ?? []), r]);

  let sent = 0;
  const expired: string[] = [];
  for (const [email, items] of byEmail) {
    const live = items.filter((r) => r.schedule.endMonth >= thisMonth).sort((a, b) => a.no - b.no);
    items.filter((r) => r.schedule.endMonth < thisMonth).forEach((r) => expired.push(r.id));
    if (!live.length) continue;
    const user = await getUser(email);
    if (user?.lineUserId) {
      const lines = live.map((r) => {
        const ending = r.schedule.endMonth === thisMonth ? "【今月で終了】" : "";
        return `・${r.content}（${r.kind === "income" ? "収入" : `支出・${r.accountTitle}`}） ${scheduleLabel(r.schedule)}${ending}`;
      });
      await push(
        user.lineUserId,
        `明日は月末です。設定している定期の収入・支出です（金額は保存していません）。\n\n${lines.join("\n")}\n\n変更や削除は、アプリにログインして収支入力から行えます。\n${env.appUrl}`,
      );
      sent++;
    }
    live.filter((r) => r.schedule.endMonth === thisMonth).forEach((r) => expired.push(r.id));
  }
  await deactivateRecurring(expired);
  return { sent, finished: expired.length };
}

async function loginReminder() {
  let sent = 0;
  for (const user of await listLineUsers()) {
    const pending = user.sharePending ? 0 : (await listPendingEntries(user.email)).length;
    if (!user.sharePending && !pending) continue;
    const reason = user.sharePending
      ? "共有されたスプレッドシートがあります。"
      : `LINEで受け付けた${pending}件がまだスプレッドシートに反映されていません。`;
    await push(user.lineUserId!, `${reason}\nアプリにログインして確認してください。\n${env.appUrl}`);
    sent++;
  }
  return { sent };
}
