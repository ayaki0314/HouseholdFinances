import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { createHash, randomInt } from "node:crypto";
import { COL, db } from "./firebase";
import type { ParsedEntry, ParsedRecurring } from "../lineParser";
import type { RecurringItem, RecurringKind } from "../recurring";

export const emailKey = (email: string) => email.trim().toLowerCase();

// ---------- users ----------
export interface UserDoc {
  email: string;
  name?: string;
  /** 共有待ちフラグ */
  sharePending: boolean;
  /** HouseholdFinances フォルダの ID（同名フォルダと取り違えないため） */
  folderId?: string;
  /** 最後に開いたスプレッドシートの一覧（通知の集計対象） */
  spreadsheetIds?: string[];
  lineUserId?: string;
  linkCode?: string;
  linkCodeExpiresAt?: number;
  /** 一度でもログインしたか（共有相手の仮登録と区別する） */
  registered?: boolean;
}

export async function getUser(email: string): Promise<UserDoc | null> {
  const snap = await db().collection(COL.users).doc(emailKey(email)).get();
  return snap.exists ? (snap.data() as UserDoc) : null;
}

export async function upsertUser(email: string, data: Partial<UserDoc>) {
  await db()
    .collection(COL.users)
    .doc(emailKey(email))
    .set({ email: emailKey(email), ...data, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

export async function findUserByLineId(lineUserId: string): Promise<UserDoc | null> {
  const q = await db().collection(COL.users).where("lineUserId", "==", lineUserId).limit(1).get();
  return q.empty ? null : (q.docs[0].data() as UserDoc);
}

/** LINE 連携コード（6 桁、10 分有効）を発行 */
export async function issueLinkCode(email: string): Promise<string> {
  const code = String(randomInt(100000, 1000000));
  await upsertUser(email, { linkCode: code, linkCodeExpiresAt: Date.now() + 10 * 60_000 });
  return code;
}

export async function linkLineByCode(code: string, lineUserId: string): Promise<UserDoc | null> {
  const q = await db().collection(COL.users).where("linkCode", "==", code).limit(1).get();
  if (q.empty) return null;
  const user = q.docs[0].data() as UserDoc;
  if (!user.linkCodeExpiresAt || user.linkCodeExpiresAt < Date.now()) return null;
  // 同じ LINE が別ユーザーに紐づいていたら外す
  const others = await db().collection(COL.users).where("lineUserId", "==", lineUserId).get();
  await Promise.all(others.docs.map((d) => d.ref.update({ lineUserId: FieldValue.delete() })));
  await q.docs[0].ref.update({ lineUserId, linkCode: FieldValue.delete(), linkCodeExpiresAt: FieldValue.delete() });
  return { ...user, lineUserId };
}

// ---------- pendingShares ----------
export interface PendingShare {
  id: string;
  email: string;
  spreadsheetName: string;
  spreadsheetId: string;
  fromEmail: string;
}

export async function addPendingShare(p: Omit<PendingShare, "id">) {
  await db()
    .collection(COL.pendingShares)
    .add({ ...p, email: emailKey(p.email), createdAt: FieldValue.serverTimestamp() });
  await upsertUser(p.email, { sharePending: true });
}

/** 共有解除：その相手への共有待ちを消す。共有待ちが無くなれば共有待ちフラグも下ろす */
export async function removePendingShare(email: string, spreadsheetId: string) {
  const col = db().collection(COL.pendingShares);
  const q = await col.where("email", "==", emailKey(email)).get();
  const mine = q.docs.filter((d) => d.get("spreadsheetId") === spreadsheetId);
  if (!mine.length) return;
  const batch = db().batch();
  mine.forEach((d) => batch.delete(d.ref));
  if (q.docs.length === mine.length) {
    batch.set(db().collection(COL.users).doc(emailKey(email)), { sharePending: false }, { merge: true });
  }
  await batch.commit();
}

/** 共有を解除した相手の通知対象（スプレッドシート一覧）から、そのスプレッドシートを外す */
export async function removeSheetFromUser(email: string, spreadsheetId: string) {
  const ref = db().collection(COL.users).doc(emailKey(email));
  if ((await ref.get()).exists) await ref.update({ spreadsheetIds: FieldValue.arrayRemove(spreadsheetId) });
}

export async function listPendingShares(email: string): Promise<PendingShare[]> {
  const q = await db().collection(COL.pendingShares).where("email", "==", emailKey(email)).get();
  return q.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PendingShare, "id">) }));
}

export async function completePendingShares(email: string, ids: string[]) {
  const batch = db().batch();
  ids.forEach((id) => batch.delete(db().collection(COL.pendingShares).doc(id)));
  batch.set(db().collection(COL.users).doc(emailKey(email)), { sharePending: false }, { merge: true });
  await batch.commit();
}

// ---------- account titles ----------
export const DEFAULT_ACCOUNT_TITLES = [
  "食費",
  "日用品費",
  "交通費",
  "家賃",
  "水道光熱費",
  "通信費",
  "趣味費",
  "交際費",
  "医療費",
  "衣服費",
  "美容費",
  "教育費",
  "保険",
  "税金",
  "雑費",
  "収入",
  "定期収入",
];

export interface AccountTitles {
  common: string[];
  user: { id: string; name: string }[];
}

export async function getAccountTitles(email: string): Promise<AccountTitles> {
  const [common, mine] = await Promise.all([
    db().collection(COL.accountTitles).get(),
    db().collection(COL.userAccountTitles).where("email", "==", emailKey(email)).get(),
  ]);
  // 共通の勘定科目が空なら初期値を Firestore に入れる（管理者はそのあと自由に追加・編集できる）
  if (common.empty) await seedAccountTitles().catch((e) => console.error("共通の勘定科目の初期化に失敗", e));
  const commonNames = common.empty
    ? DEFAULT_ACCOUNT_TITLES
    : [...common.docs]
        .sort((a, b) => Number(a.get("order") ?? 1e9) - Number(b.get("order") ?? 1e9))
        .map((d) => String(d.get("name")));
  return {
    common: commonNames,
    user: mine.docs.map((d) => ({ id: d.id, name: String(d.get("name")) })),
  };
}

// ---------- スプレッドシート別の勘定科目 ----------
const sheetTitleId = (spreadsheetId: string, name: string) =>
  `${spreadsheetId}_${createHash("sha1").update(name).digest("hex").slice(0, 16)}`;

export async function getSheetTitles(spreadsheetId: string): Promise<string[]> {
  const q = await db().collection(COL.spreadsheetAccountTitles).where("spreadsheetId", "==", spreadsheetId).get();
  return q.docs.map((d) => String(d.get("name")));
}

/** スプレッドシート別の勘定科目に追加する（同じ科目は 1 つだけ） */
export async function addSheetTitles(spreadsheetId: string, names: string[]) {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (!unique.length) return;
  const batch = db().batch();
  for (const name of unique) {
    batch.set(
      db().collection(COL.spreadsheetAccountTitles).doc(sheetTitleId(spreadsheetId, name)),
      { spreadsheetId, name, createdAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }
  await batch.commit();
}

/** 新しいスプレッドシートを作ったとき、ユーザー個別の勘定科目を引き継ぐ */
export async function inheritUserTitles(email: string, spreadsheetId: string) {
  const t = await getAccountTitles(email);
  await addSheetTitles(spreadsheetId, t.user.map((u) => u.name));
}

export function titleSet(t: AccountTitles): Set<string> {
  return new Set([...t.common, ...t.user.map((u) => u.name)]);
}

export async function addUserAccountTitle(email: string, name: string) {
  const ref = await db()
    .collection(COL.userAccountTitles)
    .add({ email: emailKey(email), name, createdAt: FieldValue.serverTimestamp() });
  return ref.id;
}

async function ownTitleRef(email: string, id: string) {
  const ref = db().collection(COL.userAccountTitles).doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.get("email") !== emailKey(email)) throw new Error("勘定科目が見つかりません");
  return ref;
}

export async function renameUserAccountTitle(email: string, id: string, name: string) {
  await (await ownTitleRef(email, id)).update({ name });
}

export async function deleteUserAccountTitle(email: string, id: string) {
  await (await ownTitleRef(email, id)).delete();
}

/** 共通の勘定科目が空なら初期値を入れる */
export async function seedAccountTitles() {
  const col = db().collection(COL.accountTitles);
  if (!(await col.limit(1).get()).empty) return;
  const batch = db().batch();
  DEFAULT_ACCOUNT_TITLES.forEach((name, i) => batch.set(col.doc(), { name, order: i }));
  await batch.commit();
}

// ---------- recurring（定期の収入・支出。金額は保存しない） ----------
export async function listRecurring(email: string, onlyActive = true): Promise<RecurringItem[]> {
  const q = await db().collection(COL.recurringExpenses).where("email", "==", emailKey(email)).get();
  return q.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<RecurringItem, "id">) }))
    .filter((r) => r.schedule && (!onlyActive || r.active))
    .sort((a, b) => a.no - b.no);
}

/**
 * 共有相手の定期：自分が開けるスプレッドシート（spreadsheetIds）に設定されている、自分以外の人の定期。
 * 見るだけ（編集・停止・削除は、登録した本人だけ）。金額は保存していないので、内容と時期だけ。
 */
export async function listSharedRecurring(email: string, spreadsheetIds: string[]): Promise<(RecurringItem & { ownerName: string })[]> {
  const me = emailKey(email);
  const ids = [...new Set(spreadsheetIds)];
  const found: RecurringItem[] = [];
  for (let i = 0; i < ids.length; i += 30) {
    const q = await db().collection(COL.recurringExpenses).where("spreadsheetId", "in", ids.slice(i, i + 30)).get();
    found.push(...q.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RecurringItem, "id">) })));
  }
  const others = found.filter((r) => r.schedule && r.kind && r.email !== me);
  const names = new Map<string, string>();
  for (const e of new Set(others.map((r) => r.email))) names.set(e, (await getUser(e))?.name || e);
  return others
    .map((r) => ({ ...r, ownerName: names.get(r.email) ?? r.email }))
    .sort((a, b) => a.email.localeCompare(b.email) || a.no - b.no);
}

/** 全ユーザーの有効な定期（通知用）。kind が無い古いデータは対象外 */
export async function listAllActiveRecurring(): Promise<RecurringItem[]> {
  const q = await db().collection(COL.recurringExpenses).where("active", "==", true).get();
  return q.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<RecurringItem, "id">) }))
    .filter((r) => r.schedule && r.kind);
}

export async function addRecurring(
  email: string,
  r: Pick<RecurringItem, "kind" | "content" | "accountTitle" | "schedule" | "spreadsheetId" | "year">,
) {
  const all = await listRecurring(email, false);
  const no = all.reduce((m, x) => Math.max(m, x.no), 0) + 1;
  // 金額は渡さない・保存しない
  await db()
    .collection(COL.recurringExpenses)
    .add({
      email: emailKey(email),
      no,
      kind: r.kind,
      content: r.content,
      accountTitle: r.accountTitle,
      schedule: r.schedule,
      spreadsheetId: r.spreadsheetId,
      year: r.year,
      active: true,
      createdAt: FieldValue.serverTimestamp(),
    });
  return no;
}

/** 定期を停止する（停止した日を残し、月末前日のお知らせの対象から外す。一覧には残る） */
export async function stopRecurring(email: string, id: string, stoppedAt: string) {
  await getRecurring(email, id);
  await db().collection(COL.recurringExpenses).doc(id).update({ active: false, stoppedAt });
}

/** 停止中の定期を再開する（停止の印を消して、月末前日のお知らせの対象に戻す） */
export async function resumeRecurring(email: string, id: string) {
  await getRecurring(email, id);
  await db().collection(COL.recurringExpenses).doc(id).update({ active: true, stoppedAt: FieldValue.delete() });
}

/** 自分の定期を、形が古いものも含めて全部（ログイン時の整理用） */
export async function listRawRecurring(email: string) {
  const q = await db().collection(COL.recurringExpenses).where("email", "==", emailKey(email)).get();
  return q.docs.map((d) => ({ id: d.id, ...(d.data() as Partial<RecurringItem>) }));
}

export async function deleteRecurringByIds(ids: string[]) {
  for (let i = 0; i < ids.length; i += 400) {
    const batch = db().batch();
    ids.slice(i, i + 400).forEach((id) => batch.delete(db().collection(COL.recurringExpenses).doc(id)));
    await batch.commit();
  }
}

/**
 * スプレッドシートを削除したときの、Firestore の後始末。
 * 定期は、そのシートに入れた全ユーザーぶんを消す。持ち主が削除するときだけ、シート別の勘定科目と共有待ちも消す。
 */
export async function deleteSheetData(spreadsheetId: string, opts: { onlyEmail?: string; ownerDeleting: boolean }) {
  const recurring = await db().collection(COL.recurringExpenses).where("spreadsheetId", "==", spreadsheetId).get();
  const mine = recurring.docs.filter((d) => !opts.onlyEmail || d.get("email") === emailKey(opts.onlyEmail));
  await deleteRecurringByIds(mine.map((d) => d.id));
  if (!opts.ownerDeleting) return;
  const [titles, shares] = await Promise.all([
    db().collection(COL.spreadsheetAccountTitles).where("spreadsheetId", "==", spreadsheetId).get(),
    db().collection(COL.pendingShares).where("spreadsheetId", "==", spreadsheetId).get(),
  ]);
  const refs = [...titles.docs, ...shares.docs].map((d) => d.ref);
  for (let i = 0; i < refs.length; i += 400) {
    const batch = db().batch();
    refs.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
}

/** 自分の定期を 1 件取り出す */
export async function getRecurring(email: string, id: string): Promise<RecurringItem> {
  const snap = await db().collection(COL.recurringExpenses).doc(id).get();
  if (!snap.exists || snap.get("email") !== emailKey(email)) throw new Error("定期が見つかりません");
  return { id, ...(snap.data() as Omit<RecurringItem, "id">) };
}

export async function updateRecurring(
  email: string,
  id: string,
  patch: Partial<Pick<RecurringItem, "content" | "accountTitle" | "schedule" | "spreadsheetId" | "year">>,
) {
  await getRecurring(email, id);
  await db().collection(COL.recurringExpenses).doc(id).update(patch);
}

/** 自分の定期を 1 件消す（Firestore から削除。通知にも含まれなくなる） */
export async function deleteRecurring(email: string, id: string) {
  await getRecurring(email, id);
  await db().collection(COL.recurringExpenses).doc(id).delete();
}

/** スプレッドシートの定期の行（収入（定期）・支出（定期））に対応する、登録中の定期を探す */
export async function findRecurringForRow(email: string, kind: RecurringKind, content: string, accountTitle: string) {
  const all = await listRecurring(email, false);
  return all.filter((r) => r.kind === kind && r.content === content && r.accountTitle === accountTitle);
}

// ---------- pending entries (LINE) ----------
export interface PendingEntry {
  id: string;
  email: string;
  entry: ParsedEntry;
}

export async function addPendingEntries(email: string, entries: ParsedEntry[]) {
  const batch = db().batch();
  for (const entry of entries) {
    const ref = db().collection(COL.pendingEntries).doc();
    batch.set(ref, { email: emailKey(email), entry, createdAt: FieldValue.serverTimestamp() });
  }
  await batch.commit();
}

export async function listPendingEntries(email: string): Promise<PendingEntry[]> {
  const q = await db().collection(COL.pendingEntries).where("email", "==", emailKey(email)).get();
  return q.docs
    .map((d) => ({ id: d.id, createdAt: d.get("createdAt")?.toMillis?.() ?? 0, ...(d.data() as Omit<PendingEntry, "id">) }))
    .sort((a, b) => a.createdAt - b.createdAt);
}

export async function removePendingEntries(ids: string[]) {
  if (!ids.length) return;
  const batch = db().batch();
  ids.forEach((id) => batch.delete(db().collection(COL.pendingEntries).doc(id)));
  await batch.commit();
}

// ---------- pending recurring (LINE) ----------
export interface PendingRecurring {
  id: string;
  email: string;
  recurring: ParsedRecurring;
}

export async function addPendingRecurring(email: string, items: ParsedRecurring[]) {
  const batch = db().batch();
  for (const recurring of items) {
    batch.set(db().collection(COL.pendingRecurring).doc(), { email: emailKey(email), recurring, createdAt: FieldValue.serverTimestamp() });
  }
  await batch.commit();
}

export async function listPendingRecurring(email: string): Promise<PendingRecurring[]> {
  const q = await db().collection(COL.pendingRecurring).where("email", "==", emailKey(email)).get();
  return q.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PendingRecurring, "id">) }));
}

export async function removePendingRecurring(ids: string[]) {
  if (!ids.length) return;
  const batch = db().batch();
  ids.forEach((id) => batch.delete(db().collection(COL.pendingRecurring).doc(id)));
  await batch.commit();
}
