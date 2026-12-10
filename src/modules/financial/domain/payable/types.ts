import type { Money } from '../../../../shared/kernel/money.ts';
import type { DocumentId } from '../shared/document-id.ts';
import type { PayableId } from '../shared/payable-id.ts';
import type { RetentionType } from '../shared/retention.ts';
import type { DocumentStatus, PaymentMethod } from '../document/types.ts';

export type PayableKind = 'Parent' | 'Child';

export type Payable = Readonly<{
  id: PayableId;
  origin: DocumentId;
  kind: PayableKind;
  retentionType: RetentionType | null;
  status: DocumentStatus;
  value: Money;
  dueDate: Date;
  paymentMethod: PaymentMethod;
  paymentDetail: string | null;
  paidAt: Date | null;
  paymentMethodChangedAt: Date | null;
}>;

export type Payables = Readonly<{
  parent: Payable;
  children: readonly Payable[];
}>;
