import { metadataFor } from './document-type-metadata.ts';
import type { DraftDocument } from './types.ts';

/** Um campo do rascunho exigido para concluí-lo. */
export type DraftRequiredField =
  | 'type'
  | 'documentNumber'
  | 'supplier'
  | 'paymentMethod'
  | 'grossValue'
  | 'dueDate'
  | 'accessKey';

const ALWAYS_REQUIRED = [
  'type',
  'documentNumber',
  'supplier',
  'paymentMethod',
  'grossValue',
  'dueDate',
] as const satisfies readonly DraftRequiredField[];

const isBlank = (value: unknown): boolean =>
  value === null || (typeof value === 'string' && value.trim() === '');

/**
 * Os campos que faltam para o rascunho ser concluído.
 *
 * @param draft - rascunho a concluir
 * @returns os campos vazios, com a chave de acesso só quando o tipo a exige; vazio quando completo
 * @see tests/modules/financial/domain/document/draft-completeness.test.ts
 */
export const missingToSubmit = (draft: DraftDocument): readonly DraftRequiredField[] => {
  const missing: readonly DraftRequiredField[] = ALWAYS_REQUIRED.filter((field) =>
    isBlank(draft[field]),
  );
  const needsAccessKey = draft.type !== null && metadataFor(draft.type).accessKeyRequired;
  return needsAccessKey && isBlank(draft.accessKey) ? [...missing, 'accessKey'] : missing;
};
