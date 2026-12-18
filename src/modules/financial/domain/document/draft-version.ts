import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { LoadedDocument } from './repository.ts';
import type { DraftDocument } from './types.ts';

/** Por que o documento gravado não é o rascunho que o usuário abriu. */
export type StaleDraftError =
  | 'document-already-submitted'
  | 'document-version-conflict'
  | 'invalid-state-transition';

/**
 * Confere que o documento gravado ainda é o rascunho que o usuário abriu.
 *
 * @param loaded - documento como está gravado
 * @param openedVersion - versão que o usuário abriu
 * @returns o rascunho; `document-already-submitted` quando ele já foi concluído,
 * `invalid-state-transition` quando o documento nunca foi rascunho, ou `document-version-conflict`
 * quando segue rascunho em outra versão
 * @see tests/modules/financial/domain/document/draft-version.test.ts
 */
export const checkDraftVersion = (
  loaded: LoadedDocument,
  openedVersion: number,
): Result<DraftDocument, StaleDraftError> => {
  if (loaded.document.status !== 'Draft') {
    return err(
      loaded.submittedVersion === null ? 'invalid-state-transition' : 'document-already-submitted',
    );
  }
  if (loaded.version !== openedVersion) return err('document-version-conflict');
  return ok(loaded.document);
};

/**
 * O motivo de a versão aberta não servir mais, sem o rascunho.
 *
 * @param loaded - documento como está gravado
 * @param openedVersion - versão que o usuário abriu
 * @returns o erro de {@link checkDraftVersion}, ou `null` quando a versão ainda serve
 * @see tests/modules/financial/domain/document/draft-version.test.ts
 */
export const staleDraftReason = (
  loaded: LoadedDocument,
  openedVersion: number,
): StaleDraftError | null => {
  const checked = checkDraftVersion(loaded, openedVersion);
  return checked.ok ? null : checked.error;
};

/**
 * Diz se o documento era rascunho na versão que o usuário abriu e foi concluído depois dela.
 *
 * @param loaded - documento como está gravado
 * @param openedVersion - versão que o usuário abriu
 * @returns `true` quando a conclusão aconteceu depois da versão aberta
 * @see tests/modules/financial/domain/document/draft-version.test.ts
 */
export const wasSubmittedAfter = (loaded: LoadedDocument, openedVersion: number): boolean =>
  loaded.submittedVersion !== null && openedVersion < loaded.submittedVersion;
