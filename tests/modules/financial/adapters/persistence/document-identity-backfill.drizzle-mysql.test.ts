import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomInt } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq, inArray, sql } from 'drizzle-orm';

import * as Money from '#src/shared/kernel/money.ts';
import { newUuid } from '#src/shared/utils/id.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import * as DocumentId from '#src/modules/financial/domain/shared/document-id.ts';
import * as Document from '#src/modules/financial/domain/document/document.ts';
import type { Document as AnyDocument } from '#src/modules/financial/domain/document/types.ts';
import { identityReservationsOf } from '#src/modules/financial/domain/document/document-identity.ts';
import {
  openMysqlFinancial,
  type FinancialMysqlHandle,
} from '#src/modules/financial/adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleDocumentRepository } from '#src/modules/financial/adapters/persistence/repos/document-repository.drizzle.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const MIGRATION_FILE = resolve(
  import.meta.dirname,
  '../../../../../src/modules/financial/adapters/persistence/migrations/mysql/0065_backfill_document_identities.sql',
);

type DocumentRow = FinancialMysqlHandle['schema']['finDocuments']['$inferInsert'];

const STATEMENT_BREAKPOINT = '--> statement-breakpoint';

const money = (cents: number): Money.Money => {
  const r = Money.fromCents(cents);
  if (!r.ok) throw new Error('test setup: money');
  return r.value;
};

const freshSupplier = (): SupplierRef => {
  const r = SupplierRef.rehydrate(newUuid());
  if (!r.ok) throw new Error('test setup: supplier');
  return r.value;
};

const withAccessKey = (
  stored: Readonly<{ document: AnyDocument; payables: unknown }>,
  accessKey: string,
) => ({
  document: { ...stored.document, accessKey } as unknown as AnyDocument,
  payables: stored.payables as ReturnType<typeof openDanfe>['payables'],
});

const orderedIdPair = (): readonly [string, string] => {
  const first = newUuid();
  const second = newUuid();
  return first < second ? [first, second] : [second, first];
};

const digits = (length: number): string =>
  Array.from({ length }, () => String(randomInt(10))).join('');

const draftReceipt = (supplier: SupplierRef | null, documentNumber: string, series?: string) => {
  const draft = Document.saveDraft({
    id: DocumentId.generate(),
    documentNumber,
    type: 'Recibo',
    supplier,
    ...(series === undefined ? {} : { series }),
  });
  if (!draft.ok) throw new Error(`test setup: draft ${draft.error}`);
  return { document: draft.value.document, payables: null };
};

const openDanfe = (supplier: SupplierRef, accessKey: string, documentNumber: string) => {
  const created = Document.create({
    id: DocumentId.generate(),
    documentNumber,
    series: ' a1 ',
    type: 'DANFE',
    supplier,
    paymentMethod: 'TED',
    grossValue: money(100000),
    sourceDiscounts: Money.ZERO,
    discounts: Money.ZERO,
    penalty: Money.ZERO,
    interest: Money.ZERO,
    retentions: [],
    registeredTaxes: [],
    dueDate: new Date('2026-12-30'),
    accessKey,
  });
  if (!created.ok) throw new Error(`test setup: create ${created.error}`);
  return { document: created.value.document, payables: created.value.payables };
};

if (!process.env['MYSQL_INTEGRATION']) {
  process.stdout.write(
    '[financial:document-identity-backfill] MYSQL_INTEGRATION não definido — pulando.\n',
  );
} else {
  const connectionString =
    process.env['FINANCIAL_DATABASE_URL'] ??
    process.env['CONTRACTS_DATABASE_URL'] ??
    mysqlTestConnectionString();

  describe('backfill de fin_document_identities — migration de dados (integração)', () => {
    let handle: FinancialMysqlHandle;
    const seededIds: string[] = [];

    before(async () => {
      const r = await openMysqlFinancial({ connectionString, applyMigrations: true, poolLimit: 4 });
      if (!r.ok) throw new Error(`[document-identity-backfill] falha ao conectar: ${r.error}`);
      handle = r.value;
    });

    after(async () => {
      if (seededIds.length > 0) {
        await handle.db
          .delete(handle.schema.finDocuments)
          .where(inArray(handle.schema.finDocuments.id, seededIds));
      }
      await handle?.close();
    });

    const runBackfill = async (): Promise<void> => {
      const statements = readFileSync(MIGRATION_FILE, 'utf8')
        .split(STATEMENT_BREAKPOINT)
        .map((s) => s.trim())
        .filter((s) => s !== '');
      for (const statement of statements) await handle.db.execute(sql.raw(statement));
    };

    const reservedKeysOf = async (documentId: string): Promise<string[]> => {
      const ids = handle.schema.finDocumentIdentities;
      const rows = await handle.db
        .select({ key: ids.identityKey })
        .from(ids)
        .where(eq(ids.documentId, documentId));
      return rows.map((r) => r.key).sort();
    };

    const seedDoc = async (row: DocumentRow): Promise<void> => {
      seededIds.push(row.id);
      await handle.db.insert(handle.schema.finDocuments).values(row);
    };

    const seedRaw = async (
      id: string,
      supplier: SupplierRef,
      documentNumber: string,
      createdAt: Date,
    ): Promise<void> =>
      seedDoc({
        id,
        documentNumber,
        series: '1',
        type: 'Recibo',
        supplierRef: supplier as unknown as string,
        status: 'Draft',
        createdAt,
      });

    const seedDanfe = async (
      id: string,
      accessKey: string,
      status: 'Open' | 'Refused',
      createdAt: Date,
    ): Promise<void> =>
      seedDoc({
        id,
        type: 'DANFE',
        supplierRef: freshSupplier() as unknown as string,
        accessKey,
        status,
        createdAt,
      });

    it('colisão por chave de acesso: fica com ela o DANFE mais antigo', async () => {
      const accessKey = digits(44);
      const oldest = newUuid();
      const newest = newUuid();
      await seedDanfe(newest, accessKey, 'Open', new Date('2026-07-02T10:00:00.000Z'));
      await seedDanfe(oldest, accessKey, 'Open', new Date('2026-07-01T10:00:00.000Z'));

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(oldest), [`access-key:${accessKey}`]);
      assert.deepEqual(await reservedKeysOf(newest), []);
    });

    it('documento Refused não reserva, e o legado ativo da mesma chave fica com ela', async () => {
      const accessKey = digits(44);
      const refused = newUuid();
      const active = newUuid();
      await seedDanfe(refused, accessKey, 'Refused', new Date('2026-08-01T10:00:00.000Z'));
      await seedDanfe(active, accessKey, 'Open', new Date('2026-08-02T10:00:00.000Z'));

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(refused), []);
      assert.deepEqual(await reservedKeysOf(active), [`access-key:${accessKey}`]);
    });

    it('documento sem fornecedor ou sem tipo não reserva a identidade por número', async () => {
      const withoutSupplier = newUuid();
      const withoutType = newUuid();
      const at = new Date('2026-09-01T10:00:00.000Z');
      await seedDoc({
        id: withoutSupplier,
        documentNumber: `S${String(randomInt(1_000_000))}`,
        type: 'Recibo',
        status: 'Draft',
        createdAt: at,
      });
      await seedDoc({
        id: withoutType,
        documentNumber: `T${String(randomInt(1_000_000))}`,
        supplierRef: freshSupplier() as unknown as string,
        status: 'Draft',
        createdAt: at,
      });

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(withoutSupplier), []);
      assert.deepEqual(await reservedKeysOf(withoutType), []);
    });

    it('na colisão fica com a chave o documento mais antigo, e o outro segue sem reserva', async () => {
      const supplier = freshSupplier();
      const number = `B${String(randomInt(1_000_000))}`;
      const oldest = newUuid();
      const newest = newUuid();
      await seedRaw(newest, supplier, number, new Date('2026-03-02T10:00:00.000Z'));
      await seedRaw(oldest, supplier, number, new Date('2026-03-01T10:00:00.000Z'));

      await runBackfill();

      assert.equal((await reservedKeysOf(oldest)).length, 1);
      assert.deepEqual(await reservedKeysOf(newest), []);
    });

    it('empate em created_at desempata pelo menor id', async () => {
      const supplier = freshSupplier();
      const number = `T${String(randomInt(1_000_000))}`;
      const [low, high] = orderedIdPair();
      const at = new Date('2026-04-01T10:00:00.000Z');
      await seedRaw(high, supplier, number, at);
      await seedRaw(low, supplier, number, at);

      await runBackfill();

      assert.equal((await reservedKeysOf(low)).length, 1);
      assert.deepEqual(await reservedKeysOf(high), []);
    });

    it('rodar duas vezes não falha nem muda o dono da chave', async () => {
      const supplier = freshSupplier();
      const number = `R${String(randomInt(1_000_000))}`;
      const oldest = newUuid();
      const newest = newUuid();
      await seedRaw(oldest, supplier, number, new Date('2026-05-01T10:00:00.000Z'));
      await seedRaw(newest, supplier, number, new Date('2026-05-02T10:00:00.000Z'));

      await runBackfill();
      const first = await reservedKeysOf(oldest);
      await runBackfill();

      assert.deepEqual(await reservedKeysOf(oldest), first);
      assert.deepEqual(await reservedKeysOf(newest), []);
    });

    it('não toma a chave de quem já a reservou, mesmo sendo mais novo', async () => {
      const supplier = freshSupplier();
      const number = `K${String(randomInt(1_000_000))}`;
      const older = newUuid();
      const newer = newUuid();
      await seedRaw(older, supplier, number, new Date('2026-06-01T10:00:00.000Z'));
      await seedRaw(newer, supplier, number, new Date('2026-06-02T10:00:00.000Z'));
      const key = `supplier-number:${String(supplier)}|Recibo|${number}|1`;
      await handle.db.insert(handle.schema.finDocumentIdentities).values({
        identityKey: key,
        documentId: newer,
        kind: 'supplier-number',
      });

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(newer), [key]);
      assert.deepEqual(await reservedKeysOf(older), []);
    });

    it('deriva exatamente as chaves que identityReservationsOf deriva', async () => {
      const legacyRepo = createDrizzleDocumentRepository(handle, { identityReservation: 'skip' });
      const supplier = freshSupplier();
      const rawKey = digits(44);
      const refusedBase = openDanfe(supplier, digits(44), 'RF1');
      const refused = {
        document: { ...refusedBase.document, status: 'Refused' } as unknown as AnyDocument,
        payables: null,
      };
      const maskedKey = `${rawKey.slice(0, 4)}.${rawKey.slice(4, 20)} ${rawKey.slice(20, 40)}`;
      const suffix = String(randomInt(1_000_000));
      const samples = [
        draftReceipt(supplier, ` ab|c\\d${suffix} `, ' x\\y '),
        draftReceipt(supplier, `\t7${suffix}\n`),
        draftReceipt(supplier, `lower${suffix}`),
        draftReceipt(supplier, `straße${suffix}`, 'ß'),
        draftReceipt(freshSupplier(), `SEM-SERIE${suffix}`),
        draftReceipt(null, `SEM-FORNECEDOR${suffix}`),
        draftReceipt(supplier, '   '),
        withAccessKey(openDanfe(supplier, rawKey, `D${suffix}`), maskedKey),
        openDanfe(freshSupplier(), digits(44), `E${suffix}`),
        refused,
      ];
      for (const sample of samples) {
        seededIds.push(sample.document.id as unknown as string);
        assert.equal((await legacyRepo.save(sample, [])).ok, true);
      }

      await runBackfill();

      for (const sample of samples) {
        const expected = identityReservationsOf(sample.document)
          .map((r) => r.key)
          .sort();
        assert.deepEqual(await reservedKeysOf(sample.document.id as unknown as string), expected);
      }
    });
  });
}
