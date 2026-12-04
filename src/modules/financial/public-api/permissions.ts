export const FINANCIAL_PERMISSION = {
  read: 'fiscal-document:read',
  write: 'fiscal-document:write',
  cancel: 'fiscal-document:cancel',
  payableApprove: 'payable:approve',
  reconciliationImport: 'reconciliation:import',
  reconciliationRead: 'reconciliation:read',
  reconciliationWrite: 'reconciliation:write',
  reconciliationClose: 'reconciliation:close',
  bankAccountRead: 'bank-account:read',
  bankAccountWrite: 'bank-account:write',
  referenceRead: 'reference:read',
  remittanceRead: 'remittance:read',
  remittanceGenerate: 'remittance:generate',
} as const;

export type FinancialPermission = (typeof FINANCIAL_PERMISSION)[keyof typeof FINANCIAL_PERMISSION];
