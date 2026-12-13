import { requireGoogle } from "@/lib/server/google";
import { prepareHome } from "@/lib/server/home";
import { handle, json } from "@/lib/server/http";

export async function POST() {
  return handle(async () => {
    const { session, auth } = await requireGoogle();
    return json(await prepareHome(session, auth));
  });
}
