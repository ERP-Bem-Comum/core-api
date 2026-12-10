export { FINANCIAL_SCHEMA_VERSION, isFinancialModuleEvent } from './events.ts';
export type { FinancialModuleEvent } from './events.ts';

export { FINANCIAL_PERMISSION } from './permissions.ts';
export type { FinancialPermission } from './permissions.ts';

export { applySupplierEvent } from '../application/use-cases/apply-supplier-event.ts';
export type {
  ApplySupplierEventInput,
  ApplySupplierEventError,
} from '../application/use-cases/apply-supplier-event.ts';
export type {
  SupplierViewStore,
  SupplierViewStoreError,
} from '../application/ports/supplier-view-store.ts';

export { applyPayableEvent } from '../application/use-cases/apply-payable-event.ts';
export type {
  ApplyPayableEventInput,
  ApplyPayableEventError,
} from '../application/use-cases/apply-payable-event.ts';
export type {
  PayableViewStore,
  PayableViewStoreError,
} from '../application/ports/payable-view-store.ts';

export { openSuppliersWithoutContractReader } from './suppliers-without-contract-projection.ts';
export type {
  SupplierWithoutContractRow,
  SupplierWithoutContractPlanRow,
  SuppliersWithoutContractFilter,
  SuppliersWithoutContractReader,
} from './suppliers-without-contract-projection.ts';

export { openDashboardCostCentersReader } from './dashboard-cost-centers-projection.ts';
export type {
  DashboardCostCenterRow,
  DashboardCostCentersWindows,
  DashboardCostCentersReader,
} from './dashboard-cost-centers-projection.ts';

export { openPaymentPositionReader } from './payment-position-projection.ts';
export type {
  PaymentPositionRow,
  PaymentPositionReader,
  PaymentPositionFilter,
} from './payment-position-projection.ts';

export { openGeneralReportReader } from './general-report-projection.ts';
export type {
  GeneralReportRow,
  GeneralReportPayeeKind,
  GeneralReportFilter,
  GeneralReportPagination,
  GeneralReportOrder,
  GeneralReportReader,
} from './general-report-projection.ts';

export { openCashflowReader } from './cashflow-projection.ts';
export type {
  CashflowRow,
  CashflowChartRow,
  CashflowFilter,
  CashflowReader,
} from './cashflow-projection.ts';

export { openPayablesAnalysisReader } from './payables-analysis-projection.ts';
export type {
  PayablesAnalysisRow,
  PayablesAnalysisFilter,
  PayablesAnalysisReader,
} from './payables-analysis-projection.ts';

export { openRealizedByPlanReader } from './realized-by-plan-projection.ts';
export type { RealizedByPlanReader } from './realized-by-plan-projection.ts';

export { openRealizedProvisionedReader } from './realized-provisioned-projection.ts';
export type {
  RealizedProvisionedReader,
  RealizedProvisionedRow,
} from './realized-provisioned-projection.ts';
