"use client";

import { Message } from "./Message";

const formulaHint = (v: string) => (/[+\-*/×]/.test(v.replace(/^-/, "")) ? "式として保存します" : "");

/** 入力欄の下に出すエラー。× で消せる */
export function Err({ text }: { text: string | null }) {
  return <Message text={text} tone="error" />;
}

export function AmountInput({
  value,
  onChange,
  label = "金額",
  required = true,
  placeholder = "0",
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted">{label}</span>
      <input className="input tabular-nums" inputMode="decimal" placeholder={placeholder} required={required} value={value} onChange={(e) => onChange(e.target.value)} />
      <span className="text-[10px] text-indigo-600">{formulaHint(value)}</span>
    </label>
  );
}

export function TitleSelect({ titles, value, onChange }: { titles: string[]; value: string; onChange: (v: string) => void }) {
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

/** 日付の入力。その年（スプレッドシートの年）の日付だけ選べる。範囲外の年を打ち込んでも、年の端に戻す */
export function DateInput({ value, onChange, year, label = "日付" }: { value: string; onChange: (v: string) => void; year: number; label?: string }) {
  const min = `${year}-01-01`;
  const max = `${year}-12-31`;
  function change(v: string) {
    // 年を打ち込んでいる途中（4桁になる前の年）は、そのまま通す
    if (v && Number(v.slice(0, 4)) >= 1000) {
      if (v < min) return onChange(min);
      if (v > max) return onChange(max);
    }
    onChange(v);
  }
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted">{label}</span>
      <input className="input" type="date" required min={min} max={max} value={value} onChange={(e) => change(e.target.value)} />
      <span className="text-[10px] text-muted">{year}年の日付だけ選べます</span>
    </label>
  );
}

export function Seg<T extends string>({ value, onChange, options, disabled }: { value: T; onChange: (v: T) => void; options: [T, string][]; disabled?: boolean }) {
  return (
    <div className="grid gap-1 rounded-full bg-black/5 p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          onClick={() => onChange(v)}
          className={`rounded-full px-2 py-1.5 text-xs font-semibold transition ${value === v ? "bg-white shadow text-indigo-700" : "text-muted"} ${disabled ? "cursor-default opacity-60" : ""}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
