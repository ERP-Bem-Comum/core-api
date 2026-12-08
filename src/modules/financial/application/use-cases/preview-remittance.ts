import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import {
  isApprovedForRemittance,
  isTransmittedToVan,
} from '../../domain/document/remittance-approval.ts';
import { checkPayoutReadiness } from '../../domain/payout/payout-readiness.ts';
import type { PayoutGap, PayoutField, VanRoute } from '../../domain/payout/types.ts';
import type { CedenteAccountId } from '../../domain/cedente/cedente-account-id.ts';
import type { CedenteAccountStore } from '../ports/cedente-account-store.ts';
import type {
  PlannablePayment,
  PlannedBatch,
  RemittanceBatchPlanner,
} from '../ports/remittance-batch-planner.ts';
import type {
  RemittancePreviewReader,
  RemittancePreviewRow,
} from '../ports/remittance-preview-reader.ts';

export type PreviewLineStatus =
  | 'ready'
  | 'blocked'
  | 'no-issuer'
  | 'out-of-van'
  | 'not-found'
  | 'not-approved'
  | 'transmitted';

export type RemittancePreviewLine = Readonly<{
  payableId: string;
  documentId: string | null;
  status: PreviewLineStatus;
  route: VanRoute | null;
  missing: readonly PayoutField[];
  gaps: readonly PayoutGap[];
  valueCents: number;
}>;

export type RemittancePreview = Readonly<{
  lines: readonly RemittancePreviewLine[];
  readyCount: number;
  blockedCount: number;
  noIssuerCount: number;
  outOfVanCount: number;
  notFoundCount: number;
  notApprovedCount: number;
  transmittedCount: number;
  readyTotalCents: number;
  blockedTotalCents: number;
  batches: readonly PlannedBatch[];
  unplannedCount: number;
  unplannedTotalCents: number;
}>;

export type PreviewRemittanceDeps = Readonly<{
  preview: RemittancePreviewReader;
  cedenteAccounts: CedenteAccountStore;
  batchPlanner: RemittanceBatchPlanner;
}>;

export type PreviewRemittanceInput = Readonly<{
  cedenteAccountId: CedenteAccountId;
  payableIds: readonly string[];
}>;

export type PreviewRemittanceError = 'remittance-preview-unavailable' | 'cedente-account-not-found';

const notFoundLine = (payableId: string): RemittancePreviewLine => ({
  payableId,
  documentId: null,
  status: 'not-found',
  route: null,
  missing: [],
  gaps: [],
  valueCents: 0,
});

const toPreviewLine = (row: RemittancePreviewRow): RemittancePreviewLine => {
  if (isTransmittedToVan(row.status)) {
    return {
      payableId: row.payableId,
      documentId: row.documentId,
      status: 'transmitted',
      route: null,
      missing: [],
      gaps: [],
      valueCents: row.valueCents,
    };
  }

  if (!isApprovedForRemittance(row.status)) {
    return {
      payableId: row.payableId,
      documentId: row.documentId,
      status: 'not-approved',
      route: null,
      missing: [],
      gaps: [],
      valueCents: row.valueCents,
    };
  }

  if (row.paymentMethod === null) {
    return {
      payableId: row.payableId,
      documentId: row.documentId,
      status: 'out-of-van',
      route: null,
      missing: [],
      gaps: [],
      valueCents: row.valueCents,
    };
  }

  const readiness = checkPayoutReadiness({
    paymentMethod: row.paymentMethod,
    paymentDetail: row.paymentDetail,
    payee: row.payee,
  });

  switch (readiness.status) {
    case 'ready':
      return {
        payableId: row.payableId,
        documentId: row.documentId,
        status: 'ready',
        route: readiness.route,
        missing: [],
        gaps: [],
        valueCents: row.valueCents,
      };
    case 'incomplete':
      return {
        payableId: row.payableId,
        documentId: row.documentId,
        status: 'blocked',
        route: readiness.route,
        missing: readiness.gaps.map((g) => g.field),
        gaps: readiness.gaps,
        valueCents: row.valueCents,
      };
    case 'no-issuer':
      return {
        payableId: row.payableId,
        documentId: row.documentId,
        status: 'no-issuer',
        route: readiness.route,
        missing: [],
        gaps: [],
        valueCents: row.valueCents,
      };
    case 'out-of-van':
      return {
        payableId: row.payableId,
        documentId: row.documentId,
        status: 'out-of-van',
        route: null,
        missing: [],
        gaps: [],
        valueCents: row.valueCents,
      };
  }
};

const sumWhere = (lines: readonly RemittancePreviewLine[], status: PreviewLineStatus): number =>
  lines.reduce((total, l) => (l.status === status ? total + l.valueCents : total), 0);

const countWhere = (lines: readonly RemittancePreviewLine[], status: PreviewLineStatus): number =>
  lines.filter((l) => l.status === status).length;

const sumOf = (items: readonly Readonly<{ valueCents: number }>[]): number =>
  items.reduce((total, item) => total + item.valueCents, 0);

const plannableOf = (
  line: RemittancePreviewLine,
  row: RemittancePreviewRow,
): PlannablePayment | null =>
  line.status === 'ready' && line.route !== null
    ? {
        route: line.route,
        payeeBankCode: row.payee?.bank ?? null,
        barcode: row.paymentDetail,
        valueCents: line.valueCents,
      }
    : null;

export const previewRemittance =
  (deps: PreviewRemittanceDeps) =>
  async (
    input: PreviewRemittanceInput,
  ): Promise<Result<RemittancePreview, PreviewRemittanceError>> => {
    const account = await deps.cedenteAccounts.findById(input.cedenteAccountId);
    if (!account.ok) return err('remittance-preview-unavailable');
    if (account.value === null) return err('cedente-account-not-found');

    const rows = await deps.preview.loadPreviewRows(input.payableIds);
    if (!rows.ok) return err('remittance-preview-unavailable');

    const byId = new Map(rows.value.map((r) => [r.payableId, r]));

    const lines = input.payableIds.map((id) => {
      const row = byId.get(id);
      return row === undefined ? notFoundLine(id) : toPreviewLine(row);
    });

    const plannable = lines.flatMap((line) => {
      const row = byId.get(line.payableId);
      const p = row === undefined ? null : plannableOf(line, row);
      return p === null ? [] : [p];
    });

    const planned = deps.batchPlanner.planBatches({
      cedenteBankCode: account.value.bankCode,
      payments: plannable,
    });

    return ok({
      lines,
      readyCount: countWhere(lines, 'ready'),
      blockedCount: countWhere(lines, 'blocked'),
      noIssuerCount: countWhere(lines, 'no-issuer'),
      outOfVanCount: countWhere(lines, 'out-of-van'),
      notFoundCount: countWhere(lines, 'not-found'),
      notApprovedCount: countWhere(lines, 'not-approved'),
      transmittedCount: countWhere(lines, 'transmitted'),
      readyTotalCents: sumWhere(lines, 'ready'),
      blockedTotalCents: sumWhere(lines, 'blocked'),
      batches: planned.batches,
      unplannedCount: lines.length - plannable.length + planned.unplannedCount,
      unplannedTotalCents: sumOf(lines) - sumOf(plannable) + planned.unplannedTotalCents,
    });
  };
