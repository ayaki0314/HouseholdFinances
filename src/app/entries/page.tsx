import { Suspense } from "react";
import { EntriesView } from "@/components/EntriesView";

export default function EntriesPage() {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center text-sm text-muted">読み込み中…</div>}>
      <EntriesView />
    </Suspense>
  );
}
