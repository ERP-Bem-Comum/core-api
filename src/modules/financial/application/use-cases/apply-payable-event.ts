import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import {
  type PayableView,
  type PayableViewStatus,
  isDocumentStatus,
  documentStatusToViewStatus,
} from '../../domain/payable-view/types.ts';
import type { PayableViewStore, PayableViewStoreError } from '../ports/payable-view-store.ts';

export type ApplyPayableEventInput = Readonly<{
  eventType: string;
  payload: string;
  occurredAt: Date;
}>;

export type ApplyPayableEventError = 'payable-event-payload-invalid' | PayableViewStoreError;

type Deps = Readonly<{ store: PayableViewStore }>;

const STATUS_BY_EVENT: Readonly<Record<string, PayableViewStatus>> = {
  PayableApproved: 'Approved',
  PayableTransmitted: 'Transmitted',
  DocumentCancelled: 'Cancelled',
  ApprovalUndone: 'Open',
};

type PayloadError = 'payable-event-payload-invalid';

const safeJsonParse = (raw: string): Result<Record<string, unknown>, PayloadError> => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return err('payable-event-payload-invalid');
    return ok(parsed as Record<string, unknown>);
  } catch {
    return err('payable-event-payload-invalid');
  }
};

const asString = (v: unknown): string | null => (typeof v === 'string' ? v : null);

const parseSnapshotRow = (
  documentId: string,
  refs: Readonly<Record<string, unknown>>,
  raw: unknown,
): PayableView | null => {
  if (typeof raw !== 'object' || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const payableId = asString(p.payableId);
  const kind = p.kind === 'Parent' || p.kind === 'Child' ? p.kind : null;
  const valueCentsStr = asString(p.valueCents);
  const dueDate = asString(p.dueDate);
  const rawStatus = asString(p.status);
  if (
    payableId === null ||
    payableId === '' ||
    kind === null ||
    valueCentsStr === null ||
    !/^\d+$/.test(valueCentsStr) ||
    !Number.isSafeInteger(Number(valueCentsStr)) ||
    dueDate === null ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
    rawStatus === null ||
    !isDocumentStatus(rawStatus)
  ) {
    return null;
  }
  return {
    payableId,
    documentId,
    kind,
    retentionType: asString(p.retentionType),
    supplierRef: asString(refs.supplierRef),
    contractRef: asString(refs.contractRef),
    categoryRef: asString(refs.categoryRef),
    budgetPlanRef: asString(refs.budgetPlanRef),
    subcategoryRef: asString(refs.subcategoryRef),
    costCenterRef: asString(refs.costCenterRef),
    programRef: asString(refs.programRef),
    valueCents: Number(valueCentsStr),
    dueDate,
    status: documentStatusToViewStatus(rawStatus),
    debitAccountRef: asString(refs.debitAccountRef),
    paidAt: null,
  };
};

const parseDocumentSaved = (raw: string): Result<readonly PayableView[], PayloadError> => {
  const parsed = safeJsonParse(raw);
  if (!parsed.ok) return parsed;
  const obj = parsed.value;
  const documentId = asString(obj.documentId);
  if (documentId === null || !Array.isArray(obj.payables))
    return err('payable-event-payload-invalid');
  const rows: PayableView[] = [];
  for (const item of obj.payables) {
    const row = parseSnapshotRow(documentId, obj, item);
    if (row === null) return err('payable-event-payload-invalid');
    rows.push(row);
  }
  return ok(rows);
};

const parsePayableIds = (raw: string): Result<readonly string[], PayloadError> => {
  const parsed = safeJsonParse(raw);
  if (!parsed.ok) return parsed;
  const obj = parsed.value;
  if (Array.isArray(obj.payableIds)) {
    const ids = obj.payableIds.filter((v): v is string => typeof v === 'string');
    if (ids.length === obj.payableIds.length) return ok(ids);
    return err('payable-event-payload-invalid');
  }
  const single = asString(obj.payableId);
  if (single !== null) return ok([single]);
  return err('payable-event-payload-invalid');
};

const parsePaid = (
  raw: string,
): Result<{ payableIds: readonly string[]; paidAt: string }, PayloadError> => {
  const ids = parsePayableIds(raw);
  if (!ids.ok) return ids;
  const parsed = safeJsonParse(raw);
  if (!parsed.ok) return parsed;
  const paidAtRaw = asString(parsed.value.paidAt);
  if (paidAtRaw === null || paidAtRaw.length < 10) return err('payable-event-payload-invalid');
  const paidAt = paidAtRaw.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) return err('payable-event-payload-invalid');
  return ok({ payableIds: ids.value, paidAt });
};

const parseUndonePayment = (
  raw: string,
): Result<{ payableIds: readonly string[]; status: PayableViewStatus }, PayloadError> => {
  const ids = parsePayableIds(raw);
  if (!ids.ok) return ids;
  const parsed = safeJsonParse(raw);
  if (!parsed.ok) return parsed;
  const restored = asString(parsed.value.restoredStatus);
  if (restored !== 'Approved' && restored !== 'Transmitted') {
    return err('payable-event-payload-invalid');
  }
  return ok({ payableIds: ids.value, status: restored });
};

export const applyPayableEvent =
  (deps: Deps) =>
  async (input: ApplyPayableEventInput): Promise<Result<void, ApplyPayableEventError>> => {
    if (input.eventType === 'DocumentSaved') {
      const rows = parseDocumentSaved(input.payload);
      if (!rows.ok) return err(rows.error);
      return deps.store.upsert(rows.value, input.occurredAt);
    }
    if (input.eventType === 'PayableManuallyPaid') {
      const paid = parsePaid(input.payload);
      if (!paid.ok) return err(paid.error);
      return deps.store.markPaid(paid.value.payableIds, paid.value.paidAt);
    }
    if (input.eventType === 'ManualPaymentUndone') {
      const undone = parseUndonePayment(input.payload);
      if (!undone.ok) return err(undone.error);
      return deps.store.unmarkPaid(undone.value.payableIds, undone.value.status);
    }
    const status = STATUS_BY_EVENT[input.eventType];
    if (status === undefined) return ok(undefined);
    const ids = parsePayableIds(input.payload);
    if (!ids.ok) return err(ids.error);
    return deps.store.updateStatus(ids.value, status);
  };
