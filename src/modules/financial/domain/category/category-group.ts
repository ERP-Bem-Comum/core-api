import { type Result, ok, err } from '../../../../shared/primitives/result.ts';

export type CategoryGroup = 'despesa' | 'receita' | 'ajuste';

export type CategoryGroupError = 'category-group-invalid';

export const VALUES: readonly CategoryGroup[] = ['despesa', 'receita', 'ajuste'];

const VALUE_SET: ReadonlySet<string> = new Set<string>(VALUES);

export const rehydrate = (raw: string): Result<CategoryGroup, CategoryGroupError> =>
  VALUE_SET.has(raw) ? ok(raw as CategoryGroup) : err('category-group-invalid');
