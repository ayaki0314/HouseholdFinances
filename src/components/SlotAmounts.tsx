"use client";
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
}: {
  dates: string[];
  amounts: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  return (
    <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl bg-black/[0.03] p-2">
      {dates.map((d) => (
        <label key={d} className="flex items-center gap-2">
          <span className="w-24 shrink-0 text-xs tabular-nums text-muted">{slotLabel(d)}</span>
          <input
            className="input tabular-nums"
            inputMode="decimal"
            placeholder="金額（空欄なら枠だけ）"
            aria-label={`${slotLabel(d)}の金額`}
            value={amounts[d] ?? ""}
            onChange={(e) => onChange({ ...amounts, [d]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
