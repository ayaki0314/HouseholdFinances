/** スプレッドシートの input 1 行分 */
export interface EntryRow {
  /** 入力された順番（1 始まり） */
  no: number;
  /** 収入（臨時）。数値か "=1000-640" のような式 */
  incomeTemp: string;
  /** 収入（定期） */
  incomeFixed: string;
  /** 支出 */
  expense: string;
  /** 支出（定期） */
  expenseFixed: string;
  /** 勘定科目 */
  accountTitle: string;
  /** 内容 */
  content: string;
  /** 日付 YYYY-MM-DD（日別表示のために追加した列） */
  date: string;
}

/** 計算済みの数値を持つ行（画面表示・集計用） */
export interface EntryValues {
  incomeTemp: number;
  incomeFixed: number;
  expense: number;
  expenseFixed: number;
}

export type EntryWithValues = EntryRow & {
  values: EntryValues;
  /** 登録中の定期で作られた行なら、その種類（収支入力の編集では、金額だけ変えられる） */
  recurringKind?: "income" | "expense";
};

export type NewEntry = Omit<EntryRow, "no">;

export interface SheetFile {
  id: string;
  name: string;
  year: number;
  modifiedTime: string;
  /** 他の人から共有されたファイル（ショートカット経由）なら true */
  shared: boolean;
}

export interface MonthSummary {
  month: number;
  incomeFixed: number;
  incomeTemp: number;
  incomeTotal: number;
  expenseFixed: number;
  expense: number;
  expenseTotal: number;
  incomeByTitle: Record<string, number>;
  expenseByTitle: Record<string, number>;
}
