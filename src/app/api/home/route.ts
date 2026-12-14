import type { NextRequest } from "next/server";
import { requireGoogle } from "@/lib/server/google";
import { prepareHome } from "@/lib/server/home";
import { handle, json } from "@/lib/server/http";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { session, auth } = await requireGoogle();
    const body = (await req.json().catch(() => ({}))) as { create?: unknown };
    return json(await prepareHome(session, auth, { create: body.create === true }));
  });
}
