import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import type { DocumentTaxonomy } from '../domain/document/document.ts';
import {
  BudgetPlanRef,
  CategoryRef,
  CostCenterRef,
  ProgramRef,
  SubcategoryRef,
} from '../domain/shared/refs.ts';
import type { TaxonomyPathError, TaxonomyPathRead } from './ports/taxonomy-path-read.ts';

export type TaxonomyPathInput = Readonly<{
  programRef: string;
  budgetPlanRef: string;
  costCenterRef: string;
  categoryRef: string;
  subcategoryRef: string;
}>;

export type ResolveTaxonomyPathError = 'taxonomy-path-invalid' | TaxonomyPathError;

export const resolveTaxonomyPath = async (
  taxonomyPaths: TaxonomyPathRead,
  input: TaxonomyPathInput,
): Promise<Result<DocumentTaxonomy, ResolveTaxonomyPathError>> => {
  const pathR = await taxonomyPaths.findPathBySubcategory(input.subcategoryRef);
  if (!pathR.ok) return err(pathR.error);
  const path = pathR.value;
  if (path?.active !== true) return err('taxonomy-path-invalid');
  if (
    path.categoryRef !== input.categoryRef ||
    path.costCenterRef !== input.costCenterRef ||
    path.budgetPlanRef !== input.budgetPlanRef ||
    path.programRef !== input.programRef
  ) {
    return err('taxonomy-path-invalid');
  }

  const program = ProgramRef.rehydrate(input.programRef);
  const budgetPlan = BudgetPlanRef.rehydrate(input.budgetPlanRef);
  const costCenter = CostCenterRef.rehydrate(input.costCenterRef);
  const category = CategoryRef.rehydrate(input.categoryRef);
  const subcategory = SubcategoryRef.rehydrate(input.subcategoryRef);
  if (!program.ok || !budgetPlan.ok || !costCenter.ok || !category.ok || !subcategory.ok) {
    return err('taxonomy-path-invalid');
  }

  return ok({
    programRef: program.value,
    budgetPlanRef: budgetPlan.value,
    costCenterRef: costCenter.value,
    categoryRef: category.value,
    subcategoryRef: subcategory.value,
  });
};
