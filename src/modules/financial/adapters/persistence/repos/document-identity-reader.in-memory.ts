import { ok } from '../../../../../shared/primitives/result.ts';
import type {
  DocumentIdentity,
  DocumentIdentityInput,
} from '../../../domain/document/document-identity.ts';
import type { Document } from '../../../domain/document/types.ts';
import type { DocumentIdentityReader } from '../../../application/ports/document-identity-reader.ts';
import type { DocumentStore } from './document-repository.in-memory.ts';

const isCandidate = (doc: Document, identity: DocumentIdentity): boolean =>
  identity.kind === 'access-key'
    ? doc.accessKey === identity.accessKey
    : doc.supplier === identity.supplier && doc.type === identity.type;

const toIdentityInput = (doc: Document): DocumentIdentityInput => ({
  id: doc.id,
  status: doc.status,
  type: doc.type,
  supplier: doc.supplier,
  documentNumber: doc.documentNumber,
  series: doc.series,
  accessKey: doc.accessKey,
});

/**
 * Leitor de identidade fiscal sobre o mesmo armazenamento do repositório de documentos em memória:
 * busca pela chave de acesso ou pelo par fornecedor e tipo.
 *
 * @param store - armazenamento compartilhado com `createInMemoryDocumentRepository`
 * @returns o leitor
 * @see tests/modules/financial/adapters/persistence/document-identity-reader.in-memory.test.ts
 */
export const createInMemoryDocumentIdentityReader = (
  store: DocumentStore,
): DocumentIdentityReader => ({
  findByIdentities: async (identities) =>
    Promise.resolve(
      ok(
        [...store.values()]
          .map((entry) => entry.aggregate.document)
          .filter((doc) => identities.some((identity) => isCandidate(doc, identity)))
          .map(toIdentityInput),
      ),
    ),
});
