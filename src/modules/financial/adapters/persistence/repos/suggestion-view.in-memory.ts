import { type Result, ok } from '#src/shared/primitives/result.ts';
import type {
  SuggestionCandidate,
  SuggestionView,
  SuggestionViewError,
} from '#src/modules/financial/application/ports/suggestion-view.ts';

export type SuggestionCandidateStore = Map<string, SuggestionCandidate>;

export const createInMemorySuggestionView = (
  candidates: SuggestionCandidateStore = new Map<string, SuggestionCandidate>(),
): SuggestionView => ({
  listCandidates: async (): Promise<Result<readonly SuggestionCandidate[], SuggestionViewError>> =>
    Promise.resolve(ok([...candidates.values()])),
});
