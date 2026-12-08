import type { Result } from '../../../../shared/primitives/result.ts';

export type SuggestionViewError = 'suggestion-view-failure';

export type SuggestionCandidate = Readonly<{
  payableId: string;
  valueCents: number;
  dueDate: Date;
  paidAt: Date | null;
  supplierRef: string | null;
  supplierName: string | null;
  documentNumber: string | null;
}>;

export type SuggestionView = Readonly<{
  listCandidates: () => Promise<Result<readonly SuggestionCandidate[], SuggestionViewError>>;
}>;
