export type ReconciledStatus = 'Reconciled' | 'PartiallyReconciled';

export const deriveReconciledStatus = (
  valueCents: number,
  reconciledSumCents: number,
): ReconciledStatus => (reconciledSumCents >= valueCents ? 'Reconciled' : 'PartiallyReconciled');
