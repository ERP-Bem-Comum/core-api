import { type Result, ok, err } from '../../../../shared/primitives/result.ts';

import * as ReconciliationPeriodId from '../../domain/reconciliation/reconciliation-period-id.ts';
import * as CedenteAccountId from '../../domain/cedente/cedente-account-id.ts';
import type {
  ReconciliationPeriodStore,
  ReconciliationPeriodStoreError,
} from '../ports/reconciliation-period-store.ts';
import type {
  BankStatementRepository,
  BankStatementRepositoryError,
} from '../ports/bank-statement-repository.ts';
import type {
  ReconciliationRepository,
  ReconciliationRepositoryError,
} from '../ports/reconciliation-repository.ts';
import type {
  PayableDocumentView,
  PayableDocumentViewError,
  PayableDocumentRow,
} from '../ports/payable-document-view.ts';
import type { CategoryReadPort, CategoryReadError } from '../ports/category-read.ts';
import type { CostCenterReadPort, CostCenterReadError } from '../ports/cost-center-read.ts';
import type { SupplierViewStore, SupplierViewStoreError } from '../ports/supplier-view-store.ts';
import type {
  CedenteAccountStore,
  CedenteAccountStoreError,
} from '../ports/cedente-account-store.ts';
import type { NiboExporter, NiboExportRow } from '../ports/nibo-exporter.ts';
import type { ManualEntry, Reconciliation } from '../../domain/reconciliation/types.ts';
import type { Movement } from '../../domain/statement/types.ts';
import { type PayeeKind, isPayeeKind } from '../../domain/document/types.ts';

export type ExportReconciliationNiboDeps = Readonly<{
  periodStore: Pick<ReconciliationPeriodStore, 'findById'>;
  statements: Pick<BankStatementRepository, 'listTransactionsByPeriod'>;
  reconciliationRepo: Pick<ReconciliationRepository, 'findActiveByTransaction'>;
  payableDocView: PayableDocumentView;
  categoryRead: CategoryReadPort;
  costCenterRead: CostCenterReadPort;
  supplierViewStore: Pick<SupplierViewStore, 'get'>;
  cedenteStore: Pick<CedenteAccountStore, 'findById'>;
  niboExporter: NiboExporter;
}>;

export type ExportReconciliationNiboInput =
  | Readonly<{ by: 'period'; periodId: string }>
  | Readonly<{ by: 'range'; debitAccountRef: string; periodStart: Date; periodEnd: Date }>;

export type ExportReconciliationNiboOutput = Readonly<{ content: string }>;

export type ExportReconciliationNiboError =
  | 'reconciliation-period-id-invalid'
  | 'reconciliation-period-not-found'
  | ReconciliationPeriodStoreError
  | BankStatementRepositoryError
  | ReconciliationRepositoryError
  | PayableDocumentViewError
  | CategoryReadError
  | CostCenterReadError
  | SupplierViewStoreError
  | CedenteAccountStoreError;

type ExportTriple = Readonly<{ debitAccountRef: string; periodStart: Date; periodEnd: Date }>;

const resolveTriple = async (
  input: ExportReconciliationNiboInput,
  periodStore: Pick<ReconciliationPeriodStore, 'findById'>,
): Promise<
  Result<
    ExportTriple,
    | 'reconciliation-period-id-invalid'
    | 'reconciliation-period-not-found'
    | ReconciliationPeriodStoreError
  >
> => {
  if (input.by === 'range') {
    return ok({
      debitAccountRef: input.debitAccountRef,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
    });
  }
  const idR = ReconciliationPeriodId.rehydrate(input.periodId);
  if (!idR.ok) return err('reconciliation-period-id-invalid');
  const periodR = await periodStore.findById(idR.value);
  if (!periodR.ok) return err(periodR.error);
  if (periodR.value === null) return err('reconciliation-period-not-found');
  const { debitAccountRef, periodStart, periodEnd } = periodR.value;
  return ok({ debitAccountRef, periodStart, periodEnd });
};

const PAYEE_KIND_TO_CONTACT_TYPE: Record<PayeeKind, string> = {
  supplier: 'Fornecedor',
  collaborator: 'Funcionário',
  financier: 'Sócio',
  act: 'Fornecedor',
};

const contactTypeOf = (raw: string | null): string =>
  raw !== null && isPayeeKind(raw) ? PAYEE_KIND_TO_CONTACT_TYPE[raw] : '';

const signed = (cents: number, movement: Movement): number =>
  movement === 'Debit' ? -Math.abs(cents) : Math.abs(cents);

const parseCompetencia = (raw: string | null): Date | null => {
  if (raw === null) return null;
  const match = /^(\d{4})-(\d{2})$/.exec(raw);
  if (match === null) return null;
  const [, year, month] = match;
  if (year === undefined || month === undefined) return null;
  const monthNum = Number(month);
  if (monthNum < 1 || monthNum > 12) return null;
  return new Date(Date.UTC(Number(year), monthNum - 1, 1));
};

const lookup = (names: ReadonlyMap<string, string>, ref: string | null | undefined): string =>
  ref == null ? '' : (names.get(ref) ?? '');

const favorecido = (resolved: string, payeeName: string): string =>
  resolved !== '' ? resolved : payeeName;

const formatAccountData = (
  a: Readonly<{
    bankCode: string;
    bankName?: string;
    agency: string;
    accountNumber: string;
    accountDigit: string;
  }>,
): string => {
  const banco =
    a.bankName !== undefined && a.bankName !== '' ? `${a.bankCode} ${a.bankName}` : a.bankCode;
  const conta = a.accountDigit !== '' ? `${a.accountNumber}-${a.accountDigit}` : a.accountNumber;
  return `Banco ${banco} · Ag ${a.agency} · Conta ${conta}`;
};

const TRANSFER_TYPES: ReadonlySet<ManualEntry['type']> = new Set([
  'Transfer',
  'Investment',
  'Redemption',
]);

export const exportReconciliationNibo =
  (deps: ExportReconciliationNiboDeps) =>
  async (
    input: ExportReconciliationNiboInput,
  ): Promise<Result<ExportReconciliationNiboOutput, ExportReconciliationNiboError>> => {
    const tripleR = await resolveTriple(input, deps.periodStore);
    if (!tripleR.ok) return err(tripleR.error);
    const { debitAccountRef, periodStart, periodEnd } = tripleR.value;

    const txsR = await deps.statements.listTransactionsByPeriod(
      debitAccountRef,
      periodStart,
      periodEnd,
    );
    if (!txsR.ok) return err(txsR.error);

    const recByTx = new Map<string, Reconciliation>();
    for (const tx of txsR.value) {
      if (tx.reconciliationStatus === 'Pending') continue;
      const recR = await deps.reconciliationRepo.findActiveByTransaction(tx.id);
      if (!recR.ok) return err(recR.error);
      if (recR.value === null) continue;
      recByTx.set(String(tx.id), recR.value);
    }

    const payableIds = [...recByTx.values()].flatMap((rec) =>
      rec.items.map((i) => String(i.payableId)),
    );
    const docsR = await deps.payableDocView.findByPayableIds(payableIds);
    if (!docsR.ok) return err(docsR.error);
    const docByPayable = new Map<string, PayableDocumentRow>(
      docsR.value.map((d) => [d.payableId, d]),
    );

    const catsR = await deps.categoryRead.list();
    if (!catsR.ok) return err(catsR.error);
    const categoryName = new Map<string, string>(catsR.value.map((c) => [c.id, c.name]));

    const ccR = await deps.costCenterRead.list();
    if (!ccR.ok) return err(ccR.error);
    const costCenterName = new Map<string, string>(ccR.value.map((c) => [c.id, c.name]));

    const supplierCache = new Map<string, string>();
    const resolveSupplier = async (
      ref: string | null,
    ): Promise<Result<string, SupplierViewStoreError>> => {
      if (ref === null) return ok('');
      const cached = supplierCache.get(ref);
      if (cached !== undefined) return ok(cached);
      const r = await deps.supplierViewStore.get(ref);
      if (!r.ok) return err(r.error);
      const name = r.value?.name ?? '';
      supplierCache.set(ref, name);
      return ok(name);
    };

    const accountCache = new Map<string, string>();
    const resolveAccount = async (
      ref: string | null,
    ): Promise<Result<string, CedenteAccountStoreError>> => {
      if (ref === null) return ok('');
      const cached = accountCache.get(ref);
      if (cached !== undefined) return ok(cached);
      const refIdR = CedenteAccountId.rehydrate(ref);
      if (!refIdR.ok) return ok('');
      const r = await deps.cedenteStore.findById(refIdR.value);
      if (!r.ok) return err(r.error);
      const data = r.value === null ? '' : formatAccountData(r.value);
      accountCache.set(ref, data);
      return ok(data);
    };

    const periodAccountR = await resolveAccount(debitAccountRef);
    if (!periodAccountR.ok) return err(periodAccountR.error);
    const periodAccount = periodAccountR.value;

    const rows: NiboExportRow[] = [];
    for (const tx of txsR.value) {
      const rec = recByTx.get(String(tx.id));
      if (rec === undefined) {
        if (tx.reconciliationStatus === 'Pending') {
          rows.push({
            transactionType: 'Lançamento',
            contactName: tx.payeeName,
            description: tx.memo,
            category: '',
            valueCents: signed(tx.valueCents, tx.movement),
            dueDate: null,
            forecastDate: null,
            competencia: null,
            costCenter: '',
            favorite: 'Não',
            contactType: '',
            reference: '',
            account: periodAccount,
            paymentDate: tx.date,
            annotation: '',
          });
        }
        continue;
      }
      const manualEntry = rec.manualEntry;
      if (manualEntry !== null && TRANSFER_TYPES.has(manualEntry.type)) {
        const accountR =
          manualEntry.type === 'Transfer'
            ? await resolveAccount(manualEntry.destinationAccountRef)
            : ok(manualEntry.productLabel ?? '');
        if (!accountR.ok) return err(accountR.error);
        rows.push({
          transactionType: 'Transferência',
          contactName: '',
          description: manualEntry.description ?? '',
          category: '',
          valueCents: signed(manualEntry.valueCents, tx.movement),
          dueDate: null,
          forecastDate: null,
          competencia: null,
          costCenter: '',
          favorite: 'Não',
          contactType: '',
          reference: '',
          account: accountR.value,
          paymentDate: tx.date,
          annotation: '',
        });
        continue;
      }

      if (manualEntry !== null) {
        const contactR = await resolveSupplier(manualEntry.supplierRef);
        if (!contactR.ok) return err(contactR.error);
        rows.push({
          transactionType: 'Lançamento',
          contactName: favorecido(contactR.value, tx.payeeName),
          description: manualEntry.description ?? tx.memo,
          category: lookup(categoryName, manualEntry.categoryRef),
          valueCents: signed(manualEntry.valueCents, tx.movement),
          dueDate: null,
          forecastDate: null,
          competencia: null,
          costCenter: lookup(costCenterName, manualEntry.costCenterRef),
          favorite: 'Não',
          contactType: manualEntry.supplierRef !== null ? PAYEE_KIND_TO_CONTACT_TYPE.supplier : '',
          reference: manualEntry.documentNumber ?? '',
          account: periodAccount,
          paymentDate: tx.date,
          annotation: '',
        });
        continue;
      }

      for (const item of rec.items) {
        const doc = docByPayable.get(String(item.payableId)) ?? null;
        const contactR = await resolveSupplier(doc?.supplierRef ?? null);
        if (!contactR.ok) return err(contactR.error);
        rows.push({
          transactionType: 'Lançamento',
          contactName: favorecido(contactR.value, tx.payeeName),
          description: tx.memo,
          category: lookup(categoryName, doc?.categoryRef),
          valueCents: signed(item.reconciledValueCents, tx.movement),
          dueDate: doc?.dueDate ?? null,
          forecastDate: null,
          competencia: parseCompetencia(doc?.competencia ?? null),
          costCenter: lookup(costCenterName, doc?.costCenterRef),
          favorite: 'Não',
          contactType: contactTypeOf(doc?.payeeKind ?? null),
          reference: doc?.documentNumber ?? '',
          account: periodAccount,
          paymentDate: tx.date,
          annotation: '',
        });
      }
    }

    return ok({ content: deps.niboExporter.export(rows) });
  };
