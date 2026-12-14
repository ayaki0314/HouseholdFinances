import type { EntryWithValues, MonthSummary, SheetFile } from "../types";

export interface Me {
  loggedIn: boolean;
  email?: string;
  name?: string;
  picture?: string;
  lineLinked?: boolean;
}

export interface HomeState {
  files: SheetFile[];
  selected: SheetFile | null;
  importedShares: string[];
  appliedLineEntries: number;
  /** スプレッドシートが 1 つも無い（新しく作るか確かめる） */
  needsCreate?: boolean;
}

export interface YearData {
  id: string;
  name: string;
  year: number;
  summaries: MonthSummary[];
  total: {
    incomeTotal: number;
    expenseTotal: number;
    incomeByTitle: Record<string, number>;
    expenseByTitle: Record<string, number>;
  };
}

export type { EntryWithValues, MonthSummary, SheetFile };
