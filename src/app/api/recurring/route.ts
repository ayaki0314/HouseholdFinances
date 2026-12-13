import type { NextRequest } from "next/server";
import { requireGoogle } from "@/lib/server/google";
import { BadRequest, handle, json } from "@/lib/server/http";
import { deleteRecurring, listRecurring } from "@/lib/server/store";

/** 登録中の定期（内容と時期だけ。金額は保存していない） */
export async function GET() {
  return handle(async () => {
    const { session } = await requireGoogle();
    return json({ items: await listRecurring(session.email) });
  });
}

/** 定期を削除する（Firestore から消す。スプレッドシートに入れた行はそのまま残る） */
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    const { session } = await requireGoogle();
    const id = String((await req.json()).id ?? "");
    if (!id) throw new BadRequest("id を指定してください");
    await deleteRecurring(session.email, id);
    return json({ ok: true });
  });
}
