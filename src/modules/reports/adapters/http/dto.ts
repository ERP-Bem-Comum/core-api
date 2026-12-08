import type { TeamMember } from '../../application/ports/team-report-read.ts';
import type { TeamDemographics } from '../../application/ports/team-demographics-read.ts';
import type { SupplierWithoutContract } from '../../application/ports/suppliers-without-contract-read.ts';
import type { PaymentPositionRow } from '../../application/ports/payment-position-read.ts';
import type { CashflowRow, CashflowChartRow } from '../../application/ports/cashflow-read.ts';
import type { AnalysisRow } from '../../application/ports/analysis-read.ts';
import type { RealizedReport } from '../../application/ports/realized-read.ts';
import type { DashboardRealizedChart } from '../../application/ports/dashboard-realized-read.ts';
import type { GeneralReportPage } from '../../application/ports/general-report-read.ts';
import type {
  TeamDemographicsResponseDto,
  TeamReportResponseDto,
  SuppliersWithoutContractResponseDto,
  PaymentPositionResponseDto,
  AnalysisReportResponseDto,
  AnalysisChartResponseDto,
  RealizedReportResponseDto,
  DashboardRealizedResponseDto,
  GeneralReportResponseDto,
  CashflowResponseDto,
  CashflowChartResponseDto,
} from './schemas.ts';

export const teamToDto = (members: readonly TeamMember[]): TeamReportResponseDto => ({
  team: members.map((m) => ({ ...m, pwdTypes: [...m.pwdTypes] })),
});

export const teamDemographicsToDto = (
  demographics: TeamDemographics,
): TeamDemographicsResponseDto => ({
  totalActive: demographics.totalActive,
  gender: demographics.gender.map((bucket) => ({ ...bucket })),
  ageRange: demographics.ageRange.map((bucket) => ({ ...bucket })),
  race: demographics.race.map((bucket) => ({ ...bucket })),
});

export const suppliersWithoutContractToDto = (
  rows: readonly SupplierWithoutContract[],
  labels: ReadonlyMap<string, string>,
): SuppliersWithoutContractResponseDto => ({
  suppliers: rows.map((s) => ({
    ...s,
    budgetPlanName: s.budgetPlanRef !== null ? (labels.get(s.budgetPlanRef) ?? null) : null,
  })),
});

export const paymentPositionToDto = (
  rows: readonly PaymentPositionRow[],
): PaymentPositionResponseDto => ({
  positions: rows.map((p) => ({ ...p })),
});

export const cashflowToDto = (rows: readonly CashflowRow[]): CashflowResponseDto => ({
  Receivables: [],
  Payables: rows.map((r) => ({
    Category_id: r.categoryRef,
    Category_name: r.categoryName,
    SubCategory_id: r.subcategoryRef,
    SubCategory_name: r.subcategoryName,
    REALIZED: r.realizedCents,
    EXPECTED: r.expectedCents,
  })),
});

export const cashflowChartToDto = (rows: readonly CashflowChartRow[]): CashflowChartResponseDto =>
  rows.map((r) => ({
    Category_id: r.categoryRef,
    Category_name: r.categoryName,
    SubCategory_id: r.subcategoryRef,
    SubCategory_name: r.subcategoryName,
    REALIZED: r.realizedCents,
    EXPECTED: r.expectedCents,
    Installments_dueDate: r.installmentsDueDate,
  }));

export const generalReportToDto = (page: GeneralReportPage): GeneralReportResponseDto => ({
  items: page.items.map((r) => ({ ...r })),
  page: page.page,
  pageSize: page.pageSize,
  total: page.total,
});

export const analysisToReport = (
  rows: readonly AnalysisRow[],
  labels: ReadonlyMap<string, string>,
): AnalysisReportResponseDto => {
  const totalValueOfPeriod = rows.reduce((sum, r) => sum + r.totalCents, 0);

  const byPlan = Map.groupBy(rows, (r) => r.budgetPlanRef);

  const data = [...byPlan.entries()].map(([budgetPlanRef, planRows]) => {
    const total = planRows.reduce((sum, r) => sum + r.totalCents, 0);
    const name = budgetPlanRef !== null ? (labels.get(budgetPlanRef) ?? null) : null;

    const monthTotals = new Map<string, number>();
    for (const r of planRows)
      monthTotals.set(r.monthYear, (monthTotals.get(r.monthYear) ?? 0) + r.totalCents);
    const itens = [...monthTotals.entries()].map(([monthYear, monthTotal]) => ({
      monthYear,
      total: monthTotal,
    }));

    const ccTotals = new Map<
      string | null,
      { name: string | null; total: number; months: Map<string, number> }
    >();
    for (const r of planRows) {
      const cur = ccTotals.getOrInsertComputed(r.costCenterRef, () => ({
        name: r.costCenterName,
        total: 0,
        months: new Map(),
      }));
      cur.total += r.totalCents;
      cur.months.set(r.monthYear, (cur.months.get(r.monthYear) ?? 0) + r.totalCents);
    }
    const costCenters = [...ccTotals.entries()].map(([id, cc]) => ({
      id,
      name: cc.name,
      total: cc.total,
      itens: [...cc.months.entries()].map(([monthYear, ccMonthTotal]) => ({
        monthYear,
        total: ccMonthTotal,
      })),
    }));

    return { id: budgetPlanRef, name, total, itens, costCenters };
  });

  return { totalValueOfPeriod, data };
};

export const realizedToDto = (report: RealizedReport): RealizedReportResponseDto => ({
  totalExpected: report.totalExpected,
  totalRealized: report.totalRealized,
  totalProvisioned: report.totalProvisioned,
  costCenters: report.costCenters.map((cc) => ({
    id: cc.id,
    name: cc.name,
    budgetPlanId: cc.budgetPlanId,
    totalExpected: cc.totalExpected,
    totalRealized: cc.totalRealized,
    totalProvisioned: cc.totalProvisioned,
    categories: cc.categories.map((cat) => ({
      id: cat.id,
      name: cat.name,
      totalExpected: cat.totalExpected,
      totalRealized: cat.totalRealized,
      totalProvisioned: cat.totalProvisioned,
      months: cat.months.map((m) => ({ ...m })),
      subCategories: cat.subCategories.map((sub) => ({
        id: sub.id,
        name: sub.name,
        totalExpected: sub.totalExpected,
        totalRealized: sub.totalRealized,
        totalProvisioned: sub.totalProvisioned,
        months: sub.months.map((m) => ({ ...m })),
      })),
    })),
  })),
});

export const dashboardRealizedToDto = (
  chart: DashboardRealizedChart,
): DashboardRealizedResponseDto => ({
  budgetPlanId: chart.budgetPlanId,
  year: chart.year,
  chart: chart.chart.map((p) => ({ ...p })),
});

export const analysisToChart = (
  rows: readonly AnalysisRow[],
  labels: ReadonlyMap<string, string>,
): AnalysisChartResponseDto => {
  const byPlan = new Map<string | null, number>();
  for (const r of rows) {
    byPlan.set(r.budgetPlanRef, (byPlan.get(r.budgetPlanRef) ?? 0) + r.totalCents);
  }
  return [...byPlan.entries()].map(([id, total]) => ({
    id,
    name: id !== null ? (labels.get(id) ?? null) : null,
    total,
  }));
};
