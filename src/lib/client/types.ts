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
  selected: SheetFile;
  importedShares: string[];
  appliedLineEntries: number;
}

export interface YearData {
  id: string;
  name: string;
  year: number;
  months: Record<number, EntryWithValues[]>;
  summaries: MonthSummary[];
  total: {
    incomeTotal: number;
    expenseTotal: number;
    incomeByTitle: Record<string, number>;
    expenseByTitle: Record<string, number>;
  };
}

export type { EntryWithValues, MonthSummary, SheetFile };
