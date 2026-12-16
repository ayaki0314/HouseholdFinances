"use client";
import { useState } from "react";
import { WEEKDAYS } from "@/lib/recurring";

/** 「1/31（土）」のような表示 */
export function slotLabel(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return `${m}/${d}（${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}）`;
}

/** 金額の入力欄に出す形（"0" は空欄、式の先頭の「=」は外す） */
export const showAmount = (v: string) => (v === "0" ? "" : v.replace(/^=/, ""));

/**
 * 定期の枠（日付）ごとの金額欄。月ごとに規定の値ではない金額を入れたいときに直す。
 * 空欄の日付は、金額を入れていない枠として行だけ取る（あとから編集で金額を入れられる）。
 */
export function SlotAmounts({
  dates,
  amounts,
  onChange,
  deleted,
}: {
  dates: string[];
  amounts: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
  /** 収支入力で個別に削除した日付（入力できない） */
  deleted?: Set<string>;
}) {
  return (
    <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl bg-black/[0.03] p-2">
      {dates.map((d) => (
        <label key={d} className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs tabular-nums text-muted">{slotLabel(d)}</span>
          <input
            className="input tabular-nums"
            inputMode="decimal"
            placeholder={deleted?.has(d) ? "削除済み" : "金額（空欄なら枠だけ）"}
            aria-label={`${slotLabel(d)}の金額`}
            disabled={deleted?.has(d)}
            value={deleted?.has(d) ? "" : (amounts[d] ?? "")}
            onChange={(e) => onChange({ ...amounts, [d]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}

/** 金額欄の一番上に置く一括セット欄：入力して「一括セット」を押すと、下の金額欄に全部同じ金額が入る */
export function BulkSet({ onSet }: { onSet: (amount: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <div className="flex items-center gap-2">
      <input
        className="input min-w-0 flex-1 tabular-nums"
        inputMode="decimal"
        placeholder="金額を入れて一括セット"
        aria-label="一括セットする金額"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          // Enter で定期の登録が送られないように、一括セットにする
          if (e.key === "Enter") {
            e.preventDefault();
            onSet(value.trim());
          }
        }}
      />
      <button type="button" className="btn-ghost shrink-0 px-4 py-2" onClick={() => onSet(value.trim())}>
        一括セット
      </button>
    </div>
  );
}

/** 週毎の定期：選択した曜日ごとの金額欄。空欄の曜日は、金額を入れていない枠として行だけ取る */
export function WeekdayAmounts({
  weekdays,
  amounts,
  onChange,
  placeholder = "金額（空欄なら枠だけ）",
}: {
  weekdays: number[];
  amounts: Record<number, string>;
  onChange: (next: Record<number, string>) => void;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1.5 rounded-xl bg-black/[0.03] p-2">
      {weekdays.map((w) => (
        <label key={w} className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs text-muted">{WEEKDAYS[w]}曜日</span>
          <input
            className="input tabular-nums"
            inputMode="decimal"
            placeholder={placeholder}
            aria-label={`${WEEKDAYS[w]}曜日の金額`}
            value={amounts[w] ?? ""}
            onChange={(e) => onChange({ ...amounts, [w]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
