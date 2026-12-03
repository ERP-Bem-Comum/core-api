import type { Result } from '#src/shared/primitives/result.ts';

/** Uma célula mensal (mês 1..12) com as 3 medidas em cents. */
export type RealizedMonth = Readonly<{
  month: number;
  expected: number;
  realized: number;
  provisioned: number;
}>;

/** Folha da árvore: subcategoria. */
export type RealizedSubCategory = Readonly<{
  id: string;
  name: string;
  totalExpected: number;
  totalRealized: number;
  totalProvisioned: number;
  months: readonly RealizedMonth[];
}>;

/** Nível intermediário: categoria. */
export type RealizedCategory = Readonly<{
  id: string;
  name: string;
  totalExpected: number;
  totalRealized: number;
  totalProvisioned: number;
  months: readonly RealizedMonth[];
  subCategories: readonly RealizedSubCategory[];
}>;

/** Raiz da subárvore: centro de custo. */
export type RealizedCostCenter = Readonly<{
  id: string;
  name: string;
  budgetPlanId: string;
  totalExpected: number;
  totalRealized: number;
  totalProvisioned: number;
  categories: readonly RealizedCategory[];
}>;

/** O relatório inteiro. */
export type RealizedReport = Readonly<{
  totalExpected: number;
  totalRealized: number;
  totalProvisioned: number;
  costCenters: readonly RealizedCostCenter[];
}>;

/** Filtro do relatório. */
export type RealizedFilter = Readonly<{
  year: number;
  programRef?: string;
  budgetPlanId?: string;
  partnerStateRef?: string;
  partnerMunicipalityRef?: string;
}>;

/** Union nomeada (não `string` cru): o consumidor faz switch exaustivo sobre o erro. */
export type RealizedReadError = 'realized-read-unavailable';

export type RealizedReadPort = Readonly<{
  list: (filter: RealizedFilter) => Promise<Result<RealizedReport, RealizedReadError>>;
}>;
