import { ok, err, type Result } from '../../../../shared/primitives/result.ts';
import type {
  CnabRemittanceTranslator,
  CnabTranslateError,
  TranslateRemittanceInput,
  TranslatedRemittance,
} from '../../application/ports/cnab-remittance-translator.ts';
import { buildRemittanceFileName } from './remittance-file-name.ts';
import {
  buildRemittanceFile,
  planRemittanceFiles,
  type RemittanceFileError,
} from './remittance-file.ts';
import { inspectRemittanceFile } from './remittance-inspector.ts';

const translateErrorFor = (error: RemittanceFileError): CnabTranslateError => {
  switch (error) {
    case 'convenio-field-empty':
      return 'cnab-convenio-missing';
    case 'convenio-field-overflow':
      return 'cnab-convenio-overflow';
    case 'remittance-launch-form-unsupported':
      return 'cnab-launch-form-unsupported';
    case 'billet-party-unidentified':
      return 'cnab-billet-party-unidentified';
    case 'pix-key-unrepresentable':
      return 'cnab-pix-key-unrepresentable';
    case 'remittance-pix-key-type-unsupported':
      return 'cnab-pix-key-type-unsupported';
    case 'inscription-alphanumeric-unsupported':
      return 'cnab-inscription-alphanumeric-unsupported';
    case 'numeric-field-overflow':
    case 'numeric-field-invalid':
    case 'remittance-billet-bank-unreadable':
    case 'remittance-payee-bank-unreadable':
    case 'remittance-without-payments':
    case 'remittance-reference-overflow':
    case 'remittance-mixed-file-modalities':
      return 'cnab-translation-failed';
    case 'remittance-pix-requires-exclusive-file':
      return 'cnab-pix-requires-exclusive-file';
  }
};

export const createBradescoMultipagTranslator = (): CnabRemittanceTranslator => ({
  planFiles: (input) => {
    const plan = planRemittanceFiles(input.payments, input.cedenteBankCode);
    return plan.ok ? ok(plan.value) : err(translateErrorFor(plan.error));
  },

  translate: (
    input: TranslateRemittanceInput,
  ): Result<TranslatedRemittance, CnabTranslateError> => {
    const file = buildRemittanceFile({
      cedente: input.cedente,
      bankName: input.cedente.bankName,
      nsa: input.nsa,
      generatedAt: input.generatedAt,
      payments: input.payments,
    });
    if (!file.ok) return err(translateErrorFor(file.error));

    const fileName = buildRemittanceFileName({
      convenio: input.cedente.convenio,
      nsa: input.nsa,
      generatedAt: input.generatedAt,
    });
    if (!fileName.ok) return err('cnab-file-name-failed');

    if (inspectRemittanceFile(file.value.content).length > 0) return err('cnab-malformed-file');

    return ok({
      fileName: fileName.value,
      content: file.value.content,
      totalCents: file.value.totalCents,
      lineCount: file.value.lineCount,
      batchCount: file.value.batchCount,
      yourNumbers: file.value.yourNumbers,
    });
  },
});
