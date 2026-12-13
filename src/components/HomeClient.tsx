"use client";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import type { Me } from "@/lib/client/types";
import { Dashboard } from "./Dashboard";
import { Landing } from "./Landing";

export function HomeClient() {
  const params = useSearchParams();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    api<Me>("/api/me")
      .then(setMe)
      .catch(() => setMe({ loggedIn: false }));
  }, []);

  if (!me) return <div className="flex min-h-dvh items-center justify-center text-sm text-muted">読み込み中…</div>;
  return me.loggedIn ? <Dashboard me={me} initialId={params.get("id")} /> : <Landing error={params.get("error")} />;
}
