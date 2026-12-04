import { type Result, ok } from '../../../../../shared/primitives/result.ts';
import type {
  TaxonomyPath,
  TaxonomyPathError,
  TaxonomyPathRead,
} from '../../../application/ports/taxonomy-path-read.ts';

export const createInMemoryTaxonomyPathRead = (
  paths: readonly TaxonomyPath[] = [],
): TaxonomyPathRead => {
  const byLeaf = new Map<string, TaxonomyPath>(paths.map((p) => [p.subcategoryRef, p]));
  return {
    findPathBySubcategory: async (
      subcategoryRef: string,
    ): Promise<Result<TaxonomyPath | null, TaxonomyPathError>> =>
      ok(byLeaf.get(subcategoryRef) ?? null),
  };
};
