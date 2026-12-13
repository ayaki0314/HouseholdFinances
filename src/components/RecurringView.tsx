"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client/api";
import type { Me } from "@/lib/client/types";
import { scheduleLabel, type RecurringItem } from "@/lib/recurring";
import { useAccountTitles } from "./AccountTitlesDialog";
import { Footer } from "./Footer";
import { AmountInput, Err, TitleSelect } from "./formParts";
import { Modal } from "./Modal";
import { ScheduleFields, fromSchedule, toSchedule } from "./ScheduleFields";

/** 定期一覧：登録中の定期の収入・支出（内容と時期だけ。金額は保存していない）を見て、編集・削除する */
export function RecurringView() {
  const sp = useSearchParams();
  const router = useRouter();
  const id = sp.get("id") ?? undefined;
  const [me, setMe] = useState<Me | null>(null);
  const [items, setItems] = useState<RecurringItem[] | null>(null);
  const [editing, setEditing] = useState<RecurringItem | null>(null);
  const [deleting, setDeleting] = useState<RecurringItem | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Me>("/api/me").then((r) => (r.loggedIn ? setMe(r) : router.replace("/")));
  }, [router]);

  const load = useCallback(() => {
    api<{ items?: RecurringItem[] }>("/api/recurring")
      .then((r) => setItems(r.items ?? []))
      .catch((e) => (e instanceof ApiError && e.status === 401 ? router.replace("/") : setError(e.message)));
  }, [router]);
  useEffect(load, [load]);

  return (
    <div className="min-h-dvh pb-28">
      <header className="sticky top-0 z-30 border-b border-black/5 bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <Link href={id ? `/?id=${encodeURIComponent(id)}` : "/"} className="rounded-full px-2 py-1 text-sm hover:bg-black/5">
            ‹ HOME
          </Link>
          <h1 className="font-bold">定期一覧</h1>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-3 px-4 pt-4">
        <p className="text-xs text-muted">
          金額は保存していません（スプレッドシートにだけ入っています）。月末の前日 15:00 に、ここにある内容を LINE でお知らせします。新しい定期は、収支入力の「定期」か「一括入力」から登録します。
        </p>
        {notice && <p className="rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {!items ? (
          <div className="card h-40 animate-pulse" aria-label="読み込み中" />
        ) : items.length === 0 ? (
          <p className="card p-10 text-center text-sm text-muted">登録中の定期はありません。</p>
        ) : (
          <ul className="space-y-2">
            {items.map((r) => (
              <li key={r.id} className="card flex items-center gap-3 p-4">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.kind === "income" ? "bg-blue-50 text-blue-700" : "bg-orange-50 text-orange-700"}`}>
                      {r.kind === "income" ? "収入" : "支出"}
                    </span>
                    <span className="truncate font-bold">{r.content}</span>
                  </span>
                  <span className="mt-1 block text-xs text-muted">
                    {r.kind === "expense" ? `${r.accountTitle}　` : ""}
                    {scheduleLabel(r.schedule)}
                    {r.year ? `　${r.year}年の家計簿` : ""}
                  </span>
                </span>
                <button className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setEditing(r)}>
                  編集
                </button>
                <button className="btn-ghost px-3 py-1.5 text-sm text-red-600" onClick={() => setDeleting(r)}>
                  削除
                </button>
              </li>
            ))}
          </ul>
        )}
      </main>

      <EditDialog
        item={editing}
        onClose={() => setEditing(null)}
        onSaved={(msg) => {
          setNotice(msg);
          load();
        }}
      />
      <DeleteDialog
        item={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={(msg) => {
          setNotice(msg);
          load();
        }}
      />
      <Footer spreadsheetId={id} lineLinked={me?.lineLinked} />
    </div>
  );
}

function EditDialog({ item, onClose, onSaved }: { item: RecurringItem | null; onClose: () => void; onSaved: (msg: string) => void }) {
  return (
    <Modal open={Boolean(item)} onClose={onClose} title="定期を編集">
      {item && <EditBody key={item.id} item={item} onClose={onClose} onSaved={onSaved} />}
    </Modal>
  );
}

function EditBody({ item, onClose, onSaved }: { item: RecurringItem; onClose: () => void; onSaved: (msg: string) => void }) {
  const year = item.year ?? new Date().getFullYear();
  const { all: titles } = useAccountTitles(true, item.spreadsheetId);
  const [content, setContent] = useState(item.content);
  const [accountTitle, setAccountTitle] = useState(item.accountTitle);
  const [amount, setAmount] = useState("");
  const [schedule, setSchedule] = useState(() => fromSchedule(item.schedule));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ added: number }>("/api/recurring", {
        method: "PATCH",
        body: { id: item.id, content, accountTitle: item.kind === "expense" ? accountTitle : undefined, amount: amount.trim(), schedule: toSchedule(schedule) },
      });
      onSaved(amount.trim() ? `「${content}」を更新しました（今日以降の行を入れ直し、${r.added}件入れました）。` : `「${content}」を更新しました。`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 text-sm">
      <p className="text-xs font-semibold text-muted">{item.kind === "income" ? "定期の収入" : "定期の支出"}</p>
      {item.kind === "expense" && <TitleSelect titles={titles} value={accountTitle} onChange={setAccountTitle} />}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-muted">内容</span>
        <input className="input" required value={content} onChange={(e) => setContent(e.target.value)} />
      </label>
      <AmountInput
        label="金額（変えるときだけ入れる。保存していないので空欄です）"
        value={amount}
        onChange={setAmount}
        required={false}
        placeholder="空欄なら金額はそのまま"
      />
      <ScheduleFields value={schedule} onChange={setSchedule} year={year} />
      <p className="rounded-xl bg-black/[0.03] p-2 text-[11px] text-muted">
        金額を空にすると、内容・勘定科目だけを直します（時期は変えられません）。金額を入れると、今日以降の入れ済みの行を消して、この内容・金額・時期で入れ直します。過去の行は残ります。
      </p>
      <Err text={error} />
      <button className="btn-primary w-full" disabled={busy || (schedule.cycle === "monthly" && !schedule.timings.length)}>
        {busy ? "保存中…" : "保存"}
      </button>
    </form>
  );
}

function DeleteDialog({ item, onClose, onDeleted }: { item: RecurringItem | null; onClose: () => void; onDeleted: (msg: string) => void }) {
  const [removeRows, setRemoveRows] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ removed: number }>("/api/recurring", { method: "DELETE", body: { id: item.id, removeRows } });
      onDeleted(`「${item.content}」を削除しました${removeRows ? `（今日以降の行を${r.removed}件消しました）` : ""}。`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={Boolean(item)} onClose={onClose} title="定期を削除">
      {item && (
        <div className="space-y-3 text-sm">
          <p>
            「<b>{item.content}</b>」を削除します。Firestore から消え、月末前日のお知らせにも出なくなります。
          </p>
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={removeRows} onChange={(e) => setRemoveRows(e.target.checked)} />
            スプレッドシートに入れ済みの、今日以降の行も削除する（過去の行は残ります）
          </label>
          <Err text={error} />
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={onClose} disabled={busy}>
              やめる
            </button>
            <button className="btn-primary flex-1 !bg-red-600" onClick={remove} disabled={busy}>
              {busy ? "削除中…" : "削除する"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
