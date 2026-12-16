"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { Message } from "./Message";
import { Modal } from "./Modal";
import { AccountTitlesDialog } from "./AccountTitlesDialog";
import { ExportDialog } from "./ExportDialog";

/** ログイン後に常時表示するフッター：収支入力／収支追加／定期一覧／その他設定（データ共有・LINE連携・勘定科目）／ログアウト */
export function Footer({
  year,
  spreadsheetId,
  spreadsheetName,
  lineLinked,
  onAdd,
  onEntries,
}: {
  year?: number;
  spreadsheetId?: string;
  spreadsheetName?: string;
  lineLinked?: boolean;
  /** 収支入力の画面では、画面を移らずにその場で追加の入力を開く */
  onAdd?: () => void;
  /** 収支入力の画面では、開いている月を閉じて月一覧に戻す */
  onEntries?: () => void;
}) {
  const [dialog, setDialog] = useState<"settings" | "share" | "line" | "titles" | "export" | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    await api("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.replace("/");
  }

  const entriesHref = spreadsheetId ? `/entries?id=${encodeURIComponent(spreadsheetId)}&year=${year ?? ""}` : "/entries";

  const addHref = spreadsheetId ? `/entries?id=${encodeURIComponent(spreadsheetId)}&year=${year ?? ""}&add=1` : "/entries";

  const recurringHref = spreadsheetId ? `/recurring?id=${encodeURIComponent(spreadsheetId)}` : "/recurring";

  return (
    <>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-black/5 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur">
        <div className="mx-auto grid max-w-3xl grid-cols-5 text-[10px] font-semibold text-muted">
          {/* 収支入力：どの画面から押しても月一覧を出す */}
          {onEntries ? <FooterItem onClick={onEntries} icon="✏️" label="収支入力" /> : <FooterItem href={entriesHref} icon="✏️" label="収支入力" />}
          {onAdd ? <FooterItem onClick={onAdd} icon="➕" label="収支追加" /> : <FooterItem href={addHref} icon="➕" label="収支追加" />}
          <FooterItem href={recurringHref} icon="🔁" label="定期一覧" />
          <FooterItem onClick={() => setDialog("settings")} icon="⚙️" label="その他設定" />
          <FooterItem onClick={logout} icon="🚪" label={loggingOut ? "ログアウト中" : "ログアウト"} disabled={loggingOut} />
        </div>
      </nav>
      <Modal open={dialog === "settings"} onClose={() => setDialog(null)} title="その他設定">
        <div className="space-y-2">
          <SettingsItem icon="🤝" label="データ共有" onClick={() => setDialog("share")} />
          <SettingsItem icon="💬" label={lineLinked ? "LINE連携（連携済）" : "LINE連携"} onClick={() => setDialog("line")} />
          <SettingsItem icon="🏷️" label="勘定科目" onClick={() => setDialog("titles")} />
          <SettingsItem icon="📤" label="データ出力" onClick={() => setDialog("export")} />
        </div>
      </Modal>
      <ShareDialog
        open={dialog === "share"}
        onClose={() => setDialog(null)}
        spreadsheetId={spreadsheetId}
        spreadsheetName={spreadsheetName}
      />
      <LineDialog open={dialog === "line"} onClose={() => setDialog(null)} linked={lineLinked} />
      <ExportDialog open={dialog === "export"} onClose={() => setDialog(null)} spreadsheetId={spreadsheetId} spreadsheetName={spreadsheetName} />
      <AccountTitlesDialog open={dialog === "titles"} onClose={() => setDialog(null)} spreadsheetId={spreadsheetId} />
    </>
  );
}

function SettingsItem({ icon, label, onClick }: { icon: string; label: string; onClick: () => void }) {
  return (
    <button className="btn-ghost flex w-full items-center gap-3 !justify-start px-4 py-3 text-left text-sm" onClick={onClick}>
      <span className="text-xl" aria-hidden>
        {icon}
      </span>
      <span className="flex-1">{label}</span>
      <span className="text-muted" aria-hidden>
        ›
      </span>
    </button>
  );
}

function FooterItem({
  href,
  onClick,
  icon,
  label,
  disabled,
}: {
  href?: string;
  onClick?: () => void;
  icon: string;
  label: string;
  disabled?: boolean;
}) {
  const cls = "flex flex-col items-center gap-1 py-3 transition hover:text-indigo-600 disabled:opacity-50";
  const inner = (
    <>
      <span className="text-xl" aria-hidden>
        {icon}
      </span>
      {label}
    </>
  );
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <button className={cls} onClick={onClick} disabled={disabled}>
      {inner}
    </button>
  );
}

interface Sharing {
  isOwner: boolean;
  owner: { email: string; name: string } | null;
  shares: { id: string; email: string; name: string; role: string }[];
}

function ShareDialog({
  open,
  onClose,
  spreadsheetId,
  spreadsheetName,
}: {
  open: boolean;
  onClose: () => void;
  spreadsheetId?: string;
  spreadsheetName?: string;
}) {
  return (
    <Modal open={open} onClose={onClose} title="データ共有">
      {/* 開くたびに作り直して、入力欄と共有状況を初期化する */}
      <ShareBody spreadsheetId={spreadsheetId} spreadsheetName={spreadsheetName} />
    </Modal>
  );
}

function ShareBody({ spreadsheetId, spreadsheetName }: { spreadsheetId?: string; spreadsheetName?: string }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState<Sharing | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = useCallback(() => {
    if (!spreadsheetId) return;
    api<Sharing>(`/api/share?spreadsheetId=${encodeURIComponent(spreadsheetId)}`)
      .then(setSharing)
      .catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [spreadsheetId]);

  useEffect(() => {
    reload();
  }, [reload]);

  const year = /^(\d{4})年/.exec(spreadsheetName ?? "")?.[1];
  const preview = name.trim() ? `${year ?? "◯◯◯◯"}年家計簿_${name.trim().replace(/[(（]共有[)）]\s*$/, "")}(共有)` : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!spreadsheetId) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ partnerRegistered: boolean; lineNotified: boolean }>("/api/share", {
        method: "POST",
        body: { email, name, spreadsheetId },
      });
      setMsg({
        ok: true,
        text: r.lineNotified
          ? "共有しました。相手に LINE で知らせました。"
          : r.partnerRegistered
            ? "共有しました。相手が次にログインしたときに家計簿フォルダへ追加されます。"
            : "共有しました。相手がこのアプリに初めてログインしたときに家計簿フォルダへ追加されます。",
      });
      setEmail("");
      setName("");
      reload();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function unshare(permissionId: string, who: string) {
    if (!spreadsheetId || !window.confirm(`${who} との共有を解除しますか？`)) return;
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/share", { method: "DELETE", body: { spreadsheetId, permissionId } });
      setMsg({ ok: true, text: `${who} との共有を解除しました。` });
      reload();
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const shared = sharing ? (sharing.isOwner ? sharing.shares.length > 0 : true) : null;

  return (
    <>
      <p className="mb-3 text-sm text-muted">「{spreadsheetName ?? "家計簿"}」</p>

      {/* 共有の状況 */}
      {sharing && (
        <div className="mb-4 rounded-2xl bg-black/[0.03] p-3 text-sm">
          <p className="mb-2 flex items-center gap-2 font-bold">
            <span className={`h-2 w-2 rounded-full ${shared ? "bg-emerald-500" : "bg-gray-300"}`} aria-hidden />
            {sharing.isOwner ? (shared ? `共有中（${sharing.shares.length}人）` : "共有していません") : "共有されたスプレッドシート"}
          </p>
          {!sharing.isOwner && sharing.owner && (
            <p className="text-xs text-muted">
              持ち主：{sharing.owner.name || sharing.owner.email}（{sharing.owner.email}）。共有の追加と解除は持ち主だけができます。
            </p>
          )}
          {sharing.isOwner && (
            <ul className="space-y-1.5">
              {sharing.shares.map((s) => (
                <li key={s.id} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{s.name || s.email}</span>
                    {s.name && <span className="block truncate text-xs text-muted">{s.email}</span>}
                  </span>
                  <button className="btn-ghost px-3 py-1.5 text-xs text-red-600" disabled={busy} onClick={() => unshare(s.id, s.name || s.email)}>
                    共有解除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(!sharing || sharing.isOwner) && (
        <form onSubmit={submit} className="space-y-3">
          <input
            className="input"
            type="email"
            required
            placeholder="共有したい相手のメールアドレス"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-label="共有したい相手のメールアドレス"
          />
          <div>
            <input
              className="input"
              placeholder="スプレッドシート名に入れる文言（任意。例：山田家）"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              aria-label="スプレッドシート名に入れる文言"
            />
            <p className="mt-1 text-[11px] text-muted">
              {preview ? <>名前が「{preview}」に変わります（自分にも相手にも同じ名前で表示されます）。</> : "空のままなら、名前は変えずに共有します。"}
            </p>
          </div>
          <button className="btn-primary w-full" disabled={busy || !spreadsheetId}>
            {busy ? "処理中…" : "共有する"}
          </button>
        </form>
      )}
      {msg && <Message text={msg.text} tone={msg.ok ? "ok" : "error"} onClose={() => setMsg(null)} className="mt-3" />}
    </>
  );
}

function LineDialog({ open, onClose, linked }: { open: boolean; onClose: () => void; linked?: boolean }) {
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function issue() {
    setError(null);
    try {
      setCode((await api<{ code: string }>("/api/line/link-code", { method: "POST" })).code);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="LINE連携">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-muted">
        <li>LINE で公式アカウント「HouseholdFinances」を友だち追加します。</li>
        <li>下のボタンで連携コードを発行します（10分有効）。</li>
        <li>LINE で「連携 コード」と送ります。</li>
      </ol>
      {linked && <p className="mt-3 text-sm text-emerald-700">このアカウントは LINE と連携済みです。再連携もできます。</p>}
      <button className="btn-primary mt-4 w-full" onClick={issue}>
        連携コードを発行
      </button>
      {code && (
        <div className="mt-4 rounded-2xl bg-indigo-50 p-4 text-center">
          <p className="text-xs text-muted">LINE で次のように送ってください</p>
          <p className="mt-1 select-all text-2xl font-bold tracking-widest text-indigo-700">連携 {code}</p>
        </div>
      )}
      <Message text={error} tone="error" onClose={() => setError(null)} className="mt-3" />
    </Modal>
  );
}
