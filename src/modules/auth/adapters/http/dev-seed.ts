import * as PermissionCatalog from '../../domain/authorization/permission-catalog.ts';

import type { AuthSeedUser } from './composition.ts';

/** Conjunto canônico de permissões do admin de dev: todo o catálogo, como strings. */
export const adminDevPermissions: readonly string[] = PermissionCatalog.all.map((p) => String(p));

/** Monta o AuthSeedUser do admin de dev com o preset completo (parseável por `parseE2eAuthSeed`). */
export const buildAdminDevSeedUser = (
  credentials: Readonly<{ email: string; password: string }>,
): AuthSeedUser => ({
  email: credentials.email,
  password: credentials.password,
  permissions: adminDevPermissions,
});
