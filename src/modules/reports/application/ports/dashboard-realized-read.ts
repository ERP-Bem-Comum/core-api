import type { Result } from '#src/shared/primitives/result.ts';

/** Um ponto da série mensal: mês 1..12 + as duas medidas em cents. */
export type DashboardRealizedChartPoint = Readonly<{
  month: number;
  expectedCents: number;
  realizedCents: number;
}>;

/** A série inteira de um plano num exercício: 12 pontos ordenados 1..12. */
export type DashboardRealizedChart = Readonly<{
  budgetPlanId: string;
  year: number;
  chart: readonly DashboardRealizedChartPoint[];
}>;

/** Union nomeada (não `string` cru): o consumidor faz switch exaustivo. Fail-closed (S6/#502). */
export type DashboardRealizedReadError = 'dashboard-realized-read-unavailable';

/** Query do widget: plano + exercício, ambos obrigatórios (o BFF/front passa o plano ativo). */
export type DashboardRealizedQuery = Readonly<{
  budgetPlanId: string;
  year: number;
}>;

export type DashboardRealizedReadPort = Readonly<{
  list: (
    q: DashboardRealizedQuery,
  ) => Promise<Result<DashboardRealizedChart, DashboardRealizedReadError>>;
}>;
