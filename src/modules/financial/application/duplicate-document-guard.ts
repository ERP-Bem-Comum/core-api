import { type Result, ok, err } from '../../../shared/primitives/result.ts';
import {
  findDuplicate,
  identitiesOf,
  type DocumentIdentityInput,
  type DuplicateFinding,
} from '../domain/document/document-identity.ts';
import type {
  DocumentIdentityReader,
  DocumentIdentityReadError,
} from './ports/document-identity-reader.ts';

/**
 * Procura um documento já lançado com a mesma identidade fiscal do candidato. Candidato sem
 * identidade não consulta o leitor.
 *
 * @param reader - leitura dos documentos já lançados
 * @param candidate - documento que se quer lançar
 * @returns a duplicidade encontrada, `null` quando não há, ou `document-identity-read-failure`
 * @see tests/modules/financial/application/use-cases/find-duplicate-document.test.ts
 */
export const lookupDuplicate = async (
  reader: DocumentIdentityReader,
  candidate: DocumentIdentityInput,
): Promise<Result<DuplicateFinding | null, DocumentIdentityReadError>> => {
  const identities = identitiesOf(candidate);
  if (identities.length === 0) return ok(null);

  const found = await reader.findByIdentities(identities);
  if (!found.ok) return err(found.error);

  return ok(findDuplicate(candidate, found.value));
};

/**
 * Recusa o candidato quando já existe documento lançado com a mesma identidade fiscal.
 *
 * @param reader - leitura dos documentos já lançados
 * @param candidate - documento que se quer gravar
 * @returns `ok` sem duplicata; `document-duplicate-access-key`, `document-duplicate-number` ou
 * `document-identity-read-failure`
 * @see tests/modules/financial/application/use-cases/document-duplicate-guard.test.ts
 */
export const ensureNotDuplicate = async (
  reader: DocumentIdentityReader,
  candidate: DocumentIdentityInput,
): Promise<Result<void, DuplicateFinding['error'] | DocumentIdentityReadError>> => {
  const found = await lookupDuplicate(reader, candidate);
  if (!found.ok) return err(found.error);
  return found.value === null ? ok(undefined) : err(found.value.error);
};
