"use client";
import { useState } from "react";

const TONE = {
  ok: "bg-emerald-50 text-emerald-800",
  error: "bg-red-50 text-red-700",
} as const;

/**
 * 画面に出すメッセージ（完了のお知らせ・エラー）。右端の × を押すと消える。
 * onClose があれば親の状態を消し、無ければこの場で隠す（別のメッセージが来たら、また出す）。
 */
export function Message({ text, tone = "ok", onClose, className = "" }: { text: string | null; tone?: keyof typeof TONE; onClose?: () => void; className?: string }) {
  const [hidden, setHidden] = useState<string | null>(null);
  if (!text || hidden === text) return null;
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-2xl p-3 text-sm ${TONE[tone]} ${className}`}>
      <span className="min-w-0 flex-1 break-words">{text}</span>
      <button
        type="button"
        className="-m-1 shrink-0 rounded-full px-2 py-1 leading-none opacity-70 hover:bg-black/5 hover:opacity-100"
        onClick={() => (onClose ? onClose() : setHidden(text))}
        aria-label="メッセージを閉じる"
      >
        ×
      </button>
    </div>
  );
}
