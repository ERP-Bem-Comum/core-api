import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { ClockReal } from '#src/shared/adapters/clock-real.ts';
import { openPartnersMysql } from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleSupplierStore } from '../adapters/persistence/repos/supplier-repository.drizzle.ts';
import { documentOf } from '../domain/supplier/supplier.ts';

export type SupplierProjectionRecord = Readonly<{
  supplierRef: string;
  name: string;
  document: string;
}>;

export const listSuppliersForProjection = async (
  connectionString: string,
): Promise<Result<readonly SupplierProjectionRecord[], string>> => {
  const handleR = await openPartnersMysql({ connectionString, applyMigrations: false });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  try {
    const repo = createDrizzleSupplierStore(handle, ClockReal());
    const listed = await repo.list();
    if (!listed.ok) return err(listed.error);
    return ok(
      listed.value.map((supplier) => ({
        supplierRef: String(supplier.id),
        name: supplier.name,
        document: documentOf(supplier),
      })),
    );
  } finally {
    await handle.close();
  }
};
