import type { Result } from '#src/shared/primitives/result.ts';

export type PaymentPositionFilter = Readonly<{
  budgetPlanRef?: string;
  dueFrom?: string;
  dueTo?: string;
  cedenteAccountRef?: string;
  status?: string;
  costCenterRef?: string;
  categoryRef?: string;
  subcategoryRef?: string;
  supplierRef?: string;
}>;

export type PaymentPositionRow = Readonly<{
  supplierRef: string | null;
  supplierName: string | null;
  costCenterRef: string | null;
  costCenterName: string | null;
  categoryRef: string | null;
  categoryName: string | null;
  pendingCents: number;
  paidCents: number;
  overdueCents: number;
}>;

export type PaymentPositionReadError = 'payment-position-read-unavailable';

export type PaymentPositionReadPort = Readonly<{
  list: (
    filter?: PaymentPositionFilter,
  ) => Promise<Result<readonly PaymentPositionRow[], PaymentPositionReadError>>;
}>;
