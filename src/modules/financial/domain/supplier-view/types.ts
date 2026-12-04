/** Read-model de fornecedor no `financial`. */
export type SupplierView = Readonly<{
  supplierRef: string;
  name: string;
  document: string;
  occurredAt: Date;
}>;
