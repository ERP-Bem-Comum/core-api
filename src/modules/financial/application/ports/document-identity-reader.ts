import type { Result } from '../../../../shared/primitives/result.ts';
import type {
  DocumentIdentity,
  DocumentIdentityInput,
} from '../../domain/document/document-identity.ts';

export type DocumentIdentityReadError = 'document-identity-read-failure';

/** Leitura dos documentos já lançados que podem ter a mesma identidade fiscal de um candidato. */
export type DocumentIdentityReader = Readonly<{
  /**
   * Os candidatos a duplicata: documentos com a mesma chave de acesso de uma identidade
   * `access-key`, ou com o mesmo fornecedor e tipo de uma identidade `supplier-number`, qualquer que
   * seja o número. Quem decide a duplicidade é `findDuplicate`.
   *
   * @param identities - identidades do documento candidato
   * @returns os documentos candidatos, ou `document-identity-read-failure`
   */
  findByIdentities: (
    identities: readonly DocumentIdentity[],
  ) => Promise<Result<readonly DocumentIdentityInput[], DocumentIdentityReadError>>;
}>;
