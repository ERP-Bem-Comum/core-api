import { type Result, err } from '../../../shared/primitives/result.ts';
import type { DocumentId } from '../domain/shared/document-id.ts';
import type {
  DocumentRepository,
  DocumentRepositoryError,
  LoadedDocument,
} from '../domain/document/repository.ts';
import type { StaleDraftError } from '../domain/document/draft-version.ts';

/**
 * Traduz o conflito de versão de uma gravação que perdeu a corrida, relendo o que ficou gravado.
 *
 * @param repo - repositório de documentos
 * @param id - documento disputado
 * @param error - erro devolvido pela gravação
 * @param explain - diz o motivo a partir do documento relido, ou `null` quando não o reconhece
 * @returns o motivo relido, `document-not-found` quando o documento sumiu, ou o próprio erro
 * @see tests/modules/financial/application/draft-write-conflict.test.ts
 */
export const explainLostRace = async (
  repo: DocumentRepository,
  id: DocumentId,
  error: DocumentRepositoryError,
  explain: (current: LoadedDocument) => StaleDraftError | null,
): Promise<Result<never, DocumentRepositoryError | StaleDraftError>> => {
  if (error !== 'document-version-conflict') return err(error);
  const current = await repo.findById(id);
  if (!current.ok) return err(current.error);
  return err(explain(current.value) ?? error);
};
