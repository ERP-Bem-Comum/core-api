import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import { ok } from '#src/shared/primitives/result.ts';
import {
  openCollaboratorProjectionReader,
  openCollaboratorDemographicsReader,
  buildPartnersReadPort,
} from '#src/modules/partners/public-api/index.ts';
import {
  openSuppliersWithoutContractReader,
  openPaymentPositionReader,
  openCashflowReader,
  openPayablesAnalysisReader,
  openRealizedProvisionedReader,
  openGeneralReportReader,
} from '#src/modules/financial/public-api/index.ts';
import {
  buildBudgetPlansReadPort,
  type PlanLabelsReadPort,
} from '#src/modules/budget-plans/public-api/read.ts';
import { buildContractsContractNumberReadPort } from '#src/modules/contracts/public-api/index.ts';
import { TeamReportReadFromPartners } from '../persistence/team-report-read.partners.ts';
import { InMemoryTeamReportRead } from '../persistence/team-report-read.in-memory.ts';
import { TeamDemographicsReadFromPartners } from '../persistence/team-demographics-read.partners.ts';
import { InMemoryTeamDemographicsRead } from '../persistence/team-demographics-read.in-memory.ts';
import { SuppliersWithoutContractReadFromFinancial } from '../persistence/suppliers-without-contract-read.financial.ts';
import { InMemorySuppliersWithoutContractRead } from '../persistence/suppliers-without-contract-read.in-memory.ts';
import { PaymentPositionReadFromFinancial } from '../persistence/payment-position-read.financial.ts';
import { InMemoryPaymentPositionRead } from '../persistence/payment-position-read.in-memory.ts';
import { CashflowReadFromFinancial } from '../persistence/cashflow-read.financial.ts';
import { InMemoryCashflowRead } from '../persistence/cashflow-read.in-memory.ts';
import { GeneralReportReadFromFinancial } from '../persistence/general-report-read.financial.ts';
import { InMemoryGeneralReportRead } from '../persistence/general-report-read.in-memory.ts';
import { AnalysisReadFromFinancial } from '../persistence/analysis-read.financial.ts';
import { InMemoryAnalysisRead } from '../persistence/analysis-read.in-memory.ts';
import { RealizedReadFromSources } from '../persistence/realized-read.from-sources.ts';
import { InMemoryRealizedRead } from '../persistence/realized-read.in-memory.ts';
import { DashboardRealizedReadFromSources } from '../persistence/dashboard-realized-read.from-sources.ts';
import { InMemoryDashboardRealizedRead } from '../persistence/dashboard-realized-read.in-memory.ts';
import type { TeamReportReadPort } from '../../application/ports/team-report-read.ts';
import type { TeamDemographicsReadPort } from '../../application/ports/team-demographics-read.ts';
import type { SuppliersWithoutContractReadPort } from '../../application/ports/suppliers-without-contract-read.ts';
import type { PaymentPositionReadPort } from '../../application/ports/payment-position-read.ts';
import type { CashflowReadPort } from '../../application/ports/cashflow-read.ts';
import type { GeneralReportReadPort } from '../../application/ports/general-report-read.ts';
import type { AnalysisReadPort } from '../../application/ports/analysis-read.ts';
import type { RealizedReadPort } from '../../application/ports/realized-read.ts';
import type { DashboardRealizedReadPort } from '../../application/ports/dashboard-realized-read.ts';

export type ReportsDriver = 'memory' | 'mysql';

/**
 * União discriminada (#456): no driver `mysql` os quatro endereços são obrigatórios **por
 * construção** — o compilador garante o que até então eram quatro `throw` de boot aqui dentro.
 * A guarda de boot (`src/shared/persistence/module-driver-config.ts`) resolve a cascata
 * `REPORTS_*_DATABASE_URL` → `*_DATABASE_URL` do módulo-fonte e entrega o valor já pronto,
 * acumulando o que faltar com os erros dos outros módulos em vez de derrubar o boot sozinha.
 */
export type ReportsCompositionConfig =
  | Readonly<{ driver: 'memory' }>
  | Readonly<{
      driver: 'mysql';
      /** Connection string do `partners` — fonte do REP-1 (ADR-0014). */
      partnersUrl: string;
      /** Connection string do `financial` — fonte do REP-2/REP-4 e do realizado (S6, ADR-0014). */
      financialUrl: string;
      /** Connection string do `contracts` — fonte do NÚMERO do contrato no Relatório Geral (REP-6, ADR-0014). */
      contractsUrl: string;
      /** Connection string do `budget-plans` — fonte do orçado no Realizado × Planejado (S6). */
      budgetPlansUrl: string;
    }>;

export type ReportsHttpDeps = Readonly<{
  listTeam: TeamReportReadPort['list'];
  /** REP-1 demográficos: contagem agregada (nunca linha por pessoa) — gate LGPD dedicado. */
  listTeamDemographics: TeamDemographicsReadPort['list'];
  listSuppliersWithoutContract: SuppliersWithoutContractReadPort['list'];
  listPaymentPosition: PaymentPositionReadPort['list'];
  /** REP (#590 Slice A): Fluxo de Caixa — Payables por Categoria × Subcategoria (financial single-module). */
  listCashflow: CashflowReadPort['list'];
  /** REP (#590 Slice B): Fluxo de Caixa /chart — série temporal por Categoria × Subcategoria × Mês. */
  listCashflowChart: CashflowReadPort['listChart'];
  /** REP-6 (#442 Slice A): linhas planas paginadas de títulos a-pagar (financial single-module). */
  listGeneralReport: GeneralReportReadPort['list'];
  listAnalysis: AnalysisReadPort['list'];
  /** REP-3 (#446 Slice C): id do Plano Orçamentário → rótulo, composto no budget-plans (ACL). */
  resolvePlanLabels: PlanLabelsReadPort['resolvePlanLabels'];
  /** S6 (#502): Realizado × Planejado — árvore de 3 níveis costurada de budget-plans × financial. */
  listRealized: RealizedReadPort['list'];
  /** DASH-F4 (#112): widget "Realizado × Previsto mensal" — série de 12 meses de UM plano. */
  listDashboardRealized: DashboardRealizedReadPort['list'];
  shutdown: () => Promise<void>;
}>;

export const buildReportsHttpDeps = async (
  config: ReportsCompositionConfig,
): Promise<ReportsHttpDeps> => {
  if (config.driver === 'memory') {
    const team: TeamReportReadPort = InMemoryTeamReportRead();
    const demographics: TeamDemographicsReadPort = InMemoryTeamDemographicsRead();
    const suppliers: SuppliersWithoutContractReadPort = InMemorySuppliersWithoutContractRead();
    const position: PaymentPositionReadPort = InMemoryPaymentPositionRead();
    const cashflow: CashflowReadPort = InMemoryCashflowRead();
    const general: GeneralReportReadPort = InMemoryGeneralReportRead();
    const analysis: AnalysisReadPort = InMemoryAnalysisRead();
    const realized: RealizedReadPort = InMemoryRealizedRead();
    const dashboardRealized: DashboardRealizedReadPort = InMemoryDashboardRealizedRead();
    return {
      listTeam: team.list,
      listTeamDemographics: demographics.list,
      listSuppliersWithoutContract: suppliers.list,
      listPaymentPosition: position.list,
      listCashflow: cashflow.list,
      listCashflowChart: cashflow.listChart,
      listGeneralReport: general.list,
      listAnalysis: analysis.list,
      resolvePlanLabels: () => Promise.resolve(ok(new Map())),
      listRealized: realized.list,
      listDashboardRealized: dashboardRealized.list,
      shutdown: () => Promise.resolve(),
    };
  }
  const { partnersUrl, financialUrl, contractsUrl, budgetPlansUrl } = config;

  if ([partnersUrl, financialUrl, contractsUrl, budgetPlansUrl].some((url) => url.length === 0)) {
    throw new Error('reports-composition: driver mysql exige as 4 connection strings nao-vazias');
  }

  const teamReaderR = await openCollaboratorProjectionReader({
    connectionString: partnersUrl,
    clock: ClockReal(),
  });
  if (!teamReaderR.ok) {
    throw new Error(`reports-composition: falha ao abrir reader do partners: ${teamReaderR.error}`);
  }
  const teamReader = teamReaderR.value;

  const demographicsReaderR = await openCollaboratorDemographicsReader({
    connectionString: partnersUrl,
    clock: ClockReal(),
  });
  if (!demographicsReaderR.ok) {
    await teamReader.close();
    throw new Error(
      `reports-composition: falha ao abrir reader (demographics) do partners: ${demographicsReaderR.error}`,
    );
  }
  const demographicsReader = demographicsReaderR.value;

  const suppliersReaderR = await openSuppliersWithoutContractReader({
    connectionString: financialUrl,
  });
  if (!suppliersReaderR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    throw new Error(
      `reports-composition: falha ao abrir reader (suppliers) do financial: ${suppliersReaderR.error}`,
    );
  }
  const suppliersReader = suppliersReaderR.value;

  const positionReaderR = await openPaymentPositionReader({
    connectionString: financialUrl,
    clock: ClockReal(),
  });
  if (!positionReaderR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    throw new Error(
      `reports-composition: falha ao abrir reader (payment-position) do financial: ${positionReaderR.error}`,
    );
  }
  const positionReader = positionReaderR.value;

  const analysisReaderR = await openPayablesAnalysisReader({ connectionString: financialUrl });
  if (!analysisReaderR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    await positionReader.close();
    throw new Error(
      `reports-composition: falha ao abrir reader (analysis) do financial: ${analysisReaderR.error}`,
    );
  }
  const analysisReader = analysisReaderR.value;

  const budgetPlansReadR = await buildBudgetPlansReadPort({ connectionString: budgetPlansUrl });
  if (!budgetPlansReadR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    await positionReader.close();
    await analysisReader.close();
    throw new Error(
      `reports-composition: falha ao abrir read port (planned-amounts) do budget-plans: ${budgetPlansReadR.error}`,
    );
  }
  const budgetPlansRead = budgetPlansReadR.value;

  const realizedReaderR = await openRealizedProvisionedReader({ connectionString: financialUrl });
  if (!realizedReaderR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    await positionReader.close();
    await analysisReader.close();
    await budgetPlansRead.close();
    throw new Error(
      `reports-composition: falha ao abrir reader (realized-provisioned) do financial: ${realizedReaderR.error}`,
    );
  }
  const realizedReader = realizedReaderR.value;

  const partnersReadR = await buildPartnersReadPort({ connectionString: partnersUrl });
  if (!partnersReadR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    await positionReader.close();
    await analysisReader.close();
    await budgetPlansRead.close();
    await realizedReader.close();
    throw new Error(
      `reports-composition: falha ao abrir read port (contractor-names) do partners: ${partnersReadR.error}`,
    );
  }
  const partnersRead = partnersReadR.value;

  const generalReaderR = await openGeneralReportReader({ connectionString: financialUrl });
  if (!generalReaderR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    await positionReader.close();
    await analysisReader.close();
    await budgetPlansRead.close();
    await realizedReader.close();
    await partnersRead.close();
    throw new Error(
      `reports-composition: falha ao abrir reader (general-report) do financial: ${generalReaderR.error}`,
    );
  }
  const generalReader = generalReaderR.value;

  const contractNumberReaderR = await buildContractsContractNumberReadPort({
    connectionString: contractsUrl,
  });
  if (!contractNumberReaderR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    await positionReader.close();
    await analysisReader.close();
    await budgetPlansRead.close();
    await realizedReader.close();
    await partnersRead.close();
    await generalReader.close();
    throw new Error(
      `reports-composition: falha ao abrir read port (contract-number) do contracts: ${contractNumberReaderR.error}`,
    );
  }
  const contractNumberReader = contractNumberReaderR.value;

  const cashflowReaderR = await openCashflowReader({ connectionString: financialUrl });
  if (!cashflowReaderR.ok) {
    await teamReader.close();
    await demographicsReader.close();
    await suppliersReader.close();
    await positionReader.close();
    await analysisReader.close();
    await budgetPlansRead.close();
    await realizedReader.close();
    await partnersRead.close();
    await generalReader.close();
    await contractNumberReader.close();
    throw new Error(
      `reports-composition: falha ao abrir reader (cashflow) do financial: ${cashflowReaderR.error}`,
    );
  }
  const cashflowReader = cashflowReaderR.value;

  const teamPort = TeamReportReadFromPartners(teamReader.list);
  const demographicsPort = TeamDemographicsReadFromPartners(demographicsReader.list);
  const suppliersPort = SuppliersWithoutContractReadFromFinancial(suppliersReader.list);
  const positionPort = PaymentPositionReadFromFinancial(positionReader.list);
  const generalPort = GeneralReportReadFromFinancial(
    generalReader.list,
    {
      getFinancierView: partnersRead.getFinancierView,
      getCollaboratorView: partnersRead.getCollaboratorView,
      getSupplierView: partnersRead.getSupplierView,
    },
    contractNumberReader.resolveContractNumbers,
  );
  const cashflowPort = CashflowReadFromFinancial(cashflowReader.list, cashflowReader.listChart);
  const analysisPort = AnalysisReadFromFinancial(analysisReader.list);
  const realizedPort = RealizedReadFromSources(
    budgetPlansRead.listPlannedAmounts,
    realizedReader.list,
  );
  const dashboardRealizedPort = DashboardRealizedReadFromSources(
    budgetPlansRead.listPlannedAmounts,
    realizedReader.list,
  );

  return {
    listTeam: teamPort.list,
    listTeamDemographics: demographicsPort.list,
    listSuppliersWithoutContract: suppliersPort.list,
    listPaymentPosition: positionPort.list,
    listCashflow: cashflowPort.list,
    listCashflowChart: cashflowPort.listChart,
    listGeneralReport: generalPort.list,
    listAnalysis: analysisPort.list,
    resolvePlanLabels: budgetPlansRead.resolvePlanLabels,
    listRealized: realizedPort.list,
    listDashboardRealized: dashboardRealizedPort.list,
    shutdown: async () => {
      await teamReader.close();
      await demographicsReader.close();
      await suppliersReader.close();
      await positionReader.close();
      await analysisReader.close();
      await budgetPlansRead.close();
      await realizedReader.close();
      await generalReader.close();
      await partnersRead.close();
      await contractNumberReader.close();
      await cashflowReader.close();
    },
  };
};
