import type { Result } from '#src/shared/primitives/result.ts';

export type AnalysisFilter = Readonly<{
  dueStart: string;
  dueEnd: string;
  status?: string;
  programRef?: string;
  debitAccountRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
}>;

export type AnalysisRow = Readonly<{
  budgetPlanRef: string | null;
  costCenterRef: string | null;
  costCenterName: string | null;
  monthYear: string;
  totalCents: number;
}>;

export type AnalysisReadError = 'analysis-read-unavailable';

export type AnalysisReadPort = Readonly<{
  list: (filter: AnalysisFilter) => Promise<Result<readonly AnalysisRow[], AnalysisReadError>>;
}>;
