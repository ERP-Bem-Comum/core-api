import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type RoleName = Brand<string, 'RoleName'>;

export type RoleNameError = 'role-name-invalid';

const MAX_LENGTH = 64;

const normalize = (raw: string): string => raw.trim().replace(/\s+/g, ' ');

export const create = (raw: string): Result<RoleName, RoleNameError> => {
  const normalized = normalize(raw);
  if (normalized.length === 0) return err('role-name-invalid');
  if (normalized.length > MAX_LENGTH) return err('role-name-invalid');
  return ok(normalized as RoleName);
};
