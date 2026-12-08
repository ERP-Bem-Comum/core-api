import { ok, err, type Result } from '#src/shared/primitives/result.ts';
import type { PayableDocumentView } from '#src/modules/financial/application/ports/payable-document-view.ts';
import type { TaxonomyPathRead } from '#src/modules/financial/application/ports/taxonomy-path-read.ts';
import type { DocumentRepository } from '#src/modules/financial/domain/document/repository.ts';

export const noDocuments: Pick<DocumentRepository, 'findById'> = {
  findById: () => Promise.resolve(err('document-not-found' as const)),
};

export const noPayableDocs: Pick<PayableDocumentView, 'findByPayableIds'> = {
  findByPayableIds: () => Promise.resolve(ok([])),
};

export const noTaxonomyPaths: TaxonomyPathRead = {
  findPathBySubcategory: () => Promise.resolve(ok(null)),
};

export const m2DepsStub = {
  documents: noDocuments,
  payableDocs: noPayableDocs,
  taxonomyPaths: noTaxonomyPaths,
} as const;

export const taxonomyPathsOf = (
  paths: readonly {
    subcategoryRef: string;
    categoryRef: string;
    costCenterRef: string;
    budgetPlanRef: string;
    programRef: string;
    active: boolean;
  }[],
): TaxonomyPathRead => ({
  findPathBySubcategory: (ref: string): Promise<Result<(typeof paths)[number] | null, never>> =>
    Promise.resolve(ok(paths.find((p) => p.subcategoryRef === ref) ?? null)),
});
