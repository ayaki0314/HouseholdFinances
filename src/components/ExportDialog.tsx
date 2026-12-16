"use client";
import { useState } from "react";
import { api } from "@/lib/client/api";
import { Err } from "./formParts";
import { Modal } from "./Modal";

/** データ出力：今のスプレッドシートを、①端末にダウンロード ②メールで送る ③Google ドライブに複製 */
export function ExportDialog({ open, onClose, spreadsheetId, spreadsheetName }: { open: boolean; onClose: () => void; spreadsheetId?: string; spreadsheetName?: string }) {
  return (
    <Modal open={open} onClose={onClose} title="データ出力">
      {/* 開くたびに作り直して、メッセージを初期化する */}
      {open && <ExportBody spreadsheetId={spreadsheetId} spreadsheetName={spreadsheetName} />}
    </Modal>
  );
}

type Busy = "download" | "mail" | "drive" | null;

/** xlsx を取りに行く。名前は、サーバーが決めた「…_yyyy/mm/dd.hh:mm_buckup」 */
async function fetchXlsx(id: string) {
  const res = await fetch(`/api/export?id=${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? "ファイルを取り出せませんでした");
  }
  return {
    blob: await res.blob(),
    backup: decodeURIComponent(res.headers.get("X-Backup-Name") ?? ""),
    fileName: decodeURIComponent(res.headers.get("X-File-Name") ?? "家計簿_buckup.xlsx"),
  };
}

function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function ExportBody({ spreadsheetId, spreadsheetName }: { spreadsheetId?: string; spreadsheetName?: string }) {
  const [busy, setBusy] = useState<Busy>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function run(kind: Exclude<Busy, null>, fn: () => Promise<string>) {
    setBusy(kind);
    setMsg(null);
    try {
      setMsg({ ok: true, text: await fn() });
    } catch (e) {
      if ((e as Error).name === "AbortError") setMsg(null); // 共有をやめたとき
      else setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const download = () =>
    run("download", async () => {
      const f = await fetchXlsx(spreadsheetId!);
      saveBlob(f.blob, f.fileName);
      return `「${f.fileName}」をダウンロードしました。`;
    });

  const mail = () =>
    run("mail", async () => {
      const f = await fetchXlsx(spreadsheetId!);
      const file = new File([f.blob], f.fileName, { type: f.blob.type });
      const text = `${f.backup} のバックアップです。`;
      // スマホなどでは、共有の画面からメールアプリを選ぶと、ファイルが添付される
      if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: f.backup, text });
        return "共有の画面を開きました。メールアプリを選んで送ってください。";
      }
      // 共有に対応していない端末：保存して、メールアプリを開く（添付は、保存したファイルを選んでもらう）
      saveBlob(f.blob, f.fileName);
      window.location.href = `mailto:?subject=${encodeURIComponent(f.backup)}&body=${encodeURIComponent(`${text}\n（保存した「${f.fileName}」を添付してください）`)}`;
      return `「${f.fileName}」を保存して、メールアプリを開きました。保存したファイルを添付してください。`;
    });

  const drive = () =>
    run("drive", async () => {
      const r = await api<{ name: string }>("/api/export", { method: "POST", body: { id: spreadsheetId } });
      return `Google ドライブに「${r.name}」を作りました（今のスプレッドシートと同じフォルダです）。`;
    });

  const off = !spreadsheetId || busy !== null;
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-muted">
        「{spreadsheetName ?? "家計簿"}」の名前の終わりに、日付と時刻（日本時間）と「_buckup」を付けた複製を作ります。
      </p>
      <div className="space-y-2">
        <button className="btn-ghost w-full !justify-start px-4 py-3 text-left" disabled={off} onClick={download}>
          ① ファイルのダウンロード{busy === "download" && "（準備中…）"}
        </button>
        <button className="btn-ghost w-full !justify-start px-4 py-3 text-left" disabled={off} onClick={mail}>
          ② メールでファイルを送信{busy === "mail" && "（準備中…）"}
        </button>
        <button className="btn-ghost w-full !justify-start px-4 py-3 text-left" disabled={off} onClick={drive}>
          ③ Google ドライブに複製{busy === "drive" && "（作成中…）"}
        </button>
      </div>
      {!spreadsheetId && <p className="text-xs text-muted">HOME でスプレッドシートを選んでから開いてください。</p>}
      <p className="text-[11px] text-muted">
        ①②は Excel 形式（.xlsx）のファイルです。端末に保存するときは、「/」と「:」が使えないため「-」に変わります。②は、対応している端末では共有の画面でメールアプリを選び、
        対応していない端末では、ファイルを保存してメールアプリを開くので、保存したファイルを添付してください。
      </p>
      {msg?.ok && <p className="text-emerald-700">{msg.text}</p>}
      {msg && !msg.ok && <Err text={msg.text} />}
    </div>
  );
}
