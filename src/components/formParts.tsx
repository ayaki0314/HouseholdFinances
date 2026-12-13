"use client";

const formulaHint = (v: string) => (/[+\-*/×]/.test(v.replace(/^-/, "")) ? "式として保存します" : "");

export function Err({ text }: { text: string | null }) {
  return text ? <p className="text-red-600">{text}</p> : null;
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

export function DateInput({ value, onChange, year, label = "日付" }: { value: string; onChange: (v: string) => void; year: number; label?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted">{label}</span>
      <input className="input" type="date" required min={`${year}-01-01`} max={`${year}-12-31`} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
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
