import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { newUuid, isUuidV4 } from '#src/shared/utils/id.ts';
import type { Brand } from '#src/shared/primitives/brand.ts';

export type FinancierId = Brand<string, 'FinancierId'>;
export type FinancierIdError = 'financier-id-invalid';

export const generate = (): FinancierId => newUuid() as FinancierId;

export const rehydrate = (raw: string): Result<FinancierId, FinancierIdError> =>
  isUuidV4(raw) ? ok(raw as FinancierId) : err('financier-id-invalid');
