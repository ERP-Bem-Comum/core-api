import { CEDENTE_COMPANY_NAME } from '../../domain/cedente/company-name.ts';
import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { CedenteAccountId } from '../../domain/cedente/cedente-account-id.ts';
import type { RemittanceId } from '../../domain/remittance/remittance-id.ts';
import { create as createRemittance } from '../../domain/remittance/remittance.ts';
import { distinctPaymentDays } from '../../domain/remittance/payment-dates.ts';
import {
  checkCedenteRemittanceReadiness,
  type CedenteRemittanceGap,
} from '../../domain/cedente/remittance-eligibility.ts';
import { inscriptionType } from '../../domain/payout/inscription.ts';
import type { Remittance } from '../../domain/remittance/types.ts';
import type { RemittancePaymentData } from '../ports/remittance-payment-reader.ts';
import type { CedenteAccountStore } from '../ports/cedente-account-store.ts';
import type { RemittanceRepository } from '../ports/remittance-repository.ts';
import type { RemittancePaymentReader } from '../ports/remittance-payment-reader.ts';
import type { VanStoragePort } from '../ports/van-storage.ts';
import type { CnabRemittanceTranslator } from '../ports/cnab-remittance-translator.ts';
import type { UserRef } from '../../../../shared/kernel/user-ref.ts';
import type { ContentHasher } from '../../../../shared/ports/content-hasher.ts';
import { newUuid } from '../../../../shared/utils/id.ts';
import { projectTransmission } from '../../domain/timeline/projection.ts';
import type { DocumentId } from '../../domain/shared/document-id.ts';
import type { PayableId } from '../../domain/shared/payable-id.ts';

export type GenerateRemittanceDeps = Readonly<{
  cedenteAccounts: CedenteAccountStore;
  remittances: RemittanceRepository;
  payments: RemittancePaymentReader;
  translator: CnabRemittanceTranslator;
  storage: VanStoragePort;
  now: () => Date;
  newRemittanceId: () => RemittanceId;
  contentHasher: Pick<ContentHasher, 'sha256HexOfText'>;
}>;

export type GenerateRemittanceInput = Readonly<{
  cedenteAccountId: CedenteAccountId;
  payableIds: readonly string[];
  generatedBy: UserRef;
}>;

export type GeneratedRemittanceFile = Readonly<{
  remittanceId: RemittanceId;
  fileName: string;
  objectKey: string;
  nsa: number;
  totalCents: number;
  lineCount: number;
}>;

export type GenerateRemittanceOutput = Readonly<{
  files: readonly GeneratedRemittanceFile[];
}>;

export type GenerateRemittanceError =
  | 'remittance-empty-selection'
  | 'remittance-payables-already-held'
  | 'remittance-payments-unavailable'
  | 'document-not-approved'
  | 'remittance-mixed-payment-dates'
  | 'remittance-pix-requires-exclusive-file'
  | 'remittance-launch-form-unsupported'
  | CedenteRemittanceGap
  | 'remittance-nsa-unavailable'
  | 'remittance-file-name-failed'
  | 'remittance-build-failed'
  | 'remittance-malformed-file'
  | 'remittance-persist-failed'
  | 'remittance-upload-failed';

export const generateRemittance =
  (deps: GenerateRemittanceDeps) =>
  async (
    input: GenerateRemittanceInput,
  ): Promise<Result<GenerateRemittanceOutput, GenerateRemittanceError>> => {
    if (input.payableIds.length === 0) return err('remittance-empty-selection');

    const held = await deps.remittances.findHeldPayables(input.payableIds);
    if (!held.ok) return err('remittance-persist-failed');
    if (held.value.length > 0) return err('remittance-payables-already-held');

    const payments = await deps.payments.loadPayments(input.payableIds);
    if (!payments.ok) {
      return err(
        payments.error === 'document-not-approved'
          ? 'document-not-approved'
          : 'remittance-payments-unavailable',
      );
    }
    if (payments.value.length !== input.payableIds.length) {
      return err('remittance-payments-unavailable');
    }

    const days = distinctPaymentDays(payments.value.map((p) => p.paymentDate));
    if (days.length > 1) return err('remittance-mixed-payment-dates');

    const account = await deps.cedenteAccounts.findById(input.cedenteAccountId);
    if (!account.ok || account.value === null) return err('remittance-nsa-unavailable');

    const eligible = checkCedenteRemittanceReadiness(account.value);
    if (!eligible.ok) return err(eligible.error);

    const plan = deps.translator.planFiles({
      cedenteBankCode: account.value.bankCode,
      payments: payments.value,
    });
    if (!plan.ok) {
      switch (plan.error) {
        case 'cnab-launch-form-unsupported':
          return err('remittance-launch-form-unsupported');
        case 'cnab-pix-requires-exclusive-file':
          return err('remittance-pix-requires-exclusive-file');
        case 'cnab-file-name-failed':
        case 'cnab-translation-failed':
        case 'cnab-malformed-file':
        case 'cnab-convenio-missing':
        case 'cnab-convenio-overflow':
        case 'cnab-billet-party-unidentified':
        case 'cnab-pix-key-unrepresentable':
        case 'cnab-pix-key-type-unsupported':
        case 'cnab-inscription-alphanumeric-unsupported':
          return err('remittance-build-failed');
      }
    }

    const generatedAt = deps.now();

    const cedente = {
      bankCode: account.value.bankCode,
      documentType: inscriptionType(account.value.document),
      document: account.value.document,
      convenio: account.value.convenio,
      agency: account.value.agency,
      agencyDigit: account.value.agencyDigit ?? '',
      accountNumber: account.value.accountNumber,
      accountDigit: account.value.accountDigit,
      accountAgencyDigit: '',
      companyName: CEDENTE_COMPANY_NAME,
      bankName: account.value.bankName ?? '',
    } as const;

    const prepared: {
      remittance: Remittance;
      content: string;
      fileName: string;
      nsa: number;
      totalCents: number;
      lineCount: number;
    }[] = [];

    for (const group of plan.value) {
      const filePayments: RemittancePaymentData[] = [];
      for (const index of group.paymentIndices) {
        const payment = payments.value[index];
        if (payment === undefined) return err('remittance-build-failed');
        filePayments.push(payment);
      }

      const nsa = await deps.cedenteAccounts.allocateNsa(input.cedenteAccountId);
      if (!nsa.ok) return err('remittance-nsa-unavailable');

      const translated = deps.translator.translate({
        cedente,
        nsa: nsa.value,
        generatedAt,
        payments: filePayments,
      });
      if (!translated.ok) {
        switch (translated.error) {
          case 'cnab-file-name-failed':
            return err('remittance-file-name-failed');
          case 'cnab-malformed-file':
            return err('remittance-malformed-file');
          case 'cnab-launch-form-unsupported':
            return err('remittance-launch-form-unsupported');
          case 'cnab-convenio-missing':
            return err('cedente-convenio-missing');
          case 'cnab-convenio-overflow':
            return err('cedente-convenio-too-long');
          case 'cnab-billet-party-unidentified':
          case 'cnab-pix-key-unrepresentable':
          case 'cnab-pix-key-type-unsupported':
            return err('remittance-payments-unavailable');
          case 'cnab-inscription-alphanumeric-unsupported':
          case 'cnab-translation-failed':
            return err('remittance-build-failed');
          case 'cnab-pix-requires-exclusive-file':
            return err('remittance-pix-requires-exclusive-file');
        }
      }

      const payables = filePayments.map((payment, index) => ({
        payableId: payment.payableId,
        documentId: payment.documentId,
        yourNumber: translated.value.yourNumbers[index] ?? '',
      }));

      const remittance = createRemittance({
        id: deps.newRemittanceId(),
        cedenteAccountId: input.cedenteAccountId,
        nsa: nsa.value,
        fileName: translated.value.fileName,
        contentHash: deps.contentHasher.sha256HexOfText(translated.value.content),
        payables,
        generatedAt: generatedAt.toISOString(),
      });
      if (!remittance.ok) return err('remittance-build-failed');

      prepared.push({
        remittance: remittance.value,
        content: translated.value.content,
        fileName: translated.value.fileName,
        nsa: nsa.value,
        totalCents: translated.value.totalCents,
        lineCount: translated.value.lineCount,
      });
    }

    const transmittedEvents = prepared.flatMap(({ remittance, nsa, fileName }) =>
      remittance.payables.map((p) => ({
        type: 'PayableTransmitted' as const,
        documentId: p.documentId,
        payableId: p.payableId,
        remittanceId: remittance.id,
        nsa,
        fileName,
        occurredAt: generatedAt,
      })),
    );

    const transmittedTimeline = prepared.flatMap(({ remittance, nsa }) => {
      const eventId = newUuid();
      return remittance.payables.map((p) =>
        projectTransmission({
          eventId,
          documentId: p.documentId as unknown as DocumentId,
          payableId: p.payableId as unknown as PayableId,
          nsa,
          yourNumber: p.yourNumber,
          actor: input.generatedBy,
          occurredAt: generatedAt,
        }),
      );
    });

    const persisted = await deps.remittances.createAll(
      prepared.map((p) => p.remittance),
      transmittedEvents,
      transmittedTimeline,
    );
    if (!persisted.ok) {
      switch (persisted.error) {
        case 'remittance-payables-already-held':
          return err('remittance-payables-already-held');
        case 'remittance-payable-not-approved':
          return err('document-not-approved');
        case 'remittance-repository-unavailable':
        case 'remittance-not-found':
          return err('remittance-persist-failed');
      }
    }

    const files: GeneratedRemittanceFile[] = [];
    let anyUploadFailed = false;

    for (const file of prepared) {
      const uploaded = await deps.storage.putRemittance(file.fileName, file.content);

      if (!uploaded.ok) {
        anyUploadFailed = true;
        continue;
      }

      files.push({
        remittanceId: file.remittance.id,
        fileName: file.fileName,
        objectKey: uploaded.value,
        nsa: file.nsa,
        totalCents: file.totalCents,
        lineCount: file.lineCount,
      });
    }

    if (anyUploadFailed) return err('remittance-upload-failed');

    return ok({ files });
  };
