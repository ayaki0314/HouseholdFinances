import { Suspense } from "react";
import { RecurringView } from "@/components/RecurringView";

export default function RecurringPage() {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center text-sm text-muted">読み込み中…</div>}>
      <RecurringView />
    </Suspense>
  );
}
