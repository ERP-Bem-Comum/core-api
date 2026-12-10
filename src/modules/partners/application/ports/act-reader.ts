import type { Result } from '#src/shared/primitives/result.ts';
import type { ActId } from '#src/modules/partners/domain/act/act-id.ts';
import type { Act } from '#src/modules/partners/domain/act/types.ts';

export type ActReadRecord = Readonly<{
  act: Act;
  createdAt: Date;
  updatedAt: Date;
}>;

export type ActReaderError = 'act-read-unavailable';

export type ActReader = Readonly<{
  getById: (id: ActId) => Promise<Result<ActReadRecord | null, ActReaderError>>;
  list: () => Promise<Result<readonly ActReadRecord[], ActReaderError>>;
}>;
