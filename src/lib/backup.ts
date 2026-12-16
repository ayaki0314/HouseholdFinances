import { nowJst } from "./date";

/** バックアップの複製ファイルの名前の終わり（家計簿としては開かない） */
export const BACKUP_SUFFIX = "_buckup";

/** 「元の名前_yyyy/mm/dd.hh:mm_buckup」（日本時間） */
export function backupName(name: string, now: Date = new Date()): string {
  const n = nowJst(now);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${name}_${n.year}/${p(n.month)}/${p(n.day)}.${p(n.hour)}:${p(n.minute)}${BACKUP_SUFFIX}`;
}

export const isBackupName = (name: string) => name.endsWith(BACKUP_SUFFIX);

/** 端末に保存するときのファイル名（「/」「:」は使えないので「-」にする）。xlsx の拡張子つき */
export function downloadFileName(backup: string): string {
  return `${backup.replace(/[\\/:*?"<>|]/g, "-")}.xlsx`;
}
