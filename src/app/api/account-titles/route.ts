import type { NextRequest } from "next/server";
import { allowedTitles } from "@/lib/summary";
import { BadRequest, handleWithValidation, json } from "@/lib/server/http";
import { requireGoogle } from "@/lib/server/google";
import {
  addSheetTitles,
  addUserAccountTitle,
  deleteUserAccountTitle,
  getAccountTitles,
  getSheetTitles,
  renameUserAccountTitle,
  titleSet,
} from "@/lib/server/store";

function nameOf(body: Record<string, unknown>) {
  const name = String(body.name ?? "").trim();
  if (!name || name.length > 20 || /[、，,]/.test(name)) throw new BadRequest("勘定科目は20文字以内で、「、」や「,」を含めないでください");
  return name;
}

/** 共通／自分の／（spreadsheetId があれば）そのスプレッドシート別の勘定科目と、選択肢の一覧 */
export async function GET(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session } = await requireGoogle();
    const titles = await getAccountTitles(session.email);
    const spreadsheetId = req.nextUrl.searchParams.get("spreadsheetId");
    const sheet = spreadsheetId ? await getSheetTitles(spreadsheetId) : [];
    const { choices } = allowedTitles(titles.common, sheet, titles.user.map((u) => u.name));
    return json({ ...titles, sheet, choices });
  });
}

export async function POST(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session } = await requireGoogle();
    const body = await req.json();
    const name = nameOf(body);
    if (titleSet(await getAccountTitles(session.email)).has(name)) throw new BadRequest("同じ勘定科目があります");
    const id = await addUserAccountTitle(session.email, name);
    // スプレッドシートを選んでいるときは、そのスプレッドシート別の勘定科目にも追加する（output の行は、次に開いたときに足される）
    const spreadsheetId = String(body.spreadsheetId ?? "");
    if (spreadsheetId) await addSheetTitles(spreadsheetId, [name]);
    return json({ id });
  });
}

export async function PATCH(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session } = await requireGoogle();
    const body = await req.json();
    await renameUserAccountTitle(session.email, String(body.id), nameOf(body));
    return json({ ok: true });
  });
}

export async function DELETE(req: NextRequest) {
  return handleWithValidation(async () => {
    const { session } = await requireGoogle();
    const body = await req.json();
    await deleteUserAccountTitle(session.email, String(body.id));
    return json({ ok: true });
  });
}
