"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { ApiError, api, yen } from "@/lib/client/api";
import type { HomeState, Me, SheetFile, YearData } from "@/lib/client/types";
import { MonthlyBars, TitleDonut } from "./Charts";
import { HomeIcon } from "./HomeIcon";
import { Footer } from "./Footer";
import { Message } from "./Message";
import { Modal } from "./Modal";

export function Dashboard({ me, initialId }: { me: Me; initialId: string | null }) {
  const [home, setHome] = useState<HomeState | null>(null);
  const [file, setFile] = useState<SheetFile | null>(null);
  const [loaded, setData] = useState<YearData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [openMonth, setOpenMonth] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [askCreate, setAskCreate] = useState(false);
  const [creating, setCreating] = useState(false);

  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) window.location.replace("/");
    else setError((e as Error).message);
  }, []);

  const loadHome = useCallback(
    (create: boolean) =>
      api<HomeState>("/api/home", { method: "POST", body: create ? { create: true } : undefined }).then((h) => {
        setHome(h);
        // スプレッドシートが 1 つも無いときは、作るかどうかを確かめる
        setAskCreate(Boolean(h.needsCreate));
        // 収支入力画面から戻ったときは、その年を表示する
        setFile(h.files.find((f) => f.id === initialId) ?? h.selected);
        const notes = [];
        if (h.importedShares.length) notes.push(`共有された「${h.importedShares.join("」「")}」を追加しました。`);
        if (h.appliedLineEntries) notes.push(`LINE で受け付けた ${h.appliedLineEntries} 件を反映しました。`);
        if (notes.length) setNotice(notes.join(" "));
      }),
    [initialId],
  );

  useEffect(() => {
    loadHome(false).catch(fail);
  }, [loadHome, fail]);

  async function createFirstSheet() {
    setCreating(true);
    try {
      await loadHome(true);
    } catch (e) {
      fail(e);
    } finally {
      setCreating(false);
    }
  }

  /** 作らずに保留：ログアウトして、ログイン画面に戻る */
  async function holdCreate() {
    setCreating(true);
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.replace("/");
  }

  useEffect(() => {
    if (!file) return;
    api<YearData>(`/api/sheets/${file.id}`).then(setData).catch(fail);
  }, [file, fail]);

  // 年を切り替えた直後は、前の年のデータを出さない
  const data = loaded && loaded.id === file?.id ? loaded : null;
  // プルダウンはスプレッドシート名の一覧。年の新しい順、同じ年は名前順
  const files = home ? [...home.files].sort((a, b) => b.year - a.year || a.name.localeCompare(b.name, "ja")) : [];
  const balance = data ? data.total.incomeTotal - data.total.expenseTotal : 0;

  return (
    <div className="min-h-dvh pb-28">
      <header className="sticky top-0 z-30 border-b border-black/5 bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <HomeIcon spreadsheetId={file?.id} />
          <select
            className="min-w-0 max-w-[60%] truncate rounded-full border border-black/10 bg-white px-4 py-1.5 text-sm font-bold shadow-sm"
            value={file?.id ?? ""}
            onChange={(e) => home && setFile(home.files.find((f) => f.id === e.target.value) ?? null)}
            aria-label="表示するスプレッドシート"
            disabled={!home}
          >
            {files.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <button
            className="shrink-0 rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 shadow-sm hover:bg-red-50 disabled:opacity-50"
            onClick={() => setConfirmDelete(true)}
            disabled={!file}
            aria-label="このスプレッドシートを削除"
          >
            削除
          </button>
          <span className="ml-auto truncate text-xs text-muted">{me.name}</span>
          {me.picture && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={me.picture} alt="" className="h-8 w-8 rounded-full" referrerPolicy="no-referrer" />
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        <AnimatePresence>
          {notice && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <Message text={notice} onClose={() => setNotice(null)} />
            </motion.div>
          )}
        </AnimatePresence>
        <Message text={error} tone="error" onClose={() => setError(null)} />

        {!data ? (
          <Skeleton />
        ) : (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
            <p className="px-1 text-xs text-muted">{data.name}</p>
            <div className="grid grid-cols-3 gap-3">
              <Stat label="収入" value={data.total.incomeTotal} />
              <Stat label="支出" value={data.total.expenseTotal} />
              <Stat label="収支" value={balance} tone={balance >= 0 ? "good" : "bad"} />
            </div>

            <section className="card p-5">
              <h2 className="mb-3 font-bold">支出の内訳（勘定科目）</h2>
              <TitleDonut byTitle={data.total.expenseByTitle} emptyText="まだ支出がありません" />
            </section>

            <section className="card p-5">
              <h2 className="mb-3 font-bold">収入の内訳</h2>
              <TitleDonut byTitle={data.total.incomeByTitle} emptyText="まだ収入がありません" />
            </section>

            <section className="card p-5">
              <h2 className="mb-3 font-bold">月毎の収入と支出</h2>
              <MonthlyBars summaries={data.summaries} />
            </section>

            <section className="card divide-y divide-black/5 overflow-hidden">
              <h2 className="p-5 pb-3 font-bold">月毎の内訳</h2>
              {data.summaries.map((s) => {
                const open = openMonth === s.month;
                return (
                  <div key={s.month}>
                    <button
                      className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-black/[0.02]"
                      onClick={() => setOpenMonth(open ? null : s.month)}
                      aria-expanded={open}
                    >
                      <span className="w-10 font-bold">{s.month}月</span>
                      <span className="flex-1 text-muted">
                        収入 <b className="tabular-nums text-foreground">{yen(s.incomeTotal)}</b>
                      </span>
                      <span className="flex-1 text-muted">
                        支出 <b className="tabular-nums text-foreground">{yen(s.expenseTotal)}</b>
                      </span>
                      <motion.span animate={{ rotate: open ? 90 : 0 }} className="text-muted" aria-hidden>
                        ›
                      </motion.span>
                    </button>
                    <AnimatePresence initial={false}>
                      {open && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="grid gap-4 bg-black/[0.02] px-5 py-4 text-sm sm:grid-cols-2">
                            <Breakdown
                              title="収入"
                              rows={[
                                ["収入（定期）", s.incomeFixed],
                                ["収入（臨時）", s.incomeTemp],
                              ]}
                              byTitle={s.incomeByTitle}
                            />
                            <Breakdown
                              title="支出"
                              rows={[
                                ["支出（定期）", s.expenseFixed],
                                ["支出", s.expense],
                              ]}
                              byTitle={s.expenseByTitle}
                            />
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </section>
          </motion.div>
        )}
      </main>

      <Modal open={confirmDelete} onClose={() => !deleting && setConfirmDelete(false)} title="スプレッドシートを削除">
        {file && (
          <div className="space-y-3 text-sm">
            <p>
              「<b>{file.name}</b>」を削除します。
            </p>
            {file.shared ? (
              <p className="text-xs text-muted">共有されたスプレッドシートなので、自分のフォルダから外すだけです。持ち主のファイルは消えません。このスプレッドシートの自分の定期は削除されます。</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
                <li>共有している場合は、共有を解除します。</li>
                <li>ドライブのゴミ箱に入ります。同じフォルダに復元すると、新しいスプレッドシートとして読み込まれます。</li>
                <li>このスプレッドシートの定期の設定と、スプレッドシート別の勘定科目を削除します（復元しても戻りません）。</li>
              </ul>
            )}
            <div className="flex gap-2">
              <button className="btn-ghost flex-1" onClick={() => setConfirmDelete(false)} disabled={deleting}>
                やめる
              </button>
              <button
                className="btn-primary flex-1 !bg-red-600"
                disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    await api(`/api/sheets/${file.id}`, { method: "DELETE" });
                    // 開き直して、残りのスプレッドシートを表示する（1 枚も無ければ、作るかどうかを確かめる）
                    window.location.replace("/");
                  } catch (e) {
                    setDeleting(false);
                    setConfirmDelete(false);
                    fail(e);
                  }
                }}
              >
                {deleting ? "削除中…" : "削除する"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={askCreate} onClose={() => !creating && holdCreate()} title="家計簿を作成しますか？">
        <div className="space-y-3 text-sm">
          <p>スプレッドシートの家計簿がまだありません。</p>
          <p className="text-xs text-muted">「作成する」を選ぶと、ドライブの HouseholdFinances フォルダに、今年の家計簿を新しく作ります。「保留」を選ぶと、何も作らずにログイン画面へ戻ります。</p>
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={holdCreate} disabled={creating}>
              保留
            </button>
            <button className="btn-primary flex-1" onClick={createFirstSheet} disabled={creating}>
              {creating ? "処理中…" : "作成する"}
            </button>
          </div>
        </div>
      </Modal>

      <Footer year={file?.year} spreadsheetId={file?.id} spreadsheetName={file?.name} lineLinked={me.lineLinked} />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "good" | "bad" }) {
  const text = yen(value);
  // 桁が多いとき（-¥10,000,000 など）は、枠の幅に収まるまで文字を小さくする（短い金額は今までどおり 15px／PC は 20px）
  const fit = `${(100 / (text.length * 0.62)).toFixed(2)}cqw`;
  return (
    <div className="card p-3 sm:p-4">
      <p className="text-xs text-muted">{label}</p>
      <div className="@container mt-1 [--stat-max:15px] sm:[--stat-max:20px]">
        <p
          className={`whitespace-nowrap font-extrabold tabular-nums leading-tight ${tone === "good" ? "text-emerald-700" : tone === "bad" ? "text-red-600" : ""}`}
          style={{ fontSize: `min(var(--stat-max), ${fit})` }}
        >
          {text}
        </p>
      </div>
    </div>
  );
}

function Breakdown({ title, rows, byTitle }: { title: string; rows: [string, number][]; byTitle: Record<string, number> }) {
  const entries = Object.entries(byTitle).sort((a, b) => b[1] - a[1]);
  return (
    <div>
      <p className="mb-1 font-bold">{title}</p>
      {rows.map(([k, v]) => (
        <p key={k} className="flex justify-between text-muted">
          <span>{k}</span>
          <span className="tabular-nums">{yen(v)}</span>
        </p>
      ))}
      <div className="mt-2 border-t border-black/5 pt-2">
        {entries.length === 0 && <p className="text-muted">なし</p>}
        {entries.map(([k, v]) => (
          <p key={k} className="flex justify-between">
            <span>{k}</span>
            <span className="tabular-nums font-semibold">{yen(v)}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-4" aria-label="読み込み中">
      <div className="grid grid-cols-3 gap-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="card h-20 animate-pulse" />
        ))}
      </div>
      <div className="card h-64 animate-pulse" />
      <div className="card h-64 animate-pulse" />
    </div>
  );
}
