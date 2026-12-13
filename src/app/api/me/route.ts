import { json } from "@/lib/server/http";
import { getSession } from "@/lib/server/session";
import { getUser } from "@/lib/server/store";

export async function GET() {
  const s = await getSession();
  if (!s) return json({ loggedIn: false });
  const user = await getUser(s.email).catch((e) => {
    console.error(e);
    return null;
  });
  return json({ loggedIn: true, email: s.email, name: s.name, picture: s.picture, lineLinked: Boolean(user?.lineUserId) });
}
