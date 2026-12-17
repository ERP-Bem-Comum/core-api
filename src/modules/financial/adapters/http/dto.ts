import type { TransactionReconciledTitles } from '../../application/use-cases/get-statement-reconciled-titles.ts';
import type { Money } from '../../../../shared/kernel/money.ts';
import type { Document } from '../../domain/document/types.ts';
import * as Competencia from '../../domain/document/competencia.ts';
import type { ParseDocumentOutput } from '../../application/use-cases/parse-document.ts';
import type { RemittancePreview } from '../../application/use-cases/preview-remittance.ts';
import type { GenerateRemittanceOutput } from '../../application/use-cases/generate-remittance.ts';
import type { DiscardRemittanceOutput } from '../../application/use-cases/discard-remittance.ts';
import type { Remittance } from '../../domain/remittance/types.ts';
import { documentIdsOf, payableIdsOf } from '../../domain/remittance/remittance.ts';
import type {
  ParseDocumentResponseDto,
  RemittancePreviewResponseDto,
  GenerateRemittanceResponseDto,
  DiscardRemittanceResponseDto,
  RemittanceListResponseDto,
  RemittanceDetailResponseDto,
} from './schemas.ts';
import type { DocumentListItem } from '../../domain/document/query.ts';
import type { Payables } from '../../domain/payable/types.ts';
import type { FinancialTimelineEntry } from '../../domain/timeline/types.ts';
import type { StatementTransaction } from '../../domain/statement/types.ts';
import type { StatementView } from '../../domain/statement/statement-view.ts';
import { criteriaBreakdown } from '../../domain/reconciliation/match-score.ts';
import type { Reconciliation } from '../../domain/reconciliation/types.ts';
import type { ReconciliationPeriod } from '../../domain/reconciliation/period.ts';
import type { Category } from '../../domain/category/category.ts';
import type { CostCenter } from '../../domain/cost-center/cost-center.ts';
import type { DocumentTypeMetadata } from '../../domain/document/document-type-metadata.ts';
import type { PayableView } from '../../domain/payable-view/types.ts';
import type { ProgramView } from '../../application/ports/program-read.ts';
import type { PaidPayableView } from '../../application/ports/payable-reconciliation-view.ts';
import type { PayableSummaryRow } from '../../application/ports/payable-summary-by-ids-view.ts';
import type { DocumentSummaryRow } from '../../application/ports/document-summary-by-ids-view.ts';
import type { MatchSuggestion } from '../../application/use-cases/suggest-matches.ts';
import type { CounterpartSuggestion } from '../../application/use-cases/suggest-counterpart-matches.ts';
import type { GetStatementSuggestionsOutput } from '../../application/use-cases/get-statement-suggestions.ts';
import type {
  AccountStatementResponseDto,
  TransactionReconciliationResponseDto,
  ReconciliationPeriodsResponseDto,
  StatementSuggestionsResponseDto,
  DocumentResponseDto,
  DocumentSummaryDto,
  DocumentTimelineResponseDto,
  PaidPayablesResponseDto,
  StatementTransactionsResponseDto,
  SuggestionsResponseDto,
  CounterpartSuggestionsResponseDto,
  CategoryResponseDto,
  CostCenterResponseDto,
  ProgramResponseDto,
  DocumentTypeMetadataResponseDto,
  RecentPaymentDto,
  NoContractSuppliersResponseDto,
  PayableBatchItemDto,
  DocumentBatchItemDto,
} from './schemas.ts';
import type { PayeeBankBlock } from './payee-bank-composition.ts';
import type { SupplierWithoutContractRow } from '../../public-api/suppliers-without-contract-projection.ts';
import type { DashboardCostCenterRow } from '../../public-api/dashboard-cost-centers-projection.ts';
import type { DashboardCostCentersResponseDto } from './schemas.ts';
import { calculateVariation, calculatePercentage } from '../../domain/dashboard/variation.ts';

/** Serializa Money (branded { cents: number }) como string de centavos. */
const moneyToCentsString = (cents: number): string => String(cents);

/** Categorias de referência (020 · US1) → DTO lean `{ id, name, group, parentId }`. */
export const categoriesToDto = (categories: readonly Category[]): CategoryResponseDto[] =>
  categories.map((c) => ({
    id: String(c.id),
    name: c.name,
    group: c.group,
    parentId: c.parentId,
    costCenterId: c.costCenterId,
  }));

/** Centros de custo de referência (020 · US2) → DTO lean `{ id, code, name }`. */
export const costCentersToDto = (costCenters: readonly CostCenter[]): CostCenterResponseDto[] =>
  costCenters.map((c) => ({ id: String(c.id), code: c.code, name: c.name }));

/** Programas (020 · US3) → DTO lean `{ id, name }` (passthrough da fonte canônica). */
export const programsToDto = (programs: readonly ProgramView[]): ProgramResponseDto[] =>
  programs.map((p) => ({ id: p.id, name: p.name }));

/** Catálogo de metadados por tipo de documento → DTO. */
export const documentTypeMetadataToDto = (
  list: readonly DocumentTypeMetadata[],
): DocumentTypeMetadataResponseDto[] =>
  list.map((m) => ({
    type: m.type,
    allowedRetentions: [...m.allowedRetentions],
    accessKeyRequired: m.accessKeyRequired,
    suggestedPaymentMethod: m.suggestedPaymentMethod,
  }));

/**
 * Widget "Últimos pagamentos" → DTO lean Top-N pagos `{payableId, documentId, supplierRef,
 * debitAccountRef, valueCents, paidAt}`.
 */
export const recentPaymentsToDto = (views: readonly PayableView[]): RecentPaymentDto[] =>
  views.map((v) => ({
    payableId: v.payableId,
    documentId: v.documentId,
    supplierRef: v.supplierRef,
    debitAccountRef: v.debitAccountRef,
    valueCents: moneyToCentsString(v.valueCents),
    paidAt: v.paidAt,
  }));

/** Widget "Fornecedores sem Contrato" → DTO envelope `{ suppliers: [...] }`. */
export const noContractSuppliersToDto = (
  rows: readonly SupplierWithoutContractRow[],
): NoContractSuppliersResponseDto => ({
  suppliers: rows.map((r) => ({
    supplierRef: r.supplierRef,
    name: r.name,
    totalCents: r.totalCents,
  })),
});

/** KPI "Despesas por Centro de Custo" — assembler PURO agregado→DTO. */
export const dashboardCostCentersToDto = (
  rows: readonly DashboardCostCenterRow[],
): DashboardCostCentersResponseDto => {
  const totalM1 = rows.reduce((acc, r) => acc + r.m1Cents, 0);
  const totalM2 = rows.reduce((acc, r) => acc + r.m2Cents, 0);
  const totalExpenses = totalM1;

  const withM1 = rows.filter((r) => r.m1Cents > 0);
  const sorted = [...withM1].sort((a, b) => {
    if (b.m1Cents !== a.m1Cents) return b.m1Cents - a.m1Cents;
    if (a.ref === b.ref) return 0;
    if (a.ref === null) return 1;
    if (b.ref === null) return -1;
    return a.ref.localeCompare(b.ref);
  });

  const distribution = sorted.map((r) => ({
    ref: r.ref,
    name: r.name,
    totalCents: r.m1Cents,
    percentage: totalExpenses === 0 ? 0 : (r.m1Cents * 100) / totalExpenses,
  }));

  const top = sorted[0];
  const topCostCenter =
    top === undefined ? null : { ref: top.ref, name: top.name, totalCents: top.m1Cents };

  return {
    totalExpenses,
    variation: {
      absoluteCents: calculateVariation(totalM1, totalM2).absoluteCents,
      percentage: calculatePercentage(totalM1, totalM2),
    },
    topCostCenter,
    distribution,
  };
};

/**
 * Item de POST /financial/payables:batch — resumo de título p/ o match card da Conciliação
 *, sem N+1.
 */
export const payableBatchItemToDto = (row: PayableSummaryRow): PayableBatchItemDto => ({
  ref: row.payableId,
  documentId: row.documentId,
  documentNumber: row.documentNumber,
  documentType: row.documentType,
  valueCents: moneyToCentsString(row.valueCents),
  dueDate: row.dueDate.toISOString().slice(0, 10),
  status: row.status,
  paymentMethod: row.paymentMethod,
  supplierRef: row.supplierRef,
  supplierName: row.supplierName,
  supplierDocument: row.supplierDocument,
});

/**
 * Item de POST /financial/documents:batch — resumo do documento p/ refs auxiliares do drawer
 * de Detalhe, sem N+1.
 */
export const documentBatchItemToDto = (row: DocumentSummaryRow): DocumentBatchItemDto => ({
  ref: row.documentId,
  documentNumber: row.documentNumber,
  type: row.type,
  status: row.status,
  supplierRef: row.supplierRef,
  supplierName: row.supplierName,
  supplierDocument: row.supplierDocument,
  netValueCents: row.netValueCents !== null ? moneyToCentsString(row.netValueCents) : null,
  dueDate: row.dueDate !== null ? row.dueDate.toISOString().slice(0, 10) : null,
});

type TaxLine<T extends string> = Readonly<{
  type: T;
  base: Money;
  rateBps: number;
  value: Money;
}>;

type TaxLineDto<T extends string> = Readonly<{
  type: T;
  baseCents: string;
  rateBps: number;
  valueCents: string;
}>;

type AdjustmentsDto = Pick<
  DocumentResponseDto,
  | 'sourceDiscountsCents'
  | 'discountsCents'
  | 'penaltyCents'
  | 'interestCents'
  | 'retentions'
  | 'registeredTaxes'
>;

const taxLineToDto = <T extends string>(line: TaxLine<T>): TaxLineDto<T> => ({
  type: line.type,
  baseCents: moneyToCentsString(line.base.cents),
  rateBps: line.rateBps,
  valueCents: moneyToCentsString(line.value.cents),
});

const adjustmentsToDto = (document: Document): AdjustmentsDto => ({
  sourceDiscountsCents: moneyToCentsString(document.sourceDiscounts?.cents ?? 0),
  discountsCents: moneyToCentsString(document.discounts?.cents ?? 0),
  penaltyCents: moneyToCentsString(document.penalty?.cents ?? 0),
  interestCents: moneyToCentsString(document.interest?.cents ?? 0),
  retentions: document.retentions.map(taxLineToDto),
  registeredTaxes: document.registeredTaxes.map(taxLineToDto),
});

/** Mapeia um StoredDocument (Document + Payables | null) para o DTO de resposta completo. */
export const documentToDto = (
  document: Document,
  payables: Payables | null,
  version: number,
  payeeBank: PayeeBankBlock | null = null,
): DocumentResponseDto => {
  const payableItems =
    payables === null
      ? []
      : [payables.parent, ...payables.children].map((p) => ({
          id: String(p.id),
          kind: p.kind,
          retentionType: p.retentionType ?? null,
          valueCents: moneyToCentsString(p.value.cents),
          status: p.status,
          paymentMethodChangedAt:
            p.paymentMethodChangedAt === null ? null : p.paymentMethodChangedAt.toISOString(),
        }));

  const ref = document.sourceFileRef;
  const rawFileName = ref === null ? '' : ref.key.slice(ref.key.lastIndexOf('/') + 1);
  const attachment =
    ref === null
      ? null
      : {
          fileName: rawFileName.length > 0 ? rawFileName : 'document',
          mimeType: ref.mimeType,
          sizeBytes: ref.sizeBytes,
          url: `/api/v2/financial/documents/${String(document.id)}/source-file`,
        };

  if (document.status === 'Draft') {
    return {
      id: String(document.id),
      status: document.status,
      documentNumber: document.documentNumber,
      series: document.series,
      type: document.type,
      supplierRef: document.supplier !== null ? String(document.supplier) : null,
      payeeKind: document.payeeKind,
      approverRef: document.approverRef,
      contractRef: document.contractRef,
      budgetPlanRef: document.budgetPlanRef,
      categoryRef: document.categoryRef,
      subcategoryRef: document.subcategoryRef,
      costCenterRef: document.costCenterRef,
      programRef: document.programRef,
      paymentMethod: document.paymentMethod,
      grossValueCents:
        document.grossValue !== null ? moneyToCentsString(document.grossValue.cents) : null,
      ...adjustmentsToDto(document),
      netValueCents: null,
      dueDate: document.dueDate !== null ? document.dueDate.toISOString().slice(0, 10) : null,
      issueDate: document.issueDate !== null ? document.issueDate.toISOString().slice(0, 10) : null,
      description: document.description,
      accessKey: document.accessKey,
      competencia:
        document.competencia === null ? null : Competencia.toString(document.competencia),
      contaDebitoRef: document.debitAccountRef,
      paymentDetail: document.paymentDetail,
      payables: payableItems,
      version,
      payeeBank,
      attachment,
    };
  }

  return {
    id: String(document.id),
    status: document.status,
    documentNumber: document.documentNumber,
    series: document.series,
    type: document.type,
    supplierRef: String(document.supplier),
    payeeKind: document.payeeKind,
    approverRef: document.approverRef,
    contractRef: document.contractRef,
    budgetPlanRef: document.budgetPlanRef,
    categoryRef: document.categoryRef,
    subcategoryRef: document.subcategoryRef,
    costCenterRef: document.costCenterRef,
    programRef: document.programRef,
    paymentMethod: document.paymentMethod,
    grossValueCents: moneyToCentsString(document.grossValue.cents),
    ...adjustmentsToDto(document),
    netValueCents: moneyToCentsString(document.netValue.cents),
    dueDate: document.dueDate.toISOString().slice(0, 10),
    issueDate: document.issueDate !== null ? document.issueDate.toISOString().slice(0, 10) : null,
    description: document.description,
    accessKey: document.accessKey,
    competencia: document.competencia === null ? null : Competencia.toString(document.competencia),
    contaDebitoRef: document.debitAccountRef,
    paymentDetail: document.paymentDetail,
    payables: payableItems,
    version,
    payeeBank,
    attachment,
  };
};

export const parseResultToDto = (output: ParseDocumentOutput): ParseDocumentResponseDto => {
  const r = output.result;
  return {
    resolvedVia: output.resolvedVia,
    supplierRef: output.supplierRef,
    supplierName: output.supplier?.legalName ?? null,
    supplierTaxId: output.supplier?.taxId ?? null,
    type: r?.type ?? null,
    documentNumber: r?.documentNumber ?? null,
    competencia: r?.competence != null ? Competencia.toString(r.competence) : null,
    issueDate: r?.issueDate != null ? r.issueDate.toISOString().slice(0, 10) : null,
    grossValueCents: r?.grossValue != null ? moneyToCentsString(r.grossValue.cents) : null,
    description: r?.description ?? null,
    retentions: (r?.retentions ?? []).map((x) => ({
      type: x.type,
      baseCents: moneyToCentsString(x.base.cents),
      rateBps: x.rateBps,
      valueCents: moneyToCentsString(x.value.cents),
    })),
  };
};

/** Mapeia o read-model leve `DocumentListItem` (findPaged) para o item da listagem. */
export const listItemToSummaryDto = (item: DocumentListItem): DocumentSummaryDto => ({
  id: item.id,
  status: item.status,
  documentNumber: item.documentNumber,
  type: item.type,
  supplierRef: item.supplierRef,
  series: item.series,
  grossValueCents: item.grossValue !== null ? moneyToCentsString(item.grossValue.cents) : null,
  paymentMethod: item.paymentMethod,
  contractRef: item.contractRef,
  netValueCents: item.netValue !== null ? moneyToCentsString(item.netValue.cents) : null,
  dueDate: item.dueDate !== null ? item.dueDate.toISOString().slice(0, 10) : null,
  issueDate: item.issueDate !== null ? item.issueDate.toISOString().slice(0, 10) : null,
  version: item.version,
  supplierName: item.supplierName,
  supplierDocument: item.supplierDocument,
});

/** Serializa a trilha por-campo (Time Travel) para o DTO de resposta. */
export const timelineToDto = (
  entries: readonly FinancialTimelineEntry[],
): DocumentTimelineResponseDto => ({
  entries: entries.map((entry) => ({
    eventType: entry.eventType,
    target: {
      kind: entry.target.kind,
      id: String(entry.target.id),
    },
    occurredAt: entry.occurredAt.toISOString(),
    actor: entry.actor !== null ? String(entry.actor) : null,
    reason: entry.reason,
    changes: entry.changes.map((c) => ({
      field: c.field,
      before: c.before,
      after: c.after,
    })),
  })),
});

/** Serializa as transações de um extrato (US1 conciliação) para o DTO de resposta. */
export const statementTransactionsToDto = (
  transactions: readonly StatementTransaction[],
): StatementTransactionsResponseDto => ({
  items: transactions.map((t) => ({
    id: String(t.id),
    fitid: String(t.fitid),
    date: t.date.toISOString(),
    movement: t.movement,
    entryType: t.entryType,
    payeeName: t.payeeName,
    memo: t.memo,
    valueCents: String(t.valueCents),
    balanceAfterCents: String(t.balanceAfterCents),
    reconciliationStatus: t.reconciliationStatus,
  })),
});

/** Serializa os títulos `Paid` (GET /payables?status=Paid). valueCents em string; dueDate ISO (data). */
export const paidPayablesToDto = (views: readonly PaidPayableView[]): PaidPayablesResponseDto => ({
  items: views.map((v) => ({
    id: v.id,
    documentId: v.documentId,
    valueCents: String(v.valueCents),
    dueDate: v.dueDate.toISOString().slice(0, 10),
    paymentMethod: v.paymentMethod,
    kind: v.kind === 'Child' ? ('Child' as const) : ('Parent' as const),
    programRef: v.programRef,
    budgetPlanRef: v.budgetPlanRef,
    costCenterRef: v.costCenterRef,
    categoryRef: v.categoryRef,
    subcategoryRef: v.subcategoryRef,
  })),
});

/** Serializa as sugestões de match (US2). score branded → number; band já é alta|media (baixa filtrada). */
export const suggestionsToDto = (
  suggestions: readonly MatchSuggestion[],
): SuggestionsResponseDto => ({
  suggestions: suggestions.map((s) => ({
    payableId: s.payableId,
    score: s.score,
    band: s.band,
    criteria: {
      payeeMatch: s.criteria.payeeMatch,
      exactValue: s.criteria.exactValue,
      dateD0: s.criteria.dateD0,
      memoRef: s.criteria.memoRef,
      supplierOpenCount: s.criteria.supplierOpenCount,
    },
    criteriaBreakdown: criteriaBreakdown(s.criteria).map((c) => ({
      criterion: c.criterion,
      weight: c.weight,
      result: c.result,
      detail: c.detail,
    })),
  })),
});

/** Serializa as sugestões de contrapartida. */
export const counterpartSuggestionsToDto = (
  suggestions: readonly CounterpartSuggestion[],
): CounterpartSuggestionsResponseDto => ({
  suggestions: suggestions.map((s) => ({
    counterpartId: s.counterpartId,
    originAccountRef: s.originAccountRef,
    valueCents: String(s.valueCents),
    expectedDate: s.expectedDate.toISOString(),
    score: s.score,
  })),
});

export type StatementInclude = Readonly<{
  companyName: string;
  titlesByTransaction: ReadonlyMap<string, TransactionReconciledTitles>;
}>;

type StatementLineReconciliationDto =
  AccountStatementResponseDto['days'][number]['lines'][number]['reconciliation'];

const lineReconciliationToDto = (
  found: TransactionReconciledTitles | undefined,
): StatementLineReconciliationDto =>
  found === undefined
    ? null
    : {
        reconciliationId: found.reconciliationId,
        titles: found.titles.map((title) => ({
          payableId: title.payableId,
          documentNumber: title.documentNumber,
          payeeName: title.payeeName,
          retentionType: title.retentionType,
          dueDate: title.dueDate === null ? null : title.dueDate.toISOString().slice(0, 10),
          reconciledValueCents: String(title.reconciledValueCents),
        })),
      };

/** Serializa o read-model do extrato. */
export const accountStatementToDto = (
  view: StatementView,
  include?: StatementInclude,
): AccountStatementResponseDto => ({
  openingBalanceCents: String(view.openingBalanceCents),
  closingBalanceCents: String(view.closingBalanceCents),
  counters: {
    all: view.counters.all,
    in: view.counters.in,
    out: view.counters.out,
    reconciled: view.counters.reconciled,
    pending: view.counters.pending,
  },
  days: view.days.map((d) => ({
    date: d.date,
    inCents: String(d.inCents),
    outCents: String(d.outCents),
    dayBalanceCents: String(d.dayBalanceCents),
    lines: d.lines.map((l) => ({
      id: l.id,
      date: l.date.toISOString(),
      movement: l.movement,
      entryType: l.entryType,
      payeeName: l.payeeName,
      memo: l.memo,
      valueCents: String(l.valueCents),
      runningBalanceCents: String(l.runningBalanceCents),
      reconciliationStatus: l.reconciliationStatus,
      ...(include !== undefined
        ? { reconciliation: lineReconciliationToDto(include.titlesByTransaction.get(l.id)) }
        : {}),
    })),
  })),
  ...(include !== undefined ? { companyName: include.companyName } : {}),
});

/** Serializa o detalhe da conciliação ativa de uma transação. */
export const transactionReconciliationToDto = (
  r: Reconciliation,
  reconciledByName: string | null = null,
  category: string | null = null,
  taxonomy: TransactionReconciliationResponseDto['taxonomy'] = null,
): TransactionReconciliationResponseDto => ({
  id: String(r.id),
  transactionId: String(r.transactionId),
  type: r.type,
  status: r.status,
  reconciledBy: r.audit.reconciledBy,
  reconciledByName,
  reconciledAt: r.audit.reconciledAt.toISOString(),
  differenceCents: r.difference !== null ? String(r.difference.valueCents) : null,
  items: r.items.map((i) => ({
    payableId: String(i.payableId),
    reconciledValueCents: String(i.reconciledValueCents),
  })),
  category,
  taxonomy,
});

/** Serializa os períodos de conciliação de uma conta. */
export const reconciliationPeriodsToDto = (
  periods: readonly ReconciliationPeriod[],
  names: ReadonlyMap<string, string | null> = new Map(),
): ReconciliationPeriodsResponseDto =>
  periods.map((p) => ({
    id: String(p.id),
    debitAccountRef: p.debitAccountRef,
    periodStart: p.periodStart.toISOString().slice(0, 10),
    periodEnd: p.periodEnd.toISOString().slice(0, 10),
    status: p.status,
    closedAt: p.closedAt !== null ? p.closedAt.toISOString() : null,
    closedBy: p.closedBy,
    closedByName: p.closedBy !== null ? (names.get(p.closedBy) ?? null) : null,
  }));

/** Serializa os palpites de topo por transação de um extrato. */
export const statementSuggestionsToDto = (
  out: GetStatementSuggestionsOutput,
): StatementSuggestionsResponseDto => ({
  items: out.items.map((i) => ({
    transactionId: i.transactionId,
    topBand: i.topBand,
    topScore: i.topScore,
  })),
});

/** Rótulo legível da forma de lançamento (G029), para a tela de confirmação. */
const LAUNCH_FORM_LABEL: Readonly<Record<string, string>> = {
  '01': 'Crédito em conta corrente',
  '30': 'Boleto do próprio banco',
  '31': 'Boleto de outro banco',
  '41': 'TED outra titularidade',
  '45': 'Pix Transferência',
};

export const remittancePreviewToDto = (
  preview: RemittancePreview,
): RemittancePreviewResponseDto => ({
  lines: preview.lines.map((l) => ({
    payableId: l.payableId,
    documentId: l.documentId,
    status: l.status,
    route: l.route,
    missing: [...l.missing],
    gaps: l.gaps.map((g) => ({ field: g.field, reason: g.reason })),
    valueCents: String(l.valueCents),
  })),
  readyCount: preview.readyCount,
  blockedCount: preview.blockedCount,
  noIssuerCount: preview.noIssuerCount,
  outOfVanCount: preview.outOfVanCount,
  notFoundCount: preview.notFoundCount,
  notApprovedCount: preview.notApprovedCount,
  transmittedCount: preview.transmittedCount,
  readyTotalCents: String(preview.readyTotalCents),
  blockedTotalCents: String(preview.blockedTotalCents),
  batches: preview.batches.map((b) => ({
    launchForm: b.launchForm,
    launchFormLabel: LAUNCH_FORM_LABEL[b.launchForm] ?? b.launchForm,
    payeeBankCode: b.payeeBankCode,
    count: b.count,
    totalCents: String(b.totalCents),
  })),
  unplannedCount: preview.unplannedCount,
  unplannedTotalCents: String(preview.unplannedTotalCents),
});

/** Serializa o resultado da geração. */
export const generatedRemittanceToDto = (
  out: GenerateRemittanceOutput,
): GenerateRemittanceResponseDto => ({
  files: out.files.map((f) => ({
    remittanceId: String(f.remittanceId),
    fileName: f.fileName,
    objectKey: f.objectKey,
    nsa: f.nsa,
    totalCents: String(f.totalCents),
    lineCount: f.lineCount,
  })),
});

/** Serializa o resultado do descarte. */
export const discardedRemittanceToDto = (
  out: DiscardRemittanceOutput,
): DiscardRemittanceResponseDto => ({
  remittanceId: out.remittanceId,
  releasedPayableIds: [...out.releasedPayableIds],
});

/** Serializa uma remessa para item de lista. */
export const remittanceToListItemDto = (
  r: Remittance,
): RemittanceListResponseDto['remittances'][number] => ({
  remittanceId: String(r.id),
  cedenteAccountId: String(r.cedenteAccountId),
  nsa: r.nsa,
  fileName: r.fileName,
  status: r.status,
  generatedAt: r.generatedAt,
  settledAt: r.settledAt ?? null,
  detail: r.detail ?? null,
  payableCount: r.payables.length,
});

/** Serializa uma remessa para o detalhe: o item + a lista de `documentIds` presos. */
export const remittanceToDetailDto = (r: Remittance): RemittanceDetailResponseDto => ({
  ...remittanceToListItemDto(r),
  payableIds: [...payableIdsOf(r)],
  documentIds: [...documentIdsOf(r)],
});
