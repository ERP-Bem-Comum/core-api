import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import type {
  CnabRemittanceTranslator,
  CnabTranslateError,
  RemittanceCedenteData,
  RemittancePayeeData,
  RemittancePaymentInput,
  TranslateRemittanceInput,
} from '../ports/cnab-remittance-translator.ts';
import type { VanObjectKey, VanStorageError, VanStoragePort } from '../ports/van-storage.ts';

export type UploadSandboxRemittanceDeps = Readonly<{
  translator: CnabRemittanceTranslator;
  /**
   * Só `putSandbox`, e não o `VanStoragePort` inteiro.
   *
   * Receber o port completo daria a este use case acesso a `putRemittance` — o método que enfileira
   * pagamento no banco. Nada no código de hoje o chamaria, mas a próxima pessoa a editar este
   * arquivo teria a porta ao alcance, e o compilador não teria nada a dizer. Recebendo uma função
   * só, gravar em `saida/` deixa de ser algo que este código *pode* fazer.
   */
  putSandbox: VanStoragePort['putSandbox'];
  now: () => Date;
}>;

export type UploadSandboxRemittanceError = CnabTranslateError | VanStorageError;

export type UploadSandboxRemittanceOutput = Readonly<{
  key: VanObjectKey;
  fileName: string;
  lineCount: number;
  batchCount: number;
  totalCents: number;
}>;

const SANDBOX_CONVENIO = '000000';

const SANDBOX_NSA = 999_999;

const SANDBOX_CEDENTE: RemittanceCedenteData = {
  bankCode: '237',
  documentType: '2',
  document: '00000000000000',
  convenio: SANDBOX_CONVENIO,
  agency: '00000',
  agencyDigit: '0',
  accountNumber: '0000000',
  accountDigit: '0',
  accountAgencyDigit: '0',
  companyName: 'EXERCICIO SANDBOX VAN',
  bankName: 'BRADESCO',
};

const SANDBOX_PAYEE: RemittancePayeeData = {
  name: 'FORNECEDOR EXERCICIO SANDBOX',
  documentType: '2',
  document: '00000000000000',
  bankCode: '001',
  agency: '00001',
  agencyDigit: '0',
  accountNumber: '0000123',
  accountDigit: '4',
};

/**
 * Os pagamentos do arquivo de exercício.
 *
 * `at` é a data de geração — a mesma que carimba o nome do arquivo —, e serve de base para a data de
 * pagamento de cada título.
 */
const buildSandboxPayments = (at: Date): readonly RemittancePaymentInput[] => [
  {
    route: 'transfer',
    payee: SANDBOX_PAYEE,
    valueCents: 12_345,
    paymentDate: at,
  },
];

const buildSandboxInput = (at: Date): TranslateRemittanceInput => ({
  cedente: SANDBOX_CEDENTE,
  nsa: SANDBOX_NSA,
  generatedAt: at,
  payments: buildSandboxPayments(at),
});

export const uploadSandboxRemittance =
  (deps: UploadSandboxRemittanceDeps) =>
  async (): Promise<Result<UploadSandboxRemittanceOutput, UploadSandboxRemittanceError>> => {
    const at = deps.now();

    const translated = deps.translator.translate(buildSandboxInput(at));
    if (!translated.ok) return err(translated.error);

    const stored = await deps.putSandbox(translated.value.fileName, translated.value.content);
    if (!stored.ok) return err(stored.error);

    return ok({
      key: stored.value,
      fileName: translated.value.fileName,
      lineCount: translated.value.lineCount,
      batchCount: translated.value.batchCount,
      totalCents: translated.value.totalCents,
    });
  };
