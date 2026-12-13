"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import type { EntryWithValues } from "@/lib/client/types";
import { WEEKDAYS, scheduleLabel, type RecurringItem, type Timing } from "@/lib/recurring";
import { Modal } from "./Modal";

const AMOUNT_FIELDS = [
  ["expense", "支出"],
  ["expenseFixed", "支出（定期）"],
  ["incomeTemp", "収入（臨時）"],
  ["incomeFixed", "収入（定期）"],
] as const;
type AmountKey = (typeof AMOUNT_FIELDS)[number][0];

const show = (v: string) => (v === "0" ? "" : v.replace(/^=/, ""));
const formulaHint = (v: string) => (/[+\-*/×]/.test(v.replace(/^-/, "")) ? "式として保存します" : "");
const pad = (n: number) => String(n).padStart(2, "0");

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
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
  ["bulk", "一括入力"],
];

function defaultDate(year: number, month: number) {
  const now = new Date();
  const d = now.getFullYear() === year && now.getMonth() + 1 === month ? now.getDate() : 1;
  return `${year}-${pad(month)}-${pad(d)}`;
}

/** 収支の追加（支出・収入・定期・一括）と、既存の行の編集・削除 */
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

function Err({ text }: { text: string | null }) {
  return text ? <p className="text-red-600">{text}</p> : null;
}

function AmountInput({ value, onChange, label = "金額" }: { value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted">{label}</span>
      <input className="input tabular-nums" inputMode="decimal" placeholder="0" required value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="text-[10px] text-indigo-600">{formulaHint(value)}</span>
    </label>
  );
}

function TitleSelect({ titles, value, onChange }: { titles: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted">勘定科目</span>
      <select className="input" required value={value} onChange={(e) => onChange(e.target.value)}>
        {!titles.includes(value) && value && <option value={value}>{value}</option>}
        {titles.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
    </label>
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
        <RecurringForm spreadsheetId={spreadsheetId} year={year} month={month} titles={titles} onSaved={onSaved} onClose={onClose} />
      ) : (
        <SimpleForm key={mode} mode={mode} spreadsheetId={spreadsheetId} year={year} month={month} titles={titles} onSaved={onSaved} onClose={onClose} />
      )}
    </div>
  );
}

type Done = { onSaved: () => void; onClose: () => void };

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

function DateInput({ value, onChange, year, label = "日付" }: { value: string; onChange: (v: string) => void; year: number; label?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted">{label}</span>
      <input className="input" type="date" required min={`${year}-01-01`} max={`${year}-12-31`} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// ---------- 定期 ----------
const TIMINGS: [Timing, string][] = [
  ["start", "月初（1日）"],
  ["mid", "月中（15日）"],
  ["end", "月末"],
];

function RecurringForm({
  spreadsheetId,
  year,
  month,
  titles,
  onSaved,
  onClose,
}: Done & { spreadsheetId: string; year: number; month: number; titles: string[] }) {
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [cycle, setCycle] = useState<"monthly" | "weekly">("monthly");
  const [startDate, setStartDate] = useState(defaultDate(year, month));
  const [endMonth, setEndMonth] = useState(`${year}-12`);
  const [everyMonths, setEveryMonths] = useState(1);
  const [timings, setTimings] = useState<Timing[]>(["end"]);
  const [everyWeeks, setEveryWeeks] = useState(1);
  const [weekday, setWeekday] = useState(1);
  const [accountTitle, setAccountTitle] = useState(titles[0] ?? "");
  const [content, setContent] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<RecurringItem[]>([]);

  const loadItems = () =>
    api<{ items?: RecurringItem[] }>("/api/recurring")
      .then((r) => setItems(r.items ?? []))
      .catch(() => undefined);
  useEffect(() => {
    loadItems();
  }, []);

  const toggle = (t: Timing) => setTimings((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const schedule =
        cycle === "monthly"
          ? { type: "monthly", everyMonths, timings, startDate, endMonth }
          : { type: "weekly", everyWeeks, weekday, startDate, endMonth };
      await api(`/api/sheets/${spreadsheetId}/entries`, {
        method: "POST",
        body: { mode: "recurring", recurring: { kind, content, accountTitle: kind === "expense" ? accountTitle : undefined, amount: amount.trim(), schedule } },
      });
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(id: string) {
    try {
      await api("/api/recurring", { method: "DELETE", body: { id } });
      loadItems();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="space-y-3">
      <form onSubmit={save} className="space-y-3">
        <Seg value={kind} onChange={setKind} options={[["expense", "支出"], ["income", "収入"]]} />
        {kind === "expense" && <TitleSelect titles={titles} value={accountTitle} onChange={setAccountTitle} />}
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-muted">内容</span>
          <input className="input" required placeholder={kind === "income" ? "例：給与" : "例：家賃"} value={content} onChange={(e) => setContent(e.target.value)} />
        </label>
        <AmountInput value={amount} onChange={setAmount} />

        <Seg value={cycle} onChange={setCycle} options={[["monthly", "月毎"], ["weekly", "週毎"]]} />
        {cycle === "monthly" ? (
          <>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted">何ヶ月毎か（1〜36）</span>
              <select className="input" value={everyMonths} onChange={(e) => setEveryMonths(Number(e.target.value))}>
                {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "毎月" : `${n}ヶ月毎`}
                  </option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend className="mb-1 text-xs font-semibold text-muted">いつ入れるか（複数選べます）</legend>
              <div className="flex flex-wrap gap-3">
                {TIMINGS.map(([t, label]) => (
                  <label key={t} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={timings.includes(t)} onChange={() => toggle(t)} />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted">何週間毎か（1〜4）</span>
              <select className="input" value={everyWeeks} onChange={(e) => setEveryWeeks(Number(e.target.value))}>
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}週間毎
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted">曜日</span>
              <select className="input" value={weekday} onChange={(e) => setWeekday(Number(e.target.value))}>
                {WEEKDAYS.map((w, i) => (
                  <option key={w} value={i}>
                    {w}曜日
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <DateInput label="開始日" value={startDate} onChange={setStartDate} year={year} />
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted">終了の月（必須）</span>
            <input className="input" type="month" required value={endMonth} min={startDate.slice(0, 7)} onChange={(e) => setEndMonth(e.target.value)} />
          </label>
        </div>
        <p className="text-[11px] text-muted">
          {kind === "income" ? "「収入（定期）」" : "「支出（定期）」"}に、{year}年の範囲で終了の月まで金額つきで入ります。
          Firestore には内容と時期だけを保存し、金額は保存しません。通知にも金額は出ません。
        </p>
        <Err text={error} />
        <button className="btn-primary w-full" disabled={busy || (cycle === "monthly" && !timings.length)}>
          {busy ? "保存中…" : "定期を登録して入れる"}
        </button>
      </form>

      {items.length > 0 && (
        <div className="border-t border-black/5 pt-3">
          <h3 className="mb-1 text-xs font-semibold text-muted">登録中の定期（月末の前日 15:00 に LINE へお知らせ）</h3>
          <ul className="space-y-1">
            {items.map((r) => (
              <li key={r.id} className="flex items-center gap-2 rounded-xl bg-black/[0.03] px-3 py-2 text-xs">
                <span className="min-w-0 flex-1">
                  <b>{r.content}</b>（{r.kind === "income" ? "収入" : `支出・${r.accountTitle}`}）
                  <br />
                  <span className="text-muted">{scheduleLabel(r.schedule)}</span>
                </span>
                <button type="button" className="text-red-600" onClick={() => removeItem(r.id)}>
                  削除
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-muted">ここで削除するとお知らせは止まります。入れ済みの行は、一覧から行を選んで削除してください。</p>
        </div>
      )}
    </div>
  );
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="grid gap-1 rounded-full bg-black/5 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          onClick={() => onChange(v)}
          className={`rounded-full px-2 py-1.5 text-xs font-semibold transition ${value === v ? "bg-white shadow text-indigo-700" : "text-muted"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

// ---------- 一括入力 ----------
function BulkForm({ spreadsheetId, onSaved, onClose }: Done & { spreadsheetId: string }) {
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
      if (r.added) onSaved();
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
        <span className="mb-1 block text-xs font-semibold text-muted">LINE で送るときと同じテキストを貼り付け</span>
        <textarea
          className="input min-h-44 font-mono text-xs"
          placeholder={"1/1\nご飯、食費、1000\nうち、タバコ、趣味費、640\n田町駅と渋谷駅、交通費、209×2\n1月売上、臨時収入、1000"}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <p className="text-[11px] text-muted">1行に1件、「内容、勘定科目、金額」。日付や年の行も使えます。定期はここでは入れられません。</p>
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
        {busy ? "入力中…" : "まとめて入れる"}
      </button>
    </form>
  );
}

// ---------- 編集・削除（既存の行） ----------
function EditBody({ onClose, onSaved, spreadsheetId, year, month, editing, titles }: Props & { editing: EntryWithValues }) {
  const hasIncome = editing.incomeTemp !== "0" || editing.incomeFixed !== "0";
  // 金額が入っている列だけを出す（どれも空なら支出）
  const cols = AMOUNT_FIELDS.filter(([k]) => editing[k] !== "0").map(([k]) => k);
  const shown: AmountKey[] = cols.length ? cols : ["expense"];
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
  const fixed = editing.expenseFixed !== "0" || editing.incomeFixed !== "0";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (shown.every((k) => !amounts[k].trim())) {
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
      <DateInput value={date} onChange={setDate} year={year} />
      {!incomeOnly && <TitleSelect titles={titles} value={accountTitle} onChange={setAccountTitle} />}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-muted">内容</span>
        <input className="input" value={content} onChange={(e) => setContent(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        {shown.map((k) => (
          <AmountInput
            key={k}
            label={AMOUNT_FIELDS.find(([x]) => x === k)![1]}
            value={amounts[k]}
            onChange={(v) => setAmounts({ ...amounts, [k]: v })}
          />
        ))}
      </div>
      {fixed && (
        <p className="text-[11px] text-muted">
          定期の行です。内容を変えると登録中の定期にも反映され、削除すると登録中の定期（Firestore）も一緒に削除され、月末前日のお知らせにも含まれなくなります。
        </p>
      )}
      <Err text={error} />
      <div className="flex gap-2 pt-1">
        <button type="button" className="btn-ghost text-red-600" onClick={remove} disabled={busy}>
          削除
        </button>
        <button className="btn-primary flex-1" disabled={busy}>
          {busy ? "保存中…" : "保存"}
        </button>
      </div>
    </form>
  );
}
