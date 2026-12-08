import { ok } from '#src/shared/primitives/result.ts';
import type { AnalysisReadPort, AnalysisRow } from '../../application/ports/analysis-read.ts';

export const InMemoryAnalysisRead = (seed: readonly AnalysisRow[] = []): AnalysisReadPort => ({
  list: async () => ok(seed),
});
