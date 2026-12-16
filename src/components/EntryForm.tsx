"use client";
import { useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client/api";
import type { EntryWithValues } from "@/lib/client/types";
import Link from "next/link";
import { AmountInput, DateInput, Err, Seg, TitleSelect } from "./formParts";
import { BulkSet, SlotAmounts, WeekdayAmounts } from "./SlotAmounts";
import { weekdayOfDate } from "@/lib/recurring";
import { TEXT_EXAMPLE, TEXT_RULES } from "@/lib/textGuide";
import { Modal } from "./Modal";
import { ScheduleFields, defaultScheduleForm, previewDates, previewText, toSchedule } from "./ScheduleFields";

const AMOUNT_FIELDS = [
  ["expense", "支出"],
  ["expenseFixed", "支出（定期）"],
  ["incomeTemp", "収入（臨時）"],
  ["incomeFixed", "収入（定期）"],
] as const;
type AmountKey = (typeof AMOUNT_FIELDS)[number][0];

const show = (v: string) => (v === "0" ? "" : v.replace(/^=/, ""));
const pad = (n: number) => String(n).padStart(2, "0");

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: (notice?: string) => void;
  spreadsheetId: string;
  year: number;
  month: number;
  editing: EntryWithValues | null;
  titles: string[];
}

type Mode = "expense" | "income" | "recurring" | "bulk";
const MODES: [Mode, string][] = [
  ["expense", "支出"],
  ["income", "収入"],
  ["recurring", "定期"],
  ["bulk", "テキスト入力"],
];

function defaultDate(year: number, month: number) {
  const now = new Date();
  const d = now.getFullYear() === year && now.getMonth() + 1 === month ? now.getDate() : 1;
  return `${year}-${pad(month)}-${pad(d)}`;
}

/** 収支の追加（支出・収入・定期・テキスト入力）と、既存の行の編集・削除 */
export function EntryForm(props: Props) {
  const { open, onClose, editing } = props;
  return (
    <Modal open={open} onClose={onClose} title={editing ? `No.${editing.no} を編集` : "収支を追加"}>
      {/* 開くたびに作り直して、入力欄を初期化する */}
      <div key={`${editing?.no ?? "new"}-${props.month}-${props.titles.length}`}>
        {editing ? <EditBody {...props} editing={editing} /> : <AddBody {...props} />}
      </div>
    </Modal>
  );
}

// ---------- 追加 ----------
function AddBody({ onClose, onSaved, spreadsheetId, year, month, titles }: Props) {
  const [mode, setMode] = useState<Mode>("expense");
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-4 gap-1 rounded-full bg-black/5 p-1" role="tablist">
        {MODES.map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={`rounded-full px-2 py-1.5 text-xs font-semibold transition ${mode === m ? "bg-white shadow text-indigo-700" : "text-muted"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "bulk" ? (
        <BulkForm spreadsheetId={spreadsheetId} onSaved={onSaved} onClose={onClose} />
      ) : mode === "recurring" ? (
        <RecurringForm spreadsheetId={spreadsheetId} year={year} titles={titles} onSaved={onSaved} onClose={onClose} />
      ) : (
        <SimpleForm key={mode} mode={mode} spreadsheetId={spreadsheetId} year={year} month={month} titles={titles} onSaved={onSaved} onClose={onClose} />
      )}
    </div>
  );
}

type Done = { onSaved: (notice?: string) => void; onClose: () => void };

/** 支出・収入：収入は勘定科目なし（内容と金額だけ） */
function SimpleForm({
  mode,
  spreadsheetId,
  year,
  month,
  titles,
  onSaved,
  onClose,
}: Done & { mode: "expense" | "income"; spreadsheetId: string; year: number; month: number; titles: string[] }) {
  const [date, setDate] = useState(defaultDate(year, month));
  const [accountTitle, setAccountTitle] = useState(titles[0] ?? "");
  const [content, setContent] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/sheets/${spreadsheetId}/entries`, {
        method: "POST",
        body: { mode, entry: { date, accountTitle: mode === "expense" ? accountTitle : undefined, content, amount: amount.trim() } },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <DateInput value={date} onChange={setDate} year={year} />
      {mode === "expense" && <TitleSelect titles={titles} value={accountTitle} onChange={setAccountTitle} />}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-muted">内容</span>
        <input className="input" placeholder={mode === "income" ? "例：1月売上" : "例：ランチ"} value={content} onChange={(e) => setContent(e.target.value)} />
      </label>
      <AmountInput value={amount} onChange={setAmount} />
      <p className="text-[11px] text-muted">
        {mode === "income" ? "スプレッドシートの「収入（臨時）」に入ります。" : "スプレッドシートの「支出」に入ります。"}
        金額は「1000」「-500」「209*2」「1000-640」のように式でも入れられます。
      </p>
      <Err text={error} />
      <button className="btn-primary w-full" disabled={busy}>
        {busy ? "保存中…" : "保存"}
      </button>
    </form>
  );
}

// ---------- 定期 ----------
export function RecurringForm({
  spreadsheetId,
  year,
  titles,
  onSaved,
  onClose,
}: Done & { spreadsheetId: string; year: number; titles: string[] }) {
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [schedule, setSchedule] = useState(() => defaultScheduleForm(`${year}-01`, year));
  const [accountTitle, setAccountTitle] = useState(titles[0] ?? "");
  const [content, setContent] = useState("");
  /** 月毎：日付ごとの金額（空欄は、金額を入れていない枠） */
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  /** 週毎：選択した曜日ごとの金額（空欄は、金額を入れていない枠） */
  const [weekdayAmounts, setWeekdayAmounts] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dates = previewDates(schedule, year);
  const weekly = schedule.cycle === "weekly";
  /** その日付に入れる金額（週毎は、その日付の曜日の金額） */
  const amountOf = (d: string) => ((weekly ? weekdayAmounts[weekdayOfDate(d)] : amounts[d]) ?? "").trim();
  /** 一括セット：下の金額欄（月毎は日付ごと、週毎は曜日ごと）に全部同じ金額を入れる */
  const bulkSet = (v: string) =>
    weekly
      ? setWeekdayAmounts(Object.fromEntries(schedule.weekdays.map((w) => [w, v])))
      : setAmounts(Object.fromEntries((dates ?? []).map((d) => [d, v])));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ added: number; first: string; last: string }>(`/api/sheets/${spreadsheetId}/entries`, {
        method: "POST",
        body: {
          mode: "recurring",
          recurring: {
            kind,
            content,
            accountTitle: kind === "expense" ? accountTitle : undefined,
            amounts: Object.fromEntries((dates ?? []).map((d) => [d, amountOf(d)])),
            schedule: toSchedule(schedule),
          },
        },
      });
      onSaved(`定期「${content}」を登録し、${r.added}回分の枠を入れました（${r.first.slice(5).replace("-", "/")}〜${r.last.slice(5).replace("-", "/")}）。`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <Seg value={kind} onChange={setKind} options={[["expense", "支出"], ["income", "収入"]]} />
      {kind === "expense" && <TitleSelect titles={titles} value={accountTitle} onChange={setAccountTitle} />}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-muted">内容</span>
        <input className="input" required placeholder={kind === "income" ? "例：給与" : "例：家賃"} value={content} onChange={(e) => setContent(e.target.value)} />
      </label>
      <ScheduleFields value={schedule} onChange={setSchedule} year={year} />
      <p className={`rounded-xl p-2 text-xs ${dates && dates.length ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>{previewText(dates, year)}</p>
      {dates && dates.length > 0 && (
        <div className="space-y-1.5">
          {weekly ? (
            <p className="text-xs font-semibold text-muted">選択した曜日ごとの金額（空欄なら枠だけ取って、あとで編集で入れられます）</p>
          ) : (
            <p className="text-xs font-semibold text-muted">日付ごとの金額（月ごとに違うときは、ここで入れます。空欄なら枠だけ取って、あとで編集で入れられます）</p>
          )}
          <BulkSet onSet={bulkSet} />
          {weekly ? (
            <WeekdayAmounts weekdays={schedule.weekdays} amounts={weekdayAmounts} onChange={setWeekdayAmounts} />
          ) : (
            <SlotAmounts dates={dates} amounts={amounts} onChange={setAmounts} />
          )}
        </div>
      )}
      <p className="text-[11px] text-muted">
        {kind === "income" ? "「収入（定期）」" : "「支出（定期）」"}はスプレッドシートの年の範囲で設定できます。
        <br />
        上記で入力した金額を最初に全部入れます。
        <br />
        データベースには内容と時期だけを保存し、金額は保存せず、通知にも金額は出ません。
        <br />
        登録した定期の確認・編集・停止・削除は <Link href="/recurring" className="underline">定期一覧</Link> から行えます。
      </p>
      <Err text={error} />
      <button className="btn-primary w-full" disabled={busy || !dates?.length}>
        {busy ? "保存中…" : "定期を登録して入れる"}
      </button>
    </form>
  );
}

// ---------- テキスト入力 ----------
export function BulkForm({ spreadsheetId, onSaved, onClose }: Done & { spreadsheetId: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ added: number; errors: { line: string; reason: string }[] } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ added: number; errors: { line: string; reason: string }[] }>(`/api/sheets/${spreadsheetId}/entries`, {
        method: "POST",
        body: { mode: "bulk", text },
      });
      if (r.added) onSaved(`${r.added}件を入れました。`);
      if (!r.errors.length) onClose();
      else setResult(r);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-muted">LINE と同様に書けます</span>
        <textarea className="input min-h-44 font-mono text-xs" placeholder={TEXT_EXAMPLE} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <details className="text-[11px] text-muted">
        <summary className="cursor-pointer">書き方</summary>
        <pre className="mt-1 whitespace-pre-wrap rounded-xl bg-black/[0.03] p-2">{TEXT_RULES}</pre>
        <p className="mt-1">例）</p>
        <pre className="whitespace-pre-wrap rounded-xl bg-black/[0.03] p-2">{TEXT_EXAMPLE}</pre>
        <p className="mt-1">定期は、金額がどの日付も同じ形で入ります。月ごとに違う金額は、定期一覧の「編集」で直せます。</p>
      </details>
      <Err text={error} />
      {result && (
        <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
          <p className="font-semibold">{result.added}件を入れました。入らなかった行：</p>
          <ul className="mt-1 list-disc pl-4">
            {result.errors.map((er, i) => (
              <li key={i}>
                {er.line} → {er.reason}
              </li>
            ))}
          </ul>
          <button type="button" className="mt-2 underline" onClick={onClose}>
            閉じる
          </button>
        </div>
      )}
      <button className="btn-primary w-full" disabled={busy || !text.trim()}>
        {busy ? "入力中…" : "入れる"}
      </button>
    </form>
  );
}

// ---------- 編集・削除（既存の行） ----------
function EditBody({ onClose, onSaved, spreadsheetId, year, month, editing, titles }: Props & { editing: EntryWithValues }) {
  const hasIncome = editing.incomeTemp !== "0" || editing.incomeFixed !== "0";
  /** 登録中の定期で作られた行：金額だけ変えられる（削除もできる） */
  const recurringKind = editing.recurringKind;
  // 金額が入っている列だけを出す（どれも空なら支出）。定期の行は、その定期の列だけ
  const cols = AMOUNT_FIELDS.filter(([k]) => editing[k] !== "0").map(([k]) => k);
  const shown: AmountKey[] = recurringKind ? [recurringKind === "income" ? "incomeFixed" : "expenseFixed"] : cols.length ? cols : ["expense"];
  const incomeOnly = hasIncome && editing.expense === "0" && editing.expenseFixed === "0";

  const [date, setDate] = useState(editing.date || `${year}-${pad(month)}-01`);
  const [accountTitle, setAccountTitle] = useState(editing.accountTitle);
  const [content, setContent] = useState(editing.content);
  const [amounts, setAmounts] = useState<Record<AmountKey, string>>({
    expense: show(editing.expense),
    expenseFixed: show(editing.expenseFixed),
    incomeTemp: show(editing.incomeTemp),
    incomeFixed: show(editing.incomeFixed),
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fixed = Boolean(recurringKind) || editing.expenseFixed !== "0" || editing.incomeFixed !== "0";
  /** 削除の確認のポップアップ */
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // 定期の行は、空欄なら金額 0 の枠になる
    if (!recurringKind && shown.every((k) => !amounts[k].trim())) {
      setError("金額を入れてください");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const entry = {
        date,
        accountTitle,
        content: content.trim(),
        expense: amounts.expense.trim() || "0",
        expenseFixed: amounts.expenseFixed.trim() || "0",
        incomeTemp: amounts.incomeTemp.trim() || "0",
        incomeFixed: amounts.incomeFixed.trim() || "0",
      };
      await api(`/api/sheets/${spreadsheetId}/entries`, { method: "PATCH", body: { month, no: editing.no, entry } });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setConfirmRemove(false);
    setBusy(true);
    try {
      await api(`/api/sheets/${spreadsheetId}/entries`, { method: "DELETE", body: { month, no: editing.no } });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 text-sm">
      {recurringKind ? (
        // 定期の行：日付・勘定科目・内容は変えられない（表示だけ）
        <dl className="grid grid-cols-[5rem_1fr] gap-x-2 gap-y-1 rounded-xl bg-black/[0.03] p-3 text-xs">
          <dt className="font-semibold text-muted">日付</dt>
          <dd>{editing.date ? editing.date.slice(5).replace("-", "/") : "—"}</dd>
          {recurringKind === "expense" && (
            <>
              <dt className="font-semibold text-muted">勘定科目</dt>
              <dd>{editing.accountTitle}</dd>
            </>
          )}
          <dt className="font-semibold text-muted">内容</dt>
          <dd>{editing.content}</dd>
        </dl>
      ) : (
        <>
          <DateInput value={date} onChange={setDate} year={year} />
          {!incomeOnly && <TitleSelect titles={titles} value={accountTitle} onChange={setAccountTitle} />}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">内容</span>
            <input className="input" value={content} onChange={(e) => setContent(e.target.value)} />
          </label>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        {shown.map((k) => (
          <AmountInput
            key={k}
            label={AMOUNT_FIELDS.find(([x]) => x === k)![1]}
            value={amounts[k]}
            required={!recurringKind}
            onChange={(v) => setAmounts({ ...amounts, [k]: v })}
          />
        ))}
      </div>
      {fixed && (
        <p className="rounded-xl bg-indigo-50 p-2 text-[11px] text-indigo-900">
          こちらは定期のデータです。登録中の定期のデータは個別で金額の変更と削除の操作ができます。全体の変更などは、<Link href={`/recurring?id=${encodeURIComponent(spreadsheetId)}`} className="font-semibold underline">定期一覧</Link>でできます。
        </p>
      )}
      <Err text={error} />
      <div className="flex gap-2 pt-1">
        <button type="button" className="btn-ghost text-red-600" onClick={() => setConfirmRemove(true)} disabled={busy}>
          削除
        </button>
        <button className="btn-primary flex-1" disabled={busy}>
          {busy ? "保存中…" : "保存"}
        </button>
      </div>
      <ConfirmRemove
        open={confirmRemove}
        no={editing.no}
        content={editing.content}
        recurring={Boolean(recurringKind)}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={remove}
      />
    </form>
  );
}

/** 個別のデータを削除する前の確認（押してすぐ消えないように、ワンクッション置く） */
function ConfirmRemove({
  open,
  no,
  content,
  recurring,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  no: number;
  content: string;
  recurring: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  // 編集の画面の上に重ねて出す（画面全体に出すため body に置く）
  if (typeof document === "undefined") return null;
  return createPortal(
    <Modal open={open} onClose={onCancel} title="データを削除">
      <div className="space-y-3 text-sm">
        <p>
          No.{no}「<b>{content || "（内容なし）"}</b>」を削除しますか？スプレッドシートからこの行が消えます。
        </p>
        {recurring && <p className="text-xs text-muted">定期のデータは、この 1 行だけが消えます（定期一覧には残ります）。</p>}
        <div className="flex gap-2">
          <button type="button" className="btn-ghost flex-1" onClick={onCancel}>
            やめる
          </button>
          <button type="button" className="btn-primary flex-1 !bg-red-600" onClick={onConfirm}>
            削除する
          </button>
        </div>
      </div>
    </Modal>,
    document.body,
  );
}
