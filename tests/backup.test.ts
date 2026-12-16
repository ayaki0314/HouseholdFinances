import { describe, expect, it } from "vitest";
import { backupName, downloadFileName, isBackupName } from "../src/lib/backup";
import { yearOfName } from "../src/lib/summary";

describe("バックアップの名前", () => {
  // 2026-12-16 08:20 UTC = 日本時間 17:20
  const name = backupName("2026年家計簿_山田", new Date("2026-12-16T08:20:00Z"));

  it("元の名前の終わりに「_yyyy/mm/dd.hh:mm_buckup」（日本時間）を付ける", () => {
    expect(name).toBe("2026年家計簿_山田_2026/12/16.17:20_buckup");
  });

  it("一桁の月日・時刻は 0 で埋める", () => {
    expect(backupName("2026年家計簿_山田", new Date("2027-01-02T18:05:00Z"))).toBe("2026年家計簿_山田_2027/01/03.03:05_buckup");
  });

  it("端末に保存するときは、使えない文字を「-」にして .xlsx を付ける", () => {
    expect(downloadFileName(name)).toBe("2026年家計簿_山田_2026-12-16.17-20_buckup.xlsx");
  });

  it("バックアップは家計簿の一覧に出ない（年が読めない）", () => {
    expect(isBackupName(name)).toBe(true);
    expect(yearOfName(name)).toBeNull();
    expect(yearOfName("2026年家計簿_山田")).toBe(2026);
  });
});
