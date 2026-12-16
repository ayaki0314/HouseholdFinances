import type { NextRequest } from "next/server";
import { backupName, downloadFileName } from "@/lib/backup";
import { SPREADSHEET_NAME_RE } from "@/lib/summary";
import { copyToSameFolder, ensureFolder, exportXlsx, fileName, XLSX_MIME } from "@/lib/server/drive";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { getUser, upsertUser } from "@/lib/server/store";

async function target(req: NextRequest, idFrom: "query" | "body") {
  const { session, auth } = await requireGoogle();
  const id = idFrom === "query" ? req.nextUrl.searchParams.get("id") : String(((await req.json().catch(() => ({}))) as { id?: unknown }).id ?? "");
  if (!id) throw new BadRequest("スプレッドシートを指定してください");
  const name = await fileName(auth, id);
  if (!SPREADSHEET_NAME_RE.test(name)) throw new BadRequest("家計簿のスプレッドシートではありません");
  return { session, auth, id, name, backup: backupName(name) };
}

/**
 * ①ファイルのダウンロード／②メールで送る：スプレッドシートを xlsx にして返す。
 * 名前は「元の名前_yyyy/mm/dd.hh:mm_buckup」（端末に保存するときの名前は X-File-Name、Drive の名前は X-Backup-Name）。
 * Drive にはファイルを作らない（内容は、複製と同じ）。
 */
export async function GET(req: NextRequest) {
  return handleWithValidation(async () => {
    const { auth, id, backup } = await target(req, "query");
    const body = await exportXlsx(auth, id);
    return new Response(new Uint8Array(body), {
      headers: {
        "Content-Type": XLSX_MIME,
        "Cache-Control": "no-store",
        "X-Backup-Name": encodeURIComponent(backup),
        "X-File-Name": encodeURIComponent(downloadFileName(backup)),
      },
    });
  });
}

/** ③Google ドライブに複製：「元の名前_yyyy/mm/dd.hh:mm_buckup」で、今のスプレッドシートと同じフォルダに置く */
export async function POST(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session, auth, id, backup } = await target(req, "body");
    const user = await getUser(session.email);
    const myFolderId = await ensureFolder(auth, user?.folderId);
    if (myFolderId !== user?.folderId) await upsertUser(session.email, { folderId: myFolderId });
    const copy = await copyToSameFolder(auth, id, backup, myFolderId);
    return json({ ok: true, name: copy.name, id: copy.id });
  });
}
