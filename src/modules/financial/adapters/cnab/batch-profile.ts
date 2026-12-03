import { ok, err, type Result } from '../../../../shared/primitives/result.ts';
import { hasRemittanceIssuer, type RouteWithIssuer } from '../../domain/payout/van-routes.ts';

export type ProfiledPayment =
  | Readonly<{ route: 'transfer'; payeeBankCode: string }>
  | Readonly<{ route: 'pix' }>
  | Readonly<{ route: 'tax-guide' }>
  | Readonly<{ route: 'billet'; barcode: string }>;

export type CnabBatchProfile = Readonly<{
  serviceType: string;
  launchForm: string;
  batchLayoutVersion: string;
  paymentIndicator: string | null;
}>;

export type BatchProfileError =
  | 'remittance-launch-form-unsupported'
  | 'remittance-billet-bank-unreadable'
  | 'remittance-payee-bank-unreadable';

const SERVICE_SUPPLIER_PAYMENT = '20';
const LAUNCH_CREDIT_CURRENT_ACCOUNT = '01';
const LAUNCH_TED_OTHER_HOLDER = '41';
const LAUNCH_BILLET_OWN_BANK = '30';
const LAUNCH_BILLET_OTHER_BANK = '31';
const BATCH_LAYOUT_PAYMENTS = '045';
const BATCH_LAYOUT_COLLECTION = '040';
const PAYMENT_INDICATOR_DEFAULT = '01';

const CLEARING_TED = '018';
const CLEARING_PIX = '009';
const CLEARING_NONE = '000';
const TED_LAUNCH_FORMS: ReadonlySet<string> = new Set(['03', '41', '43']);

export const LAUNCH_PIX_TRANSFER = '45';

/**
 * TODA forma de lançamento que este emissor pode escrever num arquivo.
 *
 * Existe para ser CONFERIDA DE FORA — a borda HTTP traduz cada código num rótulo legível para a tela
 * de confirmação, e sem uma lista a lacuna só aparece como número cru no lugar do nome. Foi assim
 * que a `45` chegou à validação sem rótulo: quatro formas tinham tradução, ninguém contou a quinta,
 * e o arquivo estava certo o tempo todo — o que faltava era do lado da tela.
 *
 * ⚠️ Acrescentar forma nova AQUI é parte de emiti-la, não um passo separado. Quem esquecer verá o
 * teste de rótulos falhar, que é o ponto de a lista existir.
 */
export const LAUNCH_FORMS = [
  LAUNCH_CREDIT_CURRENT_ACCOUNT,
  LAUNCH_TED_OTHER_HOLDER,
  LAUNCH_BILLET_OWN_BANK,
  LAUNCH_BILLET_OTHER_BANK,
  LAUNCH_PIX_TRANSFER,
] as const;

export const clearingHouseFor = (launchForm: string): string => {
  if (TED_LAUNCH_FORMS.has(launchForm)) return CLEARING_TED;
  if (launchForm === LAUNCH_PIX_TRANSFER) return CLEARING_PIX;
  return CLEARING_NONE;
};

const TED_PURPOSE_SUPPLIER_PAYMENT = '00005';

export const tedPurposeFor = (launchForm: string): string | null =>
  TED_LAUNCH_FORMS.has(launchForm) ? TED_PURPOSE_SUPPLIER_PAYMENT : null;

const PAYEE_ACCOUNT_TYPE_CHECKING = 'CC';

export const complementPurposeFor = (launchForm: string): string | null =>
  TED_LAUNCH_FORMS.has(launchForm) ? PAYEE_ACCOUNT_TYPE_CHECKING : null;

const FILE_GROUP_DEFAULT = 'default';
const FILE_GROUP_PIX = 'pix';

export const fileGroupFor = (launchForm: string): string =>
  launchForm === LAUNCH_PIX_TRANSFER ? FILE_GROUP_PIX : FILE_GROUP_DEFAULT;

const PIX_FILE_IDENTIFICATION = 'PIX';

export const pixIdentificationFor = (fileGroup: string): string | null =>
  fileGroup === FILE_GROUP_PIX ? PIX_FILE_IDENTIFICATION : null;

/**
 * Este grupo de arquivo é o do Pix?
 *
 * Predicado, e não a constante exportada, porque quem pergunta não precisa saber que o grupo é a
 * string `'pix'` — precisa saber que aquele arquivo é de Pix. Exportar o valor cru convidaria o
 * chamador a comparar por conta própria, e a segunda comparação é onde a régua diverge.
 *
 * Existe para a CA4 da #948: o Pix sai em remessa EXCLUSIVA, então a partição precisa reconhecê-lo
 * para recusar a seleção mista — enquanto as demais modalidades continuam se repartindo em silêncio,
 * que é o comportamento validado em produção.
 */
export const isPixFileGroup = (fileGroup: string): boolean => fileGroup === FILE_GROUP_PIX;

const BANK_CODE_LENGTH = 3;
const readIssuerBank = (barcode: string): string | null => {
  const prefix = barcode.slice(0, BANK_CODE_LENGTH);
  return /^\d{3}$/.test(prefix) ? prefix : null;
};

export const normalizeBankCode = (raw: string): string | null => {
  const trimmed = raw.trim();
  return /^\d{1,3}$/.test(trimmed) ? trimmed.padStart(BANK_CODE_LENGTH, '0') : null;
};

const BATCH_KEY_SEPARATOR = ':';

export const batchKeyFor = (
  isTransfer: boolean,
  launchForm: string,
  payeeBankCode: string | null,
): string => {
  if (!isTransfer) return launchForm;

  const payeeBank = payeeBankCode === null ? null : normalizeBankCode(payeeBankCode);
  return `${launchForm}${BATCH_KEY_SEPARATOR}${payeeBank ?? String(payeeBankCode)}`;
};

type IssuablePayment = Extract<ProfiledPayment, { route: RouteWithIssuer }>;

const isIssuable = (payment: ProfiledPayment): payment is IssuablePayment =>
  hasRemittanceIssuer(payment.route);

export const batchProfileFor = (
  payment: ProfiledPayment,
  cedenteBankCode: string,
): Result<CnabBatchProfile, BatchProfileError> => {
  if (!isIssuable(payment)) return err('remittance-launch-form-unsupported');

  switch (payment.route) {
    case 'transfer': {
      const payeeBank = normalizeBankCode(payment.payeeBankCode);
      if (payeeBank === null) return err('remittance-payee-bank-unreadable');

      const launchForm =
        payeeBank === normalizeBankCode(cedenteBankCode)
          ? LAUNCH_CREDIT_CURRENT_ACCOUNT
          : LAUNCH_TED_OTHER_HOLDER;

      return ok({
        serviceType: SERVICE_SUPPLIER_PAYMENT,
        launchForm,
        batchLayoutVersion: BATCH_LAYOUT_PAYMENTS,
        paymentIndicator: PAYMENT_INDICATOR_DEFAULT,
      });
    }

    case 'billet': {
      const issuer = readIssuerBank(payment.barcode);
      if (issuer === null) return err('remittance-billet-bank-unreadable');

      return ok({
        serviceType: SERVICE_SUPPLIER_PAYMENT,
        launchForm: issuer === cedenteBankCode ? LAUNCH_BILLET_OWN_BANK : LAUNCH_BILLET_OTHER_BANK,
        batchLayoutVersion: BATCH_LAYOUT_COLLECTION,
        paymentIndicator: null,
      });
    }

    case 'pix': {
      return ok({
        serviceType: SERVICE_SUPPLIER_PAYMENT,
        launchForm: LAUNCH_PIX_TRANSFER,
        batchLayoutVersion: BATCH_LAYOUT_PAYMENTS,
        paymentIndicator: PAYMENT_INDICATOR_DEFAULT,
      });
    }
  }
};
