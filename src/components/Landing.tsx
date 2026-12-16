"use client";
import { motion } from "framer-motion";
import { Message } from "./Message";

const coins = Array.from({ length: 10 }, (_, i) => ({
  left: `${(i * 37) % 100}%`,
  delay: i * 0.6,
  size: 18 + ((i * 13) % 22),
  duration: 9 + (i % 4) * 2,
}));

/** ログイン前の HOME：動く背景＋ Google ログインボタン＋説明（説明文は後から差し替え） */
export function Landing({ error }: { error?: string | null }) {
  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden px-6 py-16">
      {/* ゆっくり動くグラデーションの光 */}
      <motion.div
        className="pointer-events-none absolute -left-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-indigo-400/30 blur-3xl"
        animate={{ x: [0, 80, 0], y: [0, 60, 0] }}
        transition={{ duration: 16, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="pointer-events-none absolute -bottom-40 -right-24 h-[30rem] w-[30rem] rounded-full bg-pink-300/30 blur-3xl"
        animate={{ x: [0, -70, 0], y: [0, -50, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
      />
      <motion.div
        className="pointer-events-none absolute left-1/2 top-1/3 h-72 w-72 rounded-full bg-emerald-300/25 blur-3xl"
        animate={{ scale: [1, 1.25, 1] }}
        transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
      />
      {/* 浮かぶコイン */}
      {coins.map((c, i) => (
        <motion.span
          key={i}
          aria-hidden
          className="pointer-events-none absolute bottom-[-60px] select-none"
          style={{ left: c.left, fontSize: c.size }}
          animate={{ y: [0, -900], rotate: [0, 360], opacity: [0, 0.8, 0] }}
          transition={{ duration: c.duration, delay: c.delay, repeat: Infinity, ease: "linear" }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.png" alt="" width={c.size * 1.6} height={c.size * 1.6} />
        </motion.span>
      ))}

      <motion.div
        className="card relative z-10 w-full max-w-md p-8 text-center"
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: "easeOut" }}
      >
        <motion.div className="mx-auto mb-5 h-20 w-20" animate={{ rotate: [0, -6, 6, 0] }} transition={{ duration: 4, repeat: Infinity }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon.png" alt="HouseholdFinances" width={80} height={80} className="h-20 w-20 drop-shadow-lg" />
        </motion.div>
        <h1 className="text-2xl font-extrabold tracking-tight">HouseholdFinances</h1>
        <p className="mt-1 text-sm text-muted">Google スプレッドシートと LINE でつける家計簿</p>

        <section className="mt-6 space-y-3 rounded-2xl bg-black/[0.03] p-4 text-left text-sm leading-relaxed text-muted" aria-label="説明">
          <p>当家計簿アプリはデータをDBに保存せず、お客様のGoogleドライブにのみデータを保持します。</p>
          <p>LINE連携をするとLINE上のやり取りでデータを保存することができ、再度Webでログインした際にデータが追加されます。</p>
          <p>ログイン中のみGoogleドライブとスプレッドシートのアクセス権を一時的に頂きログアウト後に解放します。</p>
          <p>
            機能として支出と定期の支出(家賃など)を入れることができ、DBには金額は保存せず内容だけ保存し、定期で設定した期限が終了する前にLINEで定期の一覧を通知します。変更がある場合はログイン後に操作できます。
          </p>
        </section>

        {error && <Message text="ログインに失敗しました。もう一度お試しください。" tone="error" className="mt-4" />}

        <motion.a
          href="/api/auth/login"
          className="mt-6 inline-flex w-full items-center justify-center gap-3 rounded-full bg-white px-5 py-3 text-sm font-semibold text-gray-800 shadow ring-1 ring-black/10 transition hover:shadow-md"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
        >
          <GoogleIcon />
          Google でログイン
        </motion.a>
        <p className="mt-3 text-xs text-muted">ログアウトボタンを押すまでログインは続きます。ログアウトすると Google への権限は完全に削除されます。</p>
      </motion.div>
    </main>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
