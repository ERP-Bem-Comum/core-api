import type { Result } from '../../../../shared/primitives/result.ts';

export type TaxonomyPathError = 'taxonomy-path-read-unavailable';

export type TaxonomyPath = Readonly<{
  subcategoryRef: string;
  categoryRef: string;
  costCenterRef: string;
  budgetPlanRef: string;
  programRef: string;
  active: boolean;
}>;

export type TaxonomyPathRead = Readonly<{
  findPathBySubcategory: (
    subcategoryRef: string,
  ) => Promise<Result<TaxonomyPath | null, TaxonomyPathError>>;
}>;
