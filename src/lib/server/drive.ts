import "server-only";
import { google } from "googleapis";
import type { Auth } from "googleapis";
type OAuth2Client = Auth.OAuth2Client;
import { SPREADSHEET_NAME_RE, yearOfName } from "../summary";
import type { SheetFile } from "../types";

export const FOLDER_NAME = "HouseholdFinances";
const FOLDER_MIME = "application/vnd.google-apps.folder";
const SHEET_MIME = "application/vnd.google-apps.spreadsheet";
const SHORTCUT_MIME = "application/vnd.google-apps.shortcut";

const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export function driveApi(auth: OAuth2Client) {
  return google.drive({ version: "v3", auth });
}

/** HouseholdFinances フォルダを取得（無ければマイドライブ直下に作る）。ID で管理して同名フォルダと区別する */
export async function ensureFolder(auth: OAuth2Client, knownId?: string): Promise<string> {
  const drive = driveApi(auth);
  if (knownId) {
    try {
      const f = await drive.files.get({ fileId: knownId, fields: "id,trashed,mimeType" });
      if (!f.data.trashed && f.data.mimeType === FOLDER_MIME) return knownId;
    } catch {
      /* 消されていたら作り直す */
    }
  }
  const found = await drive.files.list({
    q: `name = '${FOLDER_NAME}' and mimeType = '${FOLDER_MIME}' and 'root' in parents and 'me' in owners and trashed = false`,
    fields: "files(id)",
    orderBy: "createdTime",
  });
  if (found.data.files?.[0]?.id) return found.data.files[0].id;
  const created = await drive.files.create({
    requestBody: { name: FOLDER_NAME, mimeType: FOLDER_MIME },
    fields: "id",
  });
  return created.data.id!;
}

/** フォルダ内の「YYYY年家計簿_名前」を一覧（共有で入れたショートカットも実体に解決する） */
export async function listYearFiles(auth: OAuth2Client, folderId: string): Promise<SheetFile[]> {
  const drive = driveApi(auth);
  const res = await drive.files.list({
    q: `'${folderId}' in parents and trashed = false and (mimeType = '${SHEET_MIME}' or mimeType = '${SHORTCUT_MIME}')`,
    fields: "files(id,name,mimeType,modifiedTime,ownedByMe,shortcutDetails)",
    pageSize: 200,
  });
  const out: SheetFile[] = [];
  for (const f of res.data.files ?? []) {
    if (f.mimeType === SHEET_MIME) {
      const year = yearOfName(f.name ?? "");
      if (year) out.push({ id: f.id!, name: f.name!, year, modifiedTime: f.modifiedTime ?? "", shared: f.ownedByMe === false });
    } else if (f.shortcutDetails?.targetMimeType === SHEET_MIME && f.shortcutDetails.targetId) {
      try {
        const t = await drive.files.get({
          fileId: f.shortcutDetails.targetId,
          fields: "id,name,modifiedTime,trashed,ownedByMe",
        });
        // ショートカットの名前は古くなることがあるので、実体の名前を使う
        const name = t.data.name ?? "";
        const year = yearOfName(name);
        if (year && !t.data.trashed) {
          out.push({ id: t.data.id!, name, year, modifiedTime: t.data.modifiedTime ?? "", shared: t.data.ownedByMe === false });
        }
      } catch {
        /* 共有が解除されたショートカットは無視 */
      }
    }
  }
  // 同じ実体が重複していたら 1 つにする
  return [...new Map(out.map((f) => [f.id, f])).values()];
}

/**
 * 共有されたスプレッドシートを HouseholdFinances フォルダに入れる。
 * - 自分がオーナー：今の場所からフォルダへ移動
 * - 共有された側（オーナーではない）：自分のマイドライブのフォルダに「追加」する。
 *   Drive では共有されたファイルを自分のフォルダに置けて（capabilities.canAddMyDriveParent）、
 *   オーナー側の場所は変わらない。removeParents は付けない（オーナーのフォルダを外さないため）。
 * - 追加できない場合（権限が足りない等）だけ、フォルダにショートカットを作る。
 */
export async function importSharedSpreadsheet(
  auth: OAuth2Client,
  folderId: string,
  target: { spreadsheetId?: string; spreadsheetName: string },
): Promise<boolean> {
  const drive = driveApi(auth);
  type Found = { id?: string | null; parents?: string[] | null; ownedByMe?: boolean | null };
  let files: Found[] = [];
  if (target.spreadsheetId) {
    try {
      const f = await drive.files.get({ fileId: target.spreadsheetId, fields: "id,parents,ownedByMe,trashed" });
      if (!f.data.trashed) files = [f.data];
    } catch {
      /* ID で見つからなければ名前で探す */
    }
  }
  if (!files.length) {
    const res = await drive.files.list({
      q: `name = '${q(target.spreadsheetName)}' and mimeType = '${SHEET_MIME}' and trashed = false`,
      fields: "files(id,parents,ownedByMe)",
    });
    files = res.data.files ?? [];
  }
  if (!files.length) return false;

  const existing = await drive.files.list({
    q: `'${folderId}' in parents and mimeType = '${SHORTCUT_MIME}' and trashed = false`,
    fields: "files(shortcutDetails)",
  });
  const linked = new Set((existing.data.files ?? []).map((f) => f.shortcutDetails?.targetId));

  for (const f of files) {
    if (!f.id || f.parents?.includes(folderId) || linked.has(f.id)) continue;
    if (f.ownedByMe) {
      await drive.files.update({
        fileId: f.id,
        addParents: folderId,
        removeParents: (f.parents ?? []).join(",") || undefined,
      });
      continue;
    }
    try {
      await drive.files.update({ fileId: f.id, addParents: folderId, fields: "id" });
    } catch (e) {
      console.warn("共有ファイルをフォルダに追加できないので、ショートカットを作ります", (e as Error).message);
      await drive.files.create({
        requestBody: {
          name: target.spreadsheetName,
          mimeType: SHORTCUT_MIME,
          parents: [folderId],
          shortcutDetails: { targetId: f.id },
        },
      });
    }
  }
  return true;
}

export async function moveToFolder(auth: OAuth2Client, fileId: string, folderId: string) {
  const drive = driveApi(auth);
  const f = await drive.files.get({ fileId, fields: "parents" });
  await drive.files.update({
    fileId,
    addParents: folderId,
    removeParents: (f.data.parents ?? []).join(",") || undefined,
  });
}

export async function shareWithEditor(auth: OAuth2Client, fileId: string, email: string) {
  await driveApi(auth).permissions.create({
    fileId,
    sendNotificationEmail: true,
    requestBody: { type: "user", role: "writer", emailAddress: email },
  });
}

export async function fileName(auth: OAuth2Client, fileId: string) {
  const f = await driveApi(auth).files.get({ fileId, fields: "name" });
  return f.data.name ?? "";
}

export { SPREADSHEET_NAME_RE };

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export { XLSX_MIME };

/** スプレッドシートを xlsx にして取り出す（Google の書き出しは 10MB まで） */
export async function exportXlsx(auth: OAuth2Client, fileId: string): Promise<Buffer> {
  const res = await driveApi(auth).files.export({ fileId, mimeType: XLSX_MIME }, { responseType: "arraybuffer" });
  return Buffer.from(res.data as ArrayBuffer);
}

/**
 * スプレッドシートを複製して、元のファイルと同じフォルダに置く。
 * 自分のファイルなら元の親フォルダ。共有されたファイル（親フォルダに書き込めない）は、自分の HouseholdFinances フォルダに置く。
 */
export async function copyToSameFolder(auth: OAuth2Client, fileId: string, name: string, myFolderId: string) {
  const drive = driveApi(auth);
  const src = await drive.files.get({ fileId, fields: "parents,ownedByMe" });
  const parent = src.data.ownedByMe && src.data.parents?.[0] ? src.data.parents[0] : myFolderId;
  const copy = await drive.files.copy({ fileId, requestBody: { name, parents: [parent] }, fields: "id,name" });
  return { id: copy.data.id!, name: copy.data.name ?? name, folderId: parent };
}

export interface FileSharing {
  /** 自分がオーナーか（共有の追加・解除はオーナーだけ） */
  isOwner: boolean;
  owner: { email: string; name: string } | null;
  /** 共有先（オーナー以外のユーザー） */
  shares: { id: string; email: string; name: string; role: string }[];
}

export async function getSharing(auth: OAuth2Client, fileId: string): Promise<FileSharing> {
  const drive = driveApi(auth);
  const f = await drive.files.get({ fileId, fields: "ownedByMe,owners(emailAddress,displayName)" });
  const owner = f.data.owners?.[0];
  const isOwner = f.data.ownedByMe === true;
  let shares: FileSharing["shares"] = [];
  try {
    const res = await drive.permissions.list({
      fileId,
      fields: "permissions(id,type,role,emailAddress,displayName)",
      pageSize: 100,
    });
    shares = (res.data.permissions ?? [])
      .filter((p) => p.type === "user" && p.role !== "owner" && p.emailAddress)
      .map((p) => ({ id: p.id!, email: p.emailAddress!.toLowerCase(), name: p.displayName ?? "", role: p.role ?? "" }));
  } catch {
    /* 共有先の一覧を見る権限が無い場合は空にする */
  }
  return {
    isOwner,
    owner: owner ? { email: (owner.emailAddress ?? "").toLowerCase(), name: owner.displayName ?? "" } : null,
    shares,
  };
}

export async function removePermission(auth: OAuth2Client, fileId: string, permissionId: string) {
  await driveApi(auth).permissions.delete({ fileId, permissionId });
}

/** スプレッドシートの名前を変える（共有時の名前指定。持ち主・共有先の両方で同じ名前になる） */
export async function renameFile(auth: OAuth2Client, fileId: string, name: string) {
  await driveApi(auth).files.update({ fileId, requestBody: { name }, fields: "id" });
}

/** 持ち主のスプレッドシートをゴミ箱に入れる（ドライブのゴミ箱から復元できる） */
export async function trashFile(auth: OAuth2Client, fileId: string) {
  await driveApi(auth).files.update({ fileId, requestBody: { trashed: true }, fields: "id" });
}

/**
 * 共有されたスプレッドシートを、自分のフォルダから外す（持ち主のファイルは消えない）。
 * フォルダに入れていたショートカットは削除し、ファイル自体を追加していた場合は、そのフォルダだけ外す。
 */
export async function removeFromMyFolder(auth: OAuth2Client, folderId: string, fileId: string) {
  const drive = driveApi(auth);
  const shortcuts = await drive.files.list({
    q: `'${folderId}' in parents and mimeType = '${SHORTCUT_MIME}' and trashed = false`,
    fields: "files(id,shortcutDetails)",
  });
  for (const f of shortcuts.data.files ?? []) {
    if (f.shortcutDetails?.targetId === fileId && f.id) await drive.files.delete({ fileId: f.id });
  }
  const file = await drive.files.get({ fileId, fields: "parents" });
  if (file.data.parents?.includes(folderId)) {
    await drive.files.update({ fileId, removeParents: folderId, fields: "id" });
  }
}
