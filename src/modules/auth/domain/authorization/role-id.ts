import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import { newUuid, isUuidV4 } from '../../../../shared/utils/id.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type RoleId = Brand<string, 'RoleId'>;
export type RoleIdError = 'role-id-invalid';

export const generate = (): RoleId => newUuid() as RoleId;

export const rehydrate = (raw: string): Result<RoleId, RoleIdError> =>
  isUuidV4(raw) ? ok(raw as RoleId) : err('role-id-invalid');
