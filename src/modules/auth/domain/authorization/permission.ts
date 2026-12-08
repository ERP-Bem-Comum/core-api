import { type Result, ok, err } from '../../../../shared/primitives/result.ts';
import type { Brand } from '../../../../shared/primitives/brand.ts';

export type Permission = Brand<string, 'Permission'>;

export type PermissionError = 'permission-empty' | 'permission-invalid-format';

const SEGMENT = '[a-z0-9]+(?:-[a-z0-9]+)*';
const PERMISSION_REGEX = new RegExp(`^${SEGMENT}:${SEGMENT}$`);

export const parse = (raw: string): Result<Permission, PermissionError> => {
  const normalized = raw.trim().toLowerCase();
  if (normalized.length === 0) return err('permission-empty');
  if (!PERMISSION_REGEX.test(normalized)) return err('permission-invalid-format');
  return ok(normalized as Permission);
};
