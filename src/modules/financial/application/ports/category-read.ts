import type { Result } from '../../../../shared/primitives/result.ts';
import type { Category } from '../../domain/category/category.ts';

export type CategoryReadError = 'category-read-unavailable';

export type CategoryReadPort = Readonly<{
  list: () => Promise<Result<readonly Category[], CategoryReadError>>;
}>;
