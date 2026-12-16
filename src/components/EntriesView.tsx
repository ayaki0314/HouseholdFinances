"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api, yen } from "@/lib/client/api";
import type { EntryWithValues, Me, YearData } from "@/lib/client/types";
import { useAccountTitles } from "./AccountTitlesDialog";
import { EntryForm } from "./EntryForm";
import { Footer } from "./Footer";
import { HomeIcon } from "./HomeIcon";
import { Message } from "./Message";

/** 収支入力画面：① 月毎の一覧 → ② 月を選ぶと日別の詳細。行を選ぶと編集・削除、＋で追加 */
export function EntriesView() {
  const sp = useSearchParams();
  const router = useRouter();
  const id = sp.get("id");
  const params = useMemo(() => (id ? { id, year: Number(sp.get("year")) || new Date().getFullYear() } : null), [id, sp]);
  const initialMonth = Number(sp.get("month"));
  const [me, setMe] = useState<Me | null>(null);
  const [data, setData] = useState<YearData | null>(null);
  /** 開いている月の input の行（月を選んだときだけ読む） */
  const [loadedRows, setLoadedRows] = useState<{ month: number; rows: EntryWithValues[] } | null>(null);
  const [month, setMonth] = useState<number | null>(initialMonth >= 1 && initialMonth <= 12 ? initialMonth : null);
  const [editing, setEditing] = useState<EntryWithValues | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { all: titles, reload: reloadTitles } = useAccountTitles(Boolean(me?.loggedIn), id ?? undefined);

  useEffect(() => {
    if (!id) {
      router.replace("/");
      return;
    }
    api<Me>("/api/me").then((r) => (r.loggedIn ? setMe(r) : router.replace("/")));
  }, [id, router]);

  const load = useCallback(() => {
    if (!params) return;
    api<YearData>(`/api/sheets/${params.id}`)
      .then(setData)
      .catch((e) => (e instanceof ApiError && e.status === 401 ? router.replace("/") : setError(e.message)));
  }, [params, router]);
  useEffect(load, [load]);

  const loadRows = useCallback(() => {
    if (!params || !month) return;
    api<{ rows: EntryWithValues[] }>(`/api/sheets/${params.id}?month=${month}`)
      .then((r) => setLoadedRows({ month, rows: r.rows }))
      .catch((e) => (e instanceof ApiError && e.status === 401 ? router.replace("/") : setError(e.message)));
  }, [params, month, router]);
  useEffect(loadRows, [loadRows]);
  // 月を切り替えた直後は、前の月の行を出さない
  const rows = month && loadedRows?.month === month ? loadedRows.rows : null;

  const year = data?.year ?? params?.year ?? new Date().getFullYear();

  /** フッターの「収支追加」：月を開いていなければ今月（その年でなければ 1 月）を開いて、追加の入力を出す */
  const openAdd = useCallback(() => {
    const now = new Date();
    const target = month ?? (year === now.getFullYear() ? now.getMonth() + 1 : 1);
    if (!month) {
      setMonth(target);
      const url = new URL(window.location.href);
      url.searchParams.set("month", String(target));
      window.history.replaceState(null, "", url);
    }
    setEditing(null);
    setFormOpen(true);
  }, [month, year]);

  // /entries?add=1 で来たとき（他の画面のフッターから）は、読み込めたら追加の入力を開く
  const wantAdd = sp.get("add") === "1";
  const addDone = useRef(false);
  useEffect(() => {
    if (!wantAdd || addDone.current || !data) return;
    addDone.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete("add");
    window.history.replaceState(null, "", url);
    openAdd();
  }, [wantAdd, data, openAdd]);

  function selectMonth(m: number | null) {
    setMonth(m);
    const url = new URL(window.location.href);
    if (m) url.searchParams.set("month", String(m));
    else url.searchParams.delete("month");
    window.history.replaceState(null, "", url);
  }

  return (
    <div className="min-h-dvh pb-28">
      <header className="sticky top-0 z-30 border-b border-black/5 bg-background/80 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <HomeIcon spreadsheetId={params?.id} />
          {month && (
            <button className="rounded-full px-2 py-1 text-sm hover:bg-black/5" onClick={() => selectMonth(null)}>
              ‹ 月一覧
            </button>
          )}
          <h1 className="font-bold">
            {year}年{month ? ` ${month}月` : ""} の収支
          </h1>
          {month && (
            <button
              className="btn-primary ml-auto px-4 py-1.5"
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              ＋ 追加
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pt-4">
        <Message text={notice} onClose={() => setNotice(null)} className="mb-3" />
        <Message text={error} tone="error" onClose={() => setError(null)} className="mb-3" />
        {!data || (month && !rows) ? (
          <div className="card h-96 animate-pulse" aria-label="読み込み中" />
        ) : (
          <AnimatePresence mode="wait">
            {month ? (
              <motion.div key={`m${month}`} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
                <MonthDetail
                  rows={rows ?? []}
                  onSelect={(r) => {
                    setEditing(r);
                    setFormOpen(true);
                  }}
                />
              </motion.div>
            ) : (
              <motion.div key="list" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                <MonthList data={data} onSelect={selectMonth} />
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </main>

      {params && month && (
        <EntryForm
          open={formOpen}
          onClose={() => setFormOpen(false)}
          onSaved={(msg) => {
            if (msg) setNotice(msg);
            load();
            loadRows();
            reloadTitles();
          }}
          spreadsheetId={params.id}
          year={year}
          month={month}
          editing={editing}
          titles={titles}
        />
      )}
      <Footer year={year} spreadsheetId={params?.id} spreadsheetName={data?.name} lineLinked={me?.lineLinked} onAdd={openAdd}
        onEntries={() => {
          setFormOpen(false);
          selectMonth(null);
          window.scrollTo({ top: 0 });
        }}
      />
    </div>
  );
}

function MonthList({ data, onSelect }: { data: YearData; onSelect: (m: number) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {data.summaries.map((s) => {
        const titles = Object.entries(s.expenseByTitle).sort((a, b) => b[1] - a[1]);
        return (
          <motion.button
            key={s.month}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.99 }}
            className="card p-4 text-left"
            onClick={() => onSelect(s.month)}
          >
            <div className="mb-2 flex items-baseline justify-between">
              <span className="text-lg font-extrabold">{s.month}月</span>
              <span className="text-xs text-muted">›</span>
            </div>
            <p className="flex justify-between text-sm">
              <span className="text-muted">収入</span>
              <span className="font-bold tabular-nums">{yen(s.incomeTotal)}</span>
            </p>
            <p className="flex justify-between text-sm">
              <span className="text-muted">支出</span>
              <span className="font-bold tabular-nums">{yen(s.expenseTotal)}</span>
            </p>
            {titles.length > 0 && (
              <ul className="mt-2 space-y-0.5 border-t border-black/5 pt-2 text-xs">
                {titles.map(([k, v]) => (
                  <li key={k} className="flex justify-between text-muted">
                    <span>{k}</span>
                    <span className="tabular-nums">{yen(v)}</span>
                  </li>
                ))}
              </ul>
            )}
          </motion.button>
        );
      })}
    </div>
  );
}

function MonthDetail({ rows, onSelect }: { rows: EntryWithValues[]; onSelect: (r: EntryWithValues) => void }) {
  const byDay = useMemo(() => {
    const map = new Map<string, EntryWithValues[]>();
    for (const r of rows) map.set(r.date || "日付なし", [...(map.get(r.date || "日付なし") ?? []), r]);
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  if (!rows.length) {
    return <p className="card p-10 text-center text-sm text-muted">まだ入力がありません。右上の「＋ 追加」から入れてください。</p>;
  }

  const n = (v: number) => (v === 0 ? <span className="text-black/20">0</span> : v.toLocaleString("ja-JP"));
  return (
    <div className="space-y-4">
      {byDay.map(([day, list]) => (
        <section key={day} className="card overflow-hidden">
          <h2 className="bg-black/[0.03] px-4 py-2 text-sm font-bold">
            {day === "日付なし" ? day : `${Number(day.slice(8, 10))}日`}
          </h2>
          {/* スマホ：1 行をカードのように縦に並べる */}
          <ul className="divide-y divide-black/5 sm:hidden">
            {list.map((r) => {
              const income = r.values.incomeTemp + r.values.incomeFixed;
              const expense = r.values.expense + r.values.expenseFixed;
              const fixed = r.values.incomeFixed + r.values.expenseFixed !== 0;
              return (
                <li key={r.no}>
                  <button className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-indigo-50/60" onClick={() => onSelect(r)}>
                    <span className="w-6 text-xs text-muted">{r.no}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{r.content || "（内容なし）"}</span>
                      <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                        {r.accountTitle}
                        {fixed && <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-700">定期</span>}
                      </span>
                    </span>
                    <span className="text-right tabular-nums">
                      {income !== 0 && <span className="block text-sm font-bold text-[#257de0]">+{income.toLocaleString("ja-JP")}</span>}
                      {expense !== 0 && <span className="block text-sm font-bold">−{Math.abs(expense).toLocaleString("ja-JP")}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-xs text-muted">
                <tr className="text-right">
                  <th className="px-3 py-2 text-left font-medium">No</th>
                  <th className="px-3 py-2 font-medium">収入（臨時）</th>
                  <th className="px-3 py-2 font-medium">収入（定期）</th>
                  <th className="px-3 py-2 font-medium">支出</th>
                  <th className="px-3 py-2 font-medium">支出（定期）</th>
                  <th className="px-3 py-2 text-left font-medium">勘定科目</th>
                  <th className="px-3 py-2 text-left font-medium">内容</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr
                    key={r.no}
                    className="cursor-pointer border-t border-black/5 text-right tabular-nums hover:bg-indigo-50/60"
                    onClick={() => onSelect(r)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === "Enter" && onSelect(r)}
                  >
                    <td className="px-3 py-2 text-left text-muted">{r.no}</td>
                    <td className="px-3 py-2">{n(r.values.incomeTemp)}</td>
                    <td className="px-3 py-2">{n(r.values.incomeFixed)}</td>
                    <td className="px-3 py-2">{n(r.values.expense)}</td>
                    <td className="px-3 py-2">{n(r.values.expenseFixed)}</td>
                    <td className="px-3 py-2 text-left">{r.accountTitle}</td>
                    <td className="px-3 py-2 text-left">{r.content}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
