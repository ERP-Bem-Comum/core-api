import { type Result, ok } from '#src/shared/index.ts';
import type { Financier } from '#src/modules/partners/domain/financier/types.ts';
import type {
  FinancierRepository,
  FinancierRepositoryError,
} from '#src/modules/partners/domain/financier/repository.ts';

export type FinancierListFilter = Readonly<{
  search?: string;
  active?: boolean;
}>;

const matchesSearch = (f: Financier, search: string | undefined): boolean => {
  const q = search?.trim() ?? '';
  if (q === '') return true;
  if (f.name.toLowerCase().includes(q.toLowerCase())) return true;
  const term = q.replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return term.length > 0 && String(f.cnpj).toUpperCase().includes(term);
};

export const financierMatchesFilter = (f: Financier, filter: FinancierListFilter): boolean => {
  if (!matchesSearch(f, filter.search)) return false;
  if (filter.active !== undefined && (f.status === 'Active') !== filter.active) return false;
  return true;
};

type Deps = Readonly<{ financierRepo: FinancierRepository }>;

export const listFinanciers =
  (deps: Deps) =>
  async (
    filter: FinancierListFilter = {},
  ): Promise<Result<readonly Financier[], FinancierRepositoryError>> => {
    const listed = await deps.financierRepo.list();
    if (!listed.ok) return listed;
    return ok(listed.value.filter((f) => financierMatchesFilter(f, filter)));
  };
