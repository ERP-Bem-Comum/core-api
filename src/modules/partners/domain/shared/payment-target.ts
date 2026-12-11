import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { immutable } from '#src/shared/primitives/immutable.ts';
import * as Telephone from '#src/shared/kernel/telephone.ts';

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random-key';

export type BankAccount = Readonly<{
  bank: string;
  agency: string;
  accountNumber: string;
  checkDigit: string;
}>;

export type PixKey = Readonly<{
  keyType: PixKeyType;
  key: string;
}>;

export type PaymentTargetError = 'invalid-bank-account' | 'invalid-bank-agency' | 'invalid-pix-key';

export type BankAccountInput = Readonly<{
  bank: string;
  agency: string;
  accountNumber: string;
  checkDigit: string;
}>;

export type PixKeyInput = Readonly<{ keyType: string; key: string }>;

const PIX_KEY_TYPES: ReadonlySet<string> = new Set<PixKeyType>([
  'cpf',
  'cnpj',
  'email',
  'phone',
  'random-key',
]);

const AGENCY_RE = /^\d{4}(-?\d)?$/;

const PIX_KEY_MAX_LENGTH = 99;

const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;

const fitsRemittance = (key: string): boolean =>
  key.length <= PIX_KEY_MAX_LENGTH && PRINTABLE_ASCII.test(key);

const isBlank = (s: string): boolean => s.trim().length === 0;

export const createBankAccount = (
  input: BankAccountInput,
): Result<BankAccount, PaymentTargetError> => {
  if (isBlank(input.bank) || isBlank(input.agency) || isBlank(input.accountNumber)) {
    return err('invalid-bank-account');
  }
  if (!AGENCY_RE.test(input.agency.trim())) return err('invalid-bank-agency');
  return ok(
    immutable({
      bank: input.bank.trim(),
      agency: input.agency.trim(),
      accountNumber: input.accountNumber.trim(),
      checkDigit: input.checkDigit.trim(),
    }),
  );
};

/**
 * Reconstrói a chave Pix gravada, sem a régua de formato da entrada.
 * @param input - Tipo e chave lidos do armazenamento.
 * @returns `ok` com a chave sem espaço nas pontas; `'invalid-pix-key'` com tipo desconhecido ou chave
 *   em branco.
 */
export const rehydratePixKey = (input: PixKeyInput): Result<PixKey, PaymentTargetError> => {
  if (!PIX_KEY_TYPES.has(input.keyType) || isBlank(input.key)) return err('invalid-pix-key');
  return ok(immutable({ keyType: input.keyType as PixKeyType, key: input.key.trim() }));
};

const phoneKeyInE164 = (key: string): Result<string, PaymentTargetError> => {
  const telephone = Telephone.parse(key);
  return telephone.ok && Telephone.isMobile(telephone.value)
    ? ok(Telephone.toE164(telephone.value))
    : err('invalid-pix-key');
};

/**
 * Valida a chave Pix informada no cadastro.
 * @param input - Tipo e chave informados.
 * @returns `ok` com a chave sem espaço nas pontas, a de telefone em E.164; `'invalid-pix-key'` com
 *   tipo desconhecido, chave em branco, chave de telefone que não é celular válido, caractere fora do
 *   ASCII imprimível ou mais de 99 caracteres.
 */
export const createPixKey = (input: PixKeyInput): Result<PixKey, PaymentTargetError> => {
  if (!PIX_KEY_TYPES.has(input.keyType) || isBlank(input.key)) return err('invalid-pix-key');
  const keyType = input.keyType as PixKeyType;
  const key = keyType === 'phone' ? phoneKeyInE164(input.key) : ok(input.key.trim());
  if (!key.ok) return key;
  if (!fitsRemittance(key.value)) return err('invalid-pix-key');
  return ok(immutable({ keyType, key: key.value }));
};

/**
 * Diz se a chave gravada é uma que o cadastro recusaria e, por isso, o usuário precisa corrigir.
 * @param pixKey - Chave lida do armazenamento.
 * @returns `true` quando o cadastro recusaria a chave, como a de telefone que não é celular válido.
 */
export const pixKeyNeedsCorrection = (pixKey: PixKey): boolean => !createPixKey(pixKey).ok;
