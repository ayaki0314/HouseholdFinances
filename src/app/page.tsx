import { Suspense } from "react";
import { HomeClient } from "@/components/HomeClient";

export default function HomePage() {
  return (
    <Suspense fallback={<Loading />}>
      <HomeClient />
    </Suspense>
  );
}

function Loading() {
  return <div className="flex min-h-dvh items-center justify-center text-sm text-muted">読み込み中…</div>;
}
