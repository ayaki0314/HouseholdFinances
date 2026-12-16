"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { Message } from "./Message";
import { Modal } from "./Modal";

interface Titles {
  /** 共通の勘定科目（管理者が Firestore で管理） */
  common: string[];
  /** 自分の個別勘定科目 */
  user: { id: string; name: string }[];
  /** 今のスプレッドシート別の勘定科目 */
  sheet: string[];
  /** 入力画面の選択肢（共通＋シート別＋自分の個別） */
  choices: string[];
}

export function useAccountTitles(enabled = true, spreadsheetId?: string) {
  const [titles, setTitles] = useState<Titles | null>(null);
  const reload = useCallback(() => {
    const q = spreadsheetId ? `?spreadsheetId=${encodeURIComponent(spreadsheetId)}` : "";
    api<Titles>(`/api/account-titles${q}`).then(setTitles).catch(() => undefined);
  }, [spreadsheetId]);
  useEffect(() => {
    if (enabled) reload();
  }, [enabled, reload]);
  return { titles, reload, all: titles?.choices ?? [] };
}

/** 勘定科目の追加・名前変更・削除（共通の科目は変更できない） */
export function AccountTitlesDialog({ open, onClose, spreadsheetId }: { open: boolean; onClose: () => void; spreadsheetId?: string }) {
  const { titles, reload } = useAccountTitles(open, spreadsheetId);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="勘定科目">
      <p className="mb-2 text-xs font-semibold text-muted">共通の勘定科目</p>
      <div className="mb-4 flex flex-wrap gap-2">
        {titles?.common.map((t) => (
          <span key={t} className="rounded-full bg-black/5 px-3 py-1 text-xs">
            {t}
          </span>
        ))}
      </div>
      <p className="mb-2 text-xs font-semibold text-muted">このスプレッドシートの勘定科目</p>
      <div className="mb-1 flex flex-wrap gap-2">
        {titles?.sheet.length === 0 && <span className="text-sm text-muted">まだありません</span>}
        {titles?.sheet.map((t) => (
          <span key={t} className="rounded-full bg-indigo-50 px-3 py-1 text-xs text-indigo-700">
            {t}
          </span>
        ))}
      </div>
      <p className="mb-4 text-[11px] text-muted">
        自分の勘定科目を入力で使うと、ここに追加されます。共有した相手もここの勘定科目を使えます。
      </p>
      <p className="mb-2 text-xs font-semibold text-muted">自分の勘定科目（新しいスプレッドシートに引き継がれます）</p>
      <ul className="mb-4 space-y-2">
        {titles?.user.length === 0 && <li className="text-sm text-muted">まだありません</li>}
        {titles?.user.map((t) => (
          <li key={t.id} className="flex items-center gap-2">
            {editing?.id === t.id ? (
              <>
                <input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                <button
                  className="btn-primary"
                  onClick={() => run(() => api("/api/account-titles", { method: "PATCH", body: editing })).then(() => setEditing(null))}
                >
                  保存
                </button>
              </>
            ) : (
              <>
                <span className="flex-1 text-sm">{t.name}</span>
                <button className="btn-ghost px-3 py-1.5" onClick={() => setEditing(t)}>
                  変更
                </button>
                <button
                  className="btn-ghost px-3 py-1.5 text-red-600"
                  onClick={() => run(() => api("/api/account-titles", { method: "DELETE", body: { id: t.id } }))}
                >
                  削除
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => api("/api/account-titles", { method: "POST", body: { name, spreadsheetId } })).then(() => setName(""));
        }}
      >
        <input className="input" placeholder="例：ジム代" value={name} onChange={(e) => setName(e.target.value)} aria-label="追加する勘定科目" />
        <button className="btn-primary shrink-0" disabled={!name.trim()}>
          追加
        </button>
      </form>
      <Message text={error} tone="error" onClose={() => setError(null)} className="mt-3" />
    </Modal>
  );
}
