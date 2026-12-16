import "server-only";
import { addDaysIso, fromIso, lastDayOfMonth, todayIso } from "../date";
import { scheduleLabel, type RecurringItem } from "../recurring";
import { env } from "./env";
import { push } from "./line";
import { getUser, listAllActiveRecurring } from "./store";

/**
 * 定期通知。Cloud Scheduler（タイムゾーン Asia/Tokyo）から呼ぶ。
 *   weekly         （廃止。残っていても何もしません）
 *   month-end      毎日 15:00   月末の前日だけ、定期の収入・支出の内容（金額なし）を送る
 *   recurring-end  （廃止。残っていても何もしない）
 *   login-reminder （廃止。残っていても何もしない）
 * 共有待ちの通知は、共有した時点で、共有された側が LINE 連携済みのときだけ 1 回送る（/api/share）。
 * LINE 連携していない人には、プッシュ通知は送らない。
 */
export type CronJob = "recurring-end" | "weekly" | "month-end" | "login-reminder";

export async function runCron(job: CronJob, now = new Date()) {
  switch (job) {
    case "recurring-end":
      return { sent: 0, skipped: "廃止されました（month-end に統合）" };
    case "weekly":
      return { sent: 0, skipped: "廃止されました（支出の金額は Firestore に保存しないため、週間通知は送れません）" };
    case "month-end":
      return monthEndEve(now);
    case "login-reminder":
      return { sent: 0, skipped: "廃止されました（共有待ちは共有した時点で 1 回だけ LINE で知らせます）" };
  }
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
  let finished = 0;
  for (const [email, items] of byEmail) {
    const live = items.filter((r) => r.schedule.endMonth >= thisMonth).sort((a, b) => a.no - b.no);
    if (!live.length) continue;
    const user = await getUser(email);
    if (user?.lineUserId) {
      const lines = live.map((r) => {
        const ending = r.schedule.endMonth === thisMonth ? "【今月で終了】" : "";
        return `・${r.content}（${r.kind === "income" ? "収入" : `支出・${r.accountTitle}`}） ${scheduleLabel(r.schedule)}${ending}`;
      });
      await push(
        user.lineUserId,
        `明日は月末です。設定している定期の収入・支出です（金額は保存していません）。\n\n${lines.join("\n")}\n\n変更や削除は、アプリにログインして定期一覧から行えます。\n${env.appUrl}`,
      );
      sent++;
    }
    finished += live.filter((r) => r.schedule.endMonth === thisMonth).length;
  }
  // 終了の月を過ぎた定期は、通知の対象から外れるだけで、一覧には残る（削除は定期一覧から）
  return { sent, finished };
}
