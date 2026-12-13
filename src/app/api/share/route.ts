import type { NextRequest } from "next/server";
import { env } from "@/lib/server/env";
import { fileName, getSharing, removePermission, renameFile, shareWithEditor } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { push } from "@/lib/server/line";
import { addPendingShare, emailKey, getUser, removePendingShare, removeSheetFromUser } from "@/lib/server/store";
import { isEmail } from "@/lib/server/validate";
import { sharedDisplayName, yearOfName } from "@/lib/summary";

/** 共有の状況：オーナーか、共有先の一覧 */
export async function GET(req: NextRequest) {
  return handleWithValidation(async () => {
    const { auth } = await requireGoogle();
    const spreadsheetId = req.nextUrl.searchParams.get("spreadsheetId") ?? "";
    if (!spreadsheetId) throw new BadRequest("スプレッドシートを指定してください");
    return json(await getSharing(auth, spreadsheetId));
  });
}

/**
 * 表示中の家計簿を、別の Google アカウントに編集権限で共有する。
 * - name（任意）：「2026年家計簿_◯◯(共有)」の形にスプレッドシートの名前を変えて共有する
 *   （ファイルは 1 つなので、持ち主側も同じ名前になる）。指定が無ければ、名前を変えずにそのまま共有する。
 * ① 相手がまだアプリを使っていない → 共有待ちに保存し、相手の共有待ちフラグを true
 * ② 相手が既にユーザー → LINE で知らせる（届かなくても、次のログインで取り込まれる）
 */
export async function POST(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth } = await requireGoogle();
    const body = await req.json();
    const email = emailKey(String(body.email ?? ""));
    const spreadsheetId = String(body.spreadsheetId ?? "");
    if (!isEmail(email)) throw new BadRequest("メールアドレスを正しく入れてください");
    if (email === session.email) throw new BadRequest("自分には共有できません");
    const sharing = await getSharing(auth, spreadsheetId);
    if (!sharing.isOwner) throw new BadRequest("共有できるのは、スプレッドシートの持ち主だけです");
    const originalName = await fileName(auth, spreadsheetId);
    const year = yearOfName(originalName);
    if (!year) throw new BadRequest("家計簿のスプレッドシートではありません");
    const displayName = sharedDisplayName(year, String(body.name ?? ""));

    await shareWithEditor(auth, spreadsheetId, email);
    if (displayName && displayName !== originalName) await renameFile(auth, spreadsheetId, displayName);
    const finalName = displayName ?? originalName;
    const partner = await getUser(email);
    // 相手のログイン時にフォルダへ取り込むため、どちらの場合も共有待ちに入れる
    await addPendingShare({ email, spreadsheetName: finalName, spreadsheetId, fromEmail: session.email });

    let lineNotified = false;
    if (partner?.registered && partner.lineUserId) {
      try {
        await push(partner.lineUserId, `スプレッドシートが共有されたので確認お願いします。\n「${finalName}」\n${env.appUrl}`);
        lineNotified = true;
      } catch (e) {
        console.error("LINE 通知に失敗", e);
      }
    }
    return json({ ok: true, name: finalName, partnerRegistered: Boolean(partner?.registered), lineNotified });
  });
}

/** 共有解除（持ち主だけ） */
export async function DELETE(req: NextRequest) {
  return handleWithValidation(async () => {
    const { auth } = await requireGoogle();
    const body = await req.json();
    const spreadsheetId = String(body.spreadsheetId ?? "");
    const permissionId = String(body.permissionId ?? "");
    const sharing = await getSharing(auth, spreadsheetId);
    if (!sharing.isOwner) throw new BadRequest("共有を解除できるのは、スプレッドシートの持ち主だけです");
    const target = sharing.shares.find((s) => s.id === permissionId);
    if (!target) throw new BadRequest("共有先が見つかりません");
    await removePermission(auth, spreadsheetId, permissionId);
    await removePendingShare(target.email, spreadsheetId);
    await removeSheetFromUser(target.email, spreadsheetId);
    return json({ ok: true });
  });
}
