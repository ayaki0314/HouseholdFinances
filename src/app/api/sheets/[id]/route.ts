import type { NextRequest } from "next/server";
import { fileName, getSharing, removeFromMyFolder, removePermission, trashFile } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { handle, json } from "@/lib/server/http";
import { readMonth, readYearSummaries } from "@/lib/server/sheets";
import { expenseTitleList } from "@/lib/sheetFormulas";
import { deleteSheetData, getAccountTitles, getSheetTitles, getUser, listRecurring, removePendingShare, removeSheetFromUser } from "@/lib/server/store";
import { registeredKindOfRow } from "@/lib/recurring";
import { yearOfName } from "@/lib/summary";

/**
 * 通常は 1 年分の月別集計だけを返す（output シートを 1 回読むだけ）。
 * ?month=3 のときだけ、その月の input の行を返す（収支入力の月詳細用）。
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/sheets/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { session, auth } = await requireGoogle();
    const month = Number(req.nextUrl.searchParams.get("month"));
    if (month >= 1 && month <= 12) {
      // 登録中の定期で作られた行には印を付ける（収支入力の編集で、金額だけ変えられるようにする）
      const [rows, items] = await Promise.all([readMonth(auth, id, month), listRecurring(session.email, false)]);
      return json({ rows: rows.map((r) => ({ ...r, recurringKind: registeredKindOfRow(items, r, id) ?? undefined })) });
    }
    // output に並べる支出の勘定科目：共通＋このスプレッドシート別
    const [mine, sheetTitles] = await Promise.all([getAccountTitles(session.email), getSheetTitles(id)]);
    const expected = expenseTitleList(mine.common, sheetTitles);
    const [name, { summaries, total }] = await Promise.all([fileName(auth, id), readYearSummaries(auth, id, expected)]);
    return json({ id, name, year: yearOfName(name), summaries, total });
  });
}

/**
 * スプレッドシートの削除。
 * - 持ち主：共有を解除してから、ドライブのゴミ箱に入れる。定期、シート別の勘定科目、共有待ちも Firestore から削除する。
 *   ゴミ箱から同じフォルダに復元すれば、新しいスプレッドシートとして読み込まれる（定期などは戻らない）。
 * - 共有された側：自分のフォルダから外すだけ（持ち主のファイルは消えない）。自分の定期だけ削除する。
 */
export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/sheets/[id]">) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { session, auth } = await requireGoogle();
    const sharing = await getSharing(auth, id);
    if (sharing.isOwner) {
      for (const s of sharing.shares) {
        await removePermission(auth, id, s.id);
        await removePendingShare(s.email, id);
        await removeSheetFromUser(s.email, id);
      }
      await trashFile(auth, id);
      await deleteSheetData(id, { ownerDeleting: true });
      return json({ ok: true, trashed: true });
    }
    const user = await getUser(session.email);
    if (user?.folderId) await removeFromMyFolder(auth, user.folderId, id);
    await deleteSheetData(id, { onlyEmail: session.email, ownerDeleting: false });
    return json({ ok: true, trashed: false });
  });
}
