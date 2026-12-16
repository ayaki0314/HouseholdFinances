"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api } from "@/lib/client/api";
import type { Me } from "@/lib/client/types";
import { occurrences, parseSchedule, scheduleLabel, startMonthOf, type RecurringItem } from "@/lib/recurring";
import { useAccountTitles } from "./AccountTitlesDialog";
import { BulkForm, RecurringForm } from "./EntryForm";
import { Footer } from "./Footer";
import { HomeIcon } from "./HomeIcon";
import { Err, TitleSelect } from "./formParts";
import { SlotAmounts, showAmount } from "./SlotAmounts";
import { Modal } from "./Modal";

/** 定期一覧：登録中の定期の収入・支出（内容と時期だけ。金額は保存していない）を見て、編集・停止・削除する */
export function RecurringView() {
  const sp = useSearchParams();
  const router = useRouter();
  const id = sp.get("id") ?? undefined;
  const [me, setMe] = useState<Me | null>(null);
  const [items, setItems] = useState<RecurringItem[] | null>(null);
  const [editing, setEditing] = useState<RecurringItem | null>(null);
  const [deleting, setDeleting] = useState<RecurringItem | null>(null);
  const [stopping, setStopping] = useState<RecurringItem | null>(null);
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);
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
          <HomeIcon spreadsheetId={id} />
          <h1 className="font-bold">定期一覧</h1>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-3 px-4 pt-4">
        <p className="text-xs text-muted">
          金額は保存していません（スプレッドシートにだけ入っています）。月末の前日 15:00 に、停止していない定期を LINE でお知らせします。「編集」で、月ごとの金額の確定や、終了月の変更ができます。「停止」すると、今日以降の行をスプレッドシートから消し、一覧には灰色で残ります（編集で金額を入れ直すと再開します）。「削除」は、入れ済みの行を過去の分も含めて全部消します。
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-primary" onClick={() => setAdding(true)} disabled={!id}>
            ＋ 定期を追加
          </button>
          <button className="btn-primary" onClick={() => setBulk(true)} disabled={!id}>
            テキスト入力
          </button>
        </div>
        {!id && <p className="text-xs text-muted">追加するには、HOME のスプレッドシートを選んでから、フッターの「定期一覧」を開いてください。</p>}
        {notice && <p className="rounded-2xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {!items ? (
          <div className="card h-40 animate-pulse" aria-label="読み込み中" />
        ) : items.length === 0 ? (
          <p className="card p-10 text-center text-sm text-muted">登録中の定期はありません。</p>
        ) : (
          <ul className="space-y-2">
            {items.map((r) => (
              <li key={r.id} className={`card flex items-center gap-3 p-4 ${r.stoppedAt ? "bg-black/[0.04] text-muted opacity-70" : ""}`}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${r.kind === "income" ? "bg-blue-50 text-blue-700" : "bg-orange-50 text-orange-700"}`}>
                      {r.kind === "income" ? "収入" : "支出"}
                    </span>
                    <span className="truncate font-bold">{r.content}</span>
                    {r.stoppedAt && <span className="rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-semibold">停止済み（{r.stoppedAt.slice(5).replace("-", "/")}）</span>}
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
                {!r.stoppedAt && (
                  <button className="btn-ghost px-3 py-1.5 text-sm" onClick={() => setStopping(r)}>
                    停止
                  </button>
                )}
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
      <StopDialog
        item={stopping}
        onClose={() => setStopping(null)}
        onDone={(msg) => {
          setNotice(msg);
          load();
        }}
      />
      {id && <AddDialog open={adding} spreadsheetId={id} onClose={() => setAdding(false)} onSaved={(msg) => { setNotice(msg); load(); }} />}
      {id && (
        <Modal open={bulk} onClose={() => setBulk(false)} title="テキスト入力">
          <BulkForm
            key={String(bulk)}
            spreadsheetId={id}
            onSaved={(m) => {
              if (m) setNotice(m);
              load();
            }}
            onClose={() => setBulk(false)}
          />
        </Modal>
      )}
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

interface SlotRead {
  date: string;
  amount: string;
  hasRow: boolean;
}

function EditBody({ item, onClose, onSaved }: { item: RecurringItem; onClose: () => void; onSaved: (msg: string) => void }) {
  const year = item.year ?? new Date().getFullYear();
  const { all: titles } = useAccountTitles(true, item.spreadsheetId);
  const [content, setContent] = useState(item.content);
  const [accountTitle, setAccountTitle] = useState(item.accountTitle);
  const [endMonth, setEndMonth] = useState(item.schedule.endMonth);
  /** スプレッドシートから読んだ、日付ごとの金額（スプレッドシートが正） */
  const [amounts, setAmounts] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ slots: SlotRead[] }>(`/api/recurring?id=${encodeURIComponent(item.id)}`)
      .then((r) => setAmounts(Object.fromEntries(r.slots.map((s) => [s.date, showAmount(s.amount)]))))
      .catch((e) => setError((e as Error).message));
  }, [item.id]);

  // 終了月を変えると、枠（日付）が増減する
  let dates: string[] | null = null;
  try {
    dates = occurrences(parseSchedule({ ...item.schedule, endMonth }), year);
  } catch {
    dates = null;
  }
  const startMonth = startMonthOf(item.schedule);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!dates || !amounts) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ added: number; removed: number; updated: number; resumed: boolean }>("/api/recurring", {
        method: "PATCH",
        body: {
          id: item.id,
          content,
          accountTitle: item.kind === "expense" ? accountTitle : undefined,
          endMonth,
          amounts: Object.fromEntries(dates.map((d) => [d, (amounts[d] ?? "").trim()])),
        },
      });
      const parts = [`「${content}」を更新しました`];
      if (r.updated) parts.push(`金額を${r.updated}件直し`);
      if (r.added) parts.push(`行を${r.added}件足し`);
      if (r.removed) parts.push(`行を${r.removed}件消し`);
      onSaved(`${parts.join("、")}${r.resumed ? "。停止を解除して再開しました" : ""}。`.replace("、。", "。"));
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 text-sm">
      <p className="text-xs font-semibold text-muted">{item.kind === "income" ? "定期の収入" : "定期の支出"}　{scheduleLabel(item.schedule)}</p>
      {item.stoppedAt && (
        <p className="rounded-xl bg-amber-50 p-2 text-xs text-amber-900">
          停止中です（{item.stoppedAt.slice(5).replace("-", "/")}）。停止した日以降の枠に金額を入れて保存すると、停止を解除して再開します。
        </p>
      )}
      {item.kind === "expense" && <TitleSelect titles={titles} value={accountTitle} onChange={setAccountTitle} />}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-muted">内容</span>
        <input className="input" required value={content} onChange={(e) => setContent(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">開始の月（変更できません）</span>
          <input className="input" type="month" value={startMonth} disabled readOnly />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">終了の月</span>
          <input className="input" type="month" required value={endMonth} min={startMonth} max={`${year}-12`} onChange={(e) => setEndMonth(e.target.value)} />
        </label>
      </div>
      {dates && dates.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-semibold text-muted">日付ごとの金額（{dates.length}回分。スプレッドシートの今の金額です。確定した金額を入れて保存します）</p>
          {amounts ? <SlotAmounts dates={dates} amounts={amounts} onChange={setAmounts} /> : <div className="h-24 animate-pulse rounded-xl bg-black/[0.03]" aria-label="読み込み中" />}
        </div>
      )}
      <p className="rounded-xl bg-black/[0.03] p-2 text-[11px] text-muted">
        終了の月を前にすると、それより後の枠の行をスプレッドシートから消します。後ろにすると、増えた枠の行を足します。開始の月と、頻度・時期は変えられません（変えたいときは、削除して登録し直してください）。
        スプレッドシートを直接直したときは、スプレッドシートの内容が正です。
      </p>
      <Err text={error} />
      <button className="btn-primary w-full" disabled={busy || !amounts || !dates?.length}>
        {busy ? "保存中…" : "保存"}
      </button>
    </form>
  );
}

function DeleteDialog({ item, onClose, onDeleted }: { item: RecurringItem | null; onClose: () => void; onDeleted: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ removed: number }>("/api/recurring", { method: "DELETE", body: { id: item.id } });
      onDeleted(`「${item.content}」を削除しました（スプレッドシートの行を${r.removed}件消しました）。`);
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
            「<b>{item.content}</b>」を削除します。
          </p>
          <p className="rounded-xl bg-red-50 p-3 text-xs text-red-800">
            ⚠ 入れ済みの行は、<b>過去の分も含めて全件</b>スプレッドシートから消えます。定期一覧と Firestore からも消え、月末前日のお知らせも出なくなります。元には戻せません。
            今日以降の行だけを消したいときは、削除ではなく「停止」を使ってください。
          </p>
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

function StopDialog({ item, onClose, onDone }: { item: RecurringItem | null; onClose: () => void; onDone: (msg: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function stop() {
    if (!item) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ removed: number }>("/api/recurring", { method: "PUT", body: { id: item.id } });
      onDone(`「${item.content}」を停止しました（今日以降の行を${r.removed}件消しました）。`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={Boolean(item)} onClose={onClose} title="定期を停止">
      {item && (
        <div className="space-y-3 text-sm">
          <p>
            「<b>{item.content}</b>」を停止します。今日以降の入力済みの行が、スプレッドシートから消えます（過去の分は残ります）。一覧には灰色で残り、月末前日のお知らせは止まります。
            枠は残るので、あとで「編集」から金額を入れ直して保存すると、再開できます。
          </p>
          <Err text={error} />
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={onClose} disabled={busy}>
              やめる
            </button>
            <button className="btn-primary flex-1" onClick={stop} disabled={busy}>
              {busy ? "停止中…" : "停止する"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function AddDialog({ open, spreadsheetId, onClose, onSaved }: { open: boolean; spreadsheetId: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [year, setYear] = useState<number | null>(null);
  const { all: titles } = useAccountTitles(open, spreadsheetId);
  useEffect(() => {
    if (open && year === null) api<{ year: number }>(`/api/sheets/${spreadsheetId}`).then((r) => setYear(r.year)).catch(() => undefined);
  }, [open, year, spreadsheetId]);
  return (
    <Modal open={open} onClose={onClose} title="定期を追加">
      {year && titles.length ? (
        <RecurringForm spreadsheetId={spreadsheetId} year={year} titles={titles} onSaved={(m) => m && onSaved(m)} onClose={onClose} />
      ) : (
        <p className="py-6 text-center text-sm text-muted">読み込み中…</p>
      )}
    </Modal>
  );
}
