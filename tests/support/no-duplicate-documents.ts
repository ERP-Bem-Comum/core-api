import { ok } from '#src/shared/primitives/result.ts';
import type { DocumentIdentityReader } from '#src/modules/financial/application/ports/document-identity-reader.ts';

/** Leitor de identidade fiscal que nunca encontra documento lançado: para testes fora da duplicidade. */
export const noDuplicateDocuments: DocumentIdentityReader = {
  findByIdentities: () => Promise.resolve(ok([])),
};
