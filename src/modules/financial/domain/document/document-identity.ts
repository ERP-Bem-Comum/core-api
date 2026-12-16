import type { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import type { DocumentId } from '../shared/document-id.ts';
import type { DocumentStatus, DocumentType } from './types.ts';

/** Os campos de um documento que decidem se ele é o mesmo documento fiscal que outro. */
export type DocumentIdentityInput = Readonly<{
  id: DocumentId;
  status: DocumentStatus;
  type: DocumentType | null;
  supplier: SupplierRef | null;
  documentNumber: string | null;
  series: string | null;
  accessKey: string | null;
}>;

/** Uma identidade fiscal de um documento: a chave de acesso da DANFE ou o quarteto. */
export type DocumentIdentity =
  | Readonly<{ kind: 'access-key'; accessKey: string }>
  | Readonly<{
      kind: 'supplier-number';
      supplier: SupplierRef;
      type: DocumentType;
      documentNumber: string;
      series: string;
    }>;

/** O tipo de uma identidade fiscal. */
export type DocumentIdentityKind = DocumentIdentity['kind'];

export type DuplicateDocumentError = 'document-duplicate-access-key' | 'document-duplicate-number';

/** A duplicidade encontrada: o motivo e o documento já lançado que a causa. */
export type DuplicateFinding = Readonly<{
  error: DuplicateDocumentError;
  existingId: DocumentId;
}>;

/** A reserva de uma identidade fiscal: a chave canônica e o tipo da identidade que ela representa. */
export type IdentityReservation = Readonly<{
  kind: DocumentIdentityKind;
  key: string;
}>;

/**
 * Remove espaços e máscara da chave de acesso, deixando só os dígitos.
 *
 * @param raw - chave como digitada ou lida do documento
 * @returns a chave só com dígitos
 */
export const normalizeAccessKey = (raw: string): string => raw.replace(/\D/g, '');

const LEADING_ZEROS = /^0+(?=[\s\S])/;

/**
 * Número ou série na forma em que se comparam: sem os espaços das pontas, em caixa alta e sem zeros
 * à esquerda, com ausente igual a vazio.
 *
 * @param raw - número ou série como gravado
 * @returns o texto normalizado; só zeros vira `0`
 * @see tests/modules/financial/domain/document/document-identity.test.ts
 */
export const normalizeFiscalText = (raw: string | null): string =>
  raw === null ? '' : raw.trim().toUpperCase().replace(LEADING_ZEROS, '');

const accessKeyIdentity = (doc: DocumentIdentityInput): DocumentIdentity | null => {
  const accessKey = doc.accessKey === null ? '' : normalizeAccessKey(doc.accessKey);
  return doc.type === 'DANFE' && accessKey !== '' ? { kind: 'access-key', accessKey } : null;
};

const supplierNumberIdentity = (doc: DocumentIdentityInput): DocumentIdentity | null => {
  const documentNumber = normalizeFiscalText(doc.documentNumber);
  if (doc.supplier === null || doc.type === null || documentNumber === '') return null;
  return {
    kind: 'supplier-number',
    supplier: doc.supplier,
    type: doc.type,
    documentNumber,
    series: normalizeFiscalText(doc.series),
  };
};

/**
 * As identidades fiscais do documento, a da chave primeiro.
 * @param doc - documento a identificar
 * @returns as identidades; vazio quando faltam fornecedor, tipo ou número e não há chave
 * @see tests/modules/financial/domain/document/document-identity.test.ts
 */
export const identitiesOf = (doc: DocumentIdentityInput): readonly DocumentIdentity[] =>
  doc.status === 'Refused'
    ? []
    : [accessKeyIdentity(doc), supplierNumberIdentity(doc)].filter(
        (identity): identity is DocumentIdentity => identity !== null,
      );

const escapeKeyPart = (part: string): string => part.replace(/[\\|]/g, (c) => `\\${c}`);

/**
 * A chave canônica de uma identidade: `access-key:<dígitos>` ou
 * `supplier-number:<fornecedor>|<tipo>|<número>|<série>`, com `\` e `|` de número e série escapados
 * por `\`.
 * @param identity - identidade fiscal
 * @returns a chave canônica
 * @see tests/modules/financial/domain/document/document-identity.test.ts
 */
export const identityKeyOf = (identity: DocumentIdentity): string =>
  identity.kind === 'access-key'
    ? `access-key:${identity.accessKey}`
    : `supplier-number:${String(identity.supplier)}|${identity.type}|${escapeKeyPart(identity.documentNumber)}|${escapeKeyPart(identity.series)}`;

const toReservation = (identity: DocumentIdentity): IdentityReservation => ({
  kind: identity.kind,
  key: identityKeyOf(identity),
});

/**
 * As reservas que o documento ocupa: uma por identidade, na ordem de {@link identitiesOf}.
 *
 * @param doc - documento gravado
 * @returns as reservas; vazio para documento em `Draft`, em `Refused` ou sem identidade
 * @see tests/modules/financial/domain/document/document-identity.test.ts
 */
export const identityReservationsOf = (
  doc: DocumentIdentityInput,
): readonly IdentityReservation[] =>
  doc.status === 'Draft' ? [] : identitiesOf(doc).map(toReservation);

/**
 * O erro de duplicidade de cada tipo de identidade.
 *
 * @param kind - tipo da identidade que colidiu
 * @returns `document-duplicate-access-key` ou `document-duplicate-number`
 * @see tests/modules/financial/domain/document/document-identity.test.ts
 */
export const duplicateErrorOf = (kind: DocumentIdentityKind): DuplicateDocumentError =>
  kind === 'access-key' ? 'document-duplicate-access-key' : 'document-duplicate-number';

/**
 * Procura, entre os documentos gravados, um que já ocupe uma identidade fiscal do candidato.
 * @param candidate - documento que se quer lançar ou editar, inclusive rascunho
 * @param existing - documentos gravados
 * @returns a duplicidade com o id do documento existente, ou `null` quando não há
 * @see tests/modules/financial/domain/document/document-identity.test.ts
 */
export const findDuplicate = (
  candidate: DocumentIdentityInput,
  existing: readonly DocumentIdentityInput[],
): DuplicateFinding | null => {
  const others = existing
    .filter((other) => other.id !== candidate.id)
    .map((other) => ({
      id: other.id,
      keys: new Set(identityReservationsOf(other).map((r) => r.key)),
    }));

  for (const reservation of identitiesOf(candidate).map(toReservation)) {
    const match = others.find((other) => other.keys.has(reservation.key));
    if (match !== undefined) {
      return { error: duplicateErrorOf(reservation.kind), existingId: match.id };
    }
  }
  return null;
};
