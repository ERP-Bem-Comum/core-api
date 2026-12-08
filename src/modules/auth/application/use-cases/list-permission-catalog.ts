import { type Result, ok } from '#src/shared/primitives/result.ts';
import * as PermissionCatalog from '#src/modules/auth/domain/authorization/permission-catalog.ts';

export type PermissionCatalogItem = Readonly<{ id: string; resource: string; action: string }>;

export const listPermissionCatalog =
  () => async (): Promise<Result<readonly PermissionCatalogItem[], never>> => {
    await Promise.resolve();
    const items = PermissionCatalog.all.map((permission) => {
      const [resource = '', action = ''] = String(permission).split(':');
      return { id: String(permission), resource, action };
    });
    return ok(items);
  };
