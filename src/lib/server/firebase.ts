import "server-only";
import { cert, getApps, initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

/**
 * Firestore（サーバー側だけで使う）。
 * FIREBASE_SERVICE_ACCOUNT_JSON があればそれを、無ければ実行環境の既定の認証情報を使う
 * （Vercel では必ず FIREBASE_SERVICE_ACCOUNT_JSON を設定する）。
 */
function app() {
  if (getApps().length) return getApps()[0];
  const json = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  return initializeApp({
    credential: json ? cert(JSON.parse(json)) : applicationDefault(),
    projectId: process.env.FIREBASE_PROJECT_ID,
  });
}

let configured = false;
export function db() {
  const fs = getFirestore(app());
  if (!configured) {
    // undefined の項目は無視して保存する（任意項目を渡してもエラーにならないように）
    fs.settings({ ignoreUndefinedProperties: true });
    configured = true;
  }
  return fs;
}

export const COL = {
  /** ユーザー（ドキュメント ID はメールアドレスの小文字） */
  users: "users",
  /** 共有待ち */
  pendingShares: "pendingShares",
  /** 共通の勘定科目 */
  accountTitles: "accountTitles",
  /** ユーザー毎の勘定科目（そのユーザー自身の共通勘定科目） */
  userAccountTitles: "userAccountTitles",
  /** スプレッドシート別の勘定科目（シートに紐づく。共有相手とも共有される） */
  spreadsheetAccountTitles: "spreadsheetAccountTitles",
  /** 定期支出 */
  recurringExpenses: "recurringExpenses",
  /** LINE から届いて、まだシートに反映していない入力 */
  pendingEntries: "pendingEntries",
  /** LINE から届いて、まだシートに反映していない定期（金額はシートに書くまでの間だけここに置く） */
  pendingRecurring: "pendingRecurring",
  /** 通知用の最小限の記録（日付・勘定科目・金額） */
  ledger: "ledger",
} as const;
