import type { Result } from '#src/shared/primitives/result.ts';
import type { Cnpj } from '#src/shared/kernel/cnpj.ts';
import type { FinancierId } from './financier-id.ts';
import type { Financier } from './types.ts';

export type FinancierRepositoryError = 'financier-repo-unavailable' | 'financier-cnpj-duplicate';

export type FinancierRepository = Readonly<{
  findById: (id: FinancierId) => Promise<Result<Financier | null, FinancierRepositoryError>>;
  findByCnpj: (cnpj: Cnpj) => Promise<Result<Financier | null, FinancierRepositoryError>>;
  list: () => Promise<Result<readonly Financier[], FinancierRepositoryError>>;
  save: (financier: Financier) => Promise<Result<void, FinancierRepositoryError>>;
}>;
