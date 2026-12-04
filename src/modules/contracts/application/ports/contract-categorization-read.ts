import type { Result } from '../../../../shared/primitives/result.ts';

export type ContractCategorizationReadError = 'contract-categorization-read-unavailable';

export type ContractCategorizationView = Readonly<{
  contractId: string;
  programId: string | null;
  budgetPlanId: string | null;
  categorizacao: string | null;
  centroDeCusto: string | null;
}>;

export type ContractCategorizationReadPort = Readonly<{
  getCategorization: (
    contractId: string,
  ) => Promise<Result<ContractCategorizationView | null, ContractCategorizationReadError>>;
}>;
