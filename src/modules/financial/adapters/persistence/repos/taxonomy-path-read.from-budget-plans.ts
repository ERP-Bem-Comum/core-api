import { type Result, ok, err } from '../../../../../shared/primitives/result.ts';
import type { TaxonomyPathReadPort } from '#src/modules/budget-plans/public-api/read.ts';
import type {
  TaxonomyPath,
  TaxonomyPathError,
  TaxonomyPathRead,
} from '../../../application/ports/taxonomy-path-read.ts';

export const createBudgetPlansTaxonomyPathRead = (
  taxonomyRead: TaxonomyPathReadPort,
): TaxonomyPathRead => ({
  findPathBySubcategory: async (
    subcategoryRef: string,
  ): Promise<Result<TaxonomyPath | null, TaxonomyPathError>> => {
    const r = await taxonomyRead.findPathBySubcategory(subcategoryRef);
    if (!r.ok) return err('taxonomy-path-read-unavailable');
    return ok(r.value);
  },
});
