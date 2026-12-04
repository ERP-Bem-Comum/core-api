import { ok, err } from '#src/shared/primitives/result.ts';
import type { GeneralReportReader } from '#src/modules/financial/public-api/index.ts';
import type {
  ContractorReadPort,
  BankAccount,
  PixKey,
} from '#src/modules/partners/public-api/index.ts';
import type { ContractNumberReadPort } from '#src/modules/contracts/public-api/index.ts';
import type {
  GeneralReportReadPort,
  GeneralReportReadError,
  GeneralReportRow,
} from '../../application/ports/general-report-read.ts';

export type GeneralReportContractorRead = Pick<
  ContractorReadPort,
  'getFinancierView' | 'getCollaboratorView' | 'getSupplierView'
>;

export type GeneralReportContractNumberRead = ContractNumberReadPort['resolveContractNumbers'];

type BankData = Readonly<{ pixKey: PixKey | null; bankAccount: BankAccount | null }>;
const NO_BANK: BankData = { pixKey: null, bankAccount: null };

export const GeneralReportReadFromFinancial = (
  listReport: GeneralReportReader['list'],
  contractorRead: GeneralReportContractorRead,
  resolveContractNumbers: GeneralReportContractNumberRead,
): GeneralReportReadPort => ({
  list: async (filter, pagination, options) => {
    const listed = await listReport(filter, pagination);
    if (!listed.ok) return err<GeneralReportReadError>('general-report-read-unavailable');
    const page = listed.value;

    const contractRefs = [
      ...new Set(
        page.items.map((row) => row.contractRef).filter((ref): ref is string => ref !== null),
      ),
    ];
    const numbersR = await resolveContractNumbers(contractRefs);
    const contractNumbers: ReadonlyMap<string, string> = numbersR.ok ? numbersR.value : new Map();

    const financierNames = new Map<string, string | null>();
    const collaboratorNames = new Map<string, string | null>();
    const supplierBank = new Map<string, BankData>();

    for (const row of page.items) {
      if (
        row.payeeKind === 'financier' &&
        row.supplierRef !== null &&
        !financierNames.has(row.supplierRef)
      ) {
        const view = await contractorRead.getFinancierView(row.supplierRef);
        financierNames.set(
          row.supplierRef,
          view.ok && view.value !== null ? view.value.name : null,
        );
      }
      if (
        row.payeeKind === 'collaborator' &&
        row.supplierRef !== null &&
        !collaboratorNames.has(row.supplierRef)
      ) {
        const view = await contractorRead.getCollaboratorView(row.supplierRef);
        collaboratorNames.set(
          row.supplierRef,
          view.ok && view.value !== null ? view.value.name : null,
        );
      }
      if (
        options.includeBankData &&
        row.payeeKind === 'supplier' &&
        row.supplierRef !== null &&
        !supplierBank.has(row.supplierRef)
      ) {
        const view = await contractorRead.getSupplierView(row.supplierRef);
        supplierBank.set(
          row.supplierRef,
          view.ok && view.value !== null
            ? { pixKey: view.value.pixKey, bankAccount: view.value.bankAccount }
            : NO_BANK,
        );
      }
    }

    const items: GeneralReportRow[] = page.items.map((row) => {
      const bank =
        options.includeBankData && row.payeeKind === 'supplier' && row.supplierRef !== null
          ? (supplierBank.get(row.supplierRef) ?? NO_BANK)
          : NO_BANK;
      return {
        ...row,
        financierName:
          row.payeeKind === 'financier' && row.supplierRef !== null
            ? (financierNames.get(row.supplierRef) ?? null)
            : null,
        collaboratorName:
          row.payeeKind === 'collaborator' && row.supplierRef !== null
            ? (collaboratorNames.get(row.supplierRef) ?? null)
            : null,
        pixKey: bank.pixKey,
        bankAccount: bank.bankAccount,
        contractNumber:
          row.contractRef !== null ? (contractNumbers.get(row.contractRef) ?? null) : null,
      };
    });

    return ok({ ...page, items });
  },
});
