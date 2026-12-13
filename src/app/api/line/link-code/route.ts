import { requireGoogle } from "@/lib/server/google";
import { handle, json } from "@/lib/server/http";
import { issueLinkCode } from "@/lib/server/store";

export async function POST() {
  return handle(async () => {
    const { session } = await requireGoogle();
    return json({ code: await issueLinkCode(session.email), expiresInMinutes: 10 });
  });
}
