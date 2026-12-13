import Link from "next/link";

/** どの画面でも左上に出す、HOME に戻るアイコン（触れると HOME へ。開いていたスプレッドシートを引き継ぐ） */
export function HomeIcon({ spreadsheetId }: { spreadsheetId?: string | null }) {
  return (
    <Link href={spreadsheetId ? `/?id=${encodeURIComponent(spreadsheetId)}` : "/"} aria-label="HOME に戻る" className="shrink-0">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon.png" alt="HOME" width={32} height={32} className="h-8 w-8" />
    </Link>
  );
}
