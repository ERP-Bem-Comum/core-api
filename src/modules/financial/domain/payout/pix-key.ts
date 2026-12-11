import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import * as Telephone from '../../../../shared/kernel/telephone.ts';

/** A largura do campo `G101` (Segmento B, colunas 128-226) na modalidade Pix. */
export const PIX_KEY_MAX_WIDTH = 99;

/** Os tipos de chave que o emissor sabe traduzir para o domínio `G100` (Forma de Iniciação). */
export const PAYABLE_PIX_KEY_TYPES = ['phone', 'email', 'cpf', 'cnpj', 'random-key'] as const;

/** O tipo de chave estreitado ao que é pagável. */
export type PayablePixKeyType = (typeof PAYABLE_PIX_KEY_TYPES)[number];

const payableKeyTypes: ReadonlySet<string> = new Set(PAYABLE_PIX_KEY_TYPES);

/** "O emissor sabe traduzir este tipo de chave?" — e SÓ isso. */
export const isPayablePixKeyType = (keyType: string): boolean => payableKeyTypes.has(keyType);

/** "Esta chave cabe no campo do arquivo?" */
export const pixKeyFitsField = (key: string): boolean => key.trim().length <= PIX_KEY_MAX_WIDTH;

const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;

const transmittedForm = (keyType: string, key: string): string | undefined => {
  if (keyType !== 'phone') return key;
  const telephone = Telephone.parse(key);
  return telephone.ok && Telephone.isMobile(telephone.value)
    ? Telephone.toE164(telephone.value)
    : undefined;
};

/**
 * A chave como ela vai para o arquivo: a de telefone em E.164, as demais como foram cadastradas.
 * @param keyType - Tipo da chave cadastrada.
 * @param key - Chave cadastrada.
 * @returns `ok` com a chave sem espaço nas pontas, a de telefone convertida para E.164;
 *   `'pix-key-malformed'` quando a de telefone não é celular válido, quando sobra caractere fora do
 *   ASCII imprimível ou quando a chave não cabe no campo.
 */
export const pixKeyForTransmission = (
  keyType: string,
  key: string,
): Result<string, 'pix-key-malformed'> => {
  const transmitted = transmittedForm(keyType, key.trim());
  if (transmitted === undefined) return err('pix-key-malformed');
  if (!PRINTABLE_ASCII.test(transmitted) || transmitted.length > PIX_KEY_MAX_WIDTH) {
    return err('pix-key-malformed');
  }
  return ok(transmitted);
};
