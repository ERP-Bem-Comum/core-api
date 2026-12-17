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
  '../../../../../src/modules/financial/adapters/persistence/migrations/mysql/0067_normalize_document_identities.sql',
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

const openReceipt = (supplier: SupplierRef, documentNumber: string, series?: string) => {
  const created = Document.create({
    id: DocumentId.generate(),
    documentNumber,
    series: series ?? null,
    type: 'Recibo',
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
  });
  if (!created.ok) throw new Error(`test setup: create ${created.error}`);
  return { document: created.value.document, payables: created.value.payables };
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
      status: 'Open' | 'Draft' = 'Open',
    ): Promise<void> =>
      seedDoc({
        id,
        documentNumber,
        series: '1',
        type: 'Recibo',
        supplierRef: supplier as unknown as string,
        status,
        createdAt,
      });

    const reserve = async (documentId: string, identityKey: string): Promise<void> => {
      await handle.db
        .insert(handle.schema.finDocumentIdentities)
        .values({ identityKey, documentId, kind: 'supplier-number' });
    };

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

    const recordInTrail = async (documentId: string, ...at: readonly Date[]): Promise<void> => {
      await handle.db.insert(handle.schema.finDocumentTimeline).values(
        at.map((occurredAt) => ({
          id: newUuid(),
          eventId: newUuid(),
          documentId,
          targetKind: 'Document',
          targetId: documentId,
          eventType: 'DocumentSaved',
          occurredAt,
        })),
      );
    };

    const bornAt = async (documentId: string): Promise<Date | undefined> => {
      const { finDocuments } = handle.schema;
      const rows = await handle.db
        .select({ createdAt: finDocuments.createdAt })
        .from(finDocuments)
        .where(eq(finDocuments.id, documentId));
      return rows[0]?.createdAt;
    };

    describe('Regra: As datas perdidas pelas versões anteriores voltam a ser as da trilha', () => {
      const BORN = new Date('2026-03-01T12:00:00.000Z');
      const RESAVED = new Date('2026-09-15T18:30:00.000Z');

      const seedBorn = async (createdAt: Date): Promise<string> => {
        const id = newUuid();
        await seedRaw(id, freshSupplier(), `C${String(randomInt(1_000_000))}`, createdAt);
        return id;
      };

      it('a data gravada é posterior ao primeiro registro da trilha', async () => {
        const id = await seedBorn(RESAVED);
        await recordInTrail(id, RESAVED, BORN, new Date('2026-05-10T09:00:00.000Z'));

        await runBackfill();

        assert.deepEqual(await bornAt(id), BORN);
      });

      it('cada título volta à data do próprio primeiro registro', async () => {
        const ADDED = new Date('2026-05-10T09:00:00.000Z');
        const documentId = await seedBorn(BORN);
        const parent = newUuid();
        const child = newUuid();
        const untracked = newUuid();
        const { finPayables, finDocumentTimeline } = handle.schema;
        await handle.db.insert(finPayables).values(
          [parent, child, untracked].map((id) => ({
            id,
            documentId,
            kind: id === parent ? 'Parent' : 'Child',
            retentionType: id === parent ? null : 'ISS',
            status: 'Open',
            value: 5000,
            dueDate: new Date('2026-12-30'),
            paymentMethod: 'PIX',
            createdAt: RESAVED,
          })),
        );
        await handle.db.insert(finDocumentTimeline).values(
          [
            [parent, BORN],
            [parent, RESAVED],
            [child, ADDED],
          ].map(([targetId, occurredAt]) => ({
            id: newUuid(),
            eventId: newUuid(),
            documentId,
            targetKind: 'Payable',
            targetId: targetId as string,
            eventType: 'DocumentSaved',
            occurredAt: occurredAt as Date,
          })),
        );

        await runBackfill();

        const rows = await handle.db
          .select({ id: finPayables.id, createdAt: finPayables.createdAt })
          .from(finPayables)
          .where(eq(finPayables.documentId, documentId));
        const dates = new Map(rows.map((row) => [row.id, row.createdAt]));
        assert.deepEqual(dates.get(parent), BORN);
        assert.deepEqual(dates.get(child), ADDED);
        assert.deepEqual(dates.get(untracked), RESAVED);
      });

      it('sem data melhor na trilha, nada muda — sem trilha', async () => {
        const id = await seedBorn(RESAVED);

        await runBackfill();

        assert.deepEqual(await bornAt(id), RESAVED);
      });

      it('sem data melhor na trilha, nada muda — data anterior ao primeiro registro', async () => {
        const id = await seedBorn(BORN);
        await recordInTrail(id, RESAVED);

        await runBackfill();

        assert.deepEqual(await bornAt(id), BORN);
      });

      it('a nota em disputa fica com quem nasceu primeiro', async () => {
        const supplier = freshSupplier();
        const number = `N${String(randomInt(1_000_000))}`;
        const oldest = newUuid();
        const newest = newUuid();
        await seedRaw(oldest, supplier, number, RESAVED);
        await recordInTrail(oldest, BORN, RESAVED);
        await seedRaw(newest, supplier, number, new Date('2026-06-01T10:00:00.000Z'));
        await recordInTrail(newest, new Date('2026-06-01T10:00:00.000Z'));

        await runBackfill();

        assert.equal((await reservedKeysOf(oldest)).length, 1);
        assert.deepEqual(await reservedKeysOf(newest), []);
      });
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
        status: 'Open',
        createdAt: at,
      });
      await seedDoc({
        id: withoutType,
        documentNumber: `T${String(randomInt(1_000_000))}`,
        supplierRef: freshSupplier() as unknown as string,
        status: 'Open',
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
      await reserve(newer, key);

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(newer), [key]);
      assert.deepEqual(await reservedKeysOf(older), []);
    });

    it('solta a reserva do rascunho e a entrega ao documento lançado da mesma nota', async () => {
      const supplier = freshSupplier();
      const number = `D${String(randomInt(1_000_000))}`;
      const draft = newUuid();
      const launched = newUuid();
      await seedRaw(draft, supplier, number, new Date('2026-06-01T10:00:00.000Z'), 'Draft');
      await seedRaw(launched, supplier, number, new Date('2026-06-02T10:00:00.000Z'));
      const key = `supplier-number:${String(supplier)}|Recibo|${number}|1`;
      await reserve(draft, key);

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(draft), []);
      assert.deepEqual(await reservedKeysOf(launched), [key]);
    });

    it('troca a reserva com zeros à esquerda pela chave sem eles', async () => {
      const supplier = freshSupplier();
      const number = String(randomInt(1, 1_000_000));
      const id = newUuid();
      await seedRaw(id, supplier, `00${number}`, new Date('2026-06-01T10:00:00.000Z'));
      await reserve(id, `supplier-number:${String(supplier)}|Recibo|00${number}|1`);

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(id), [
        `supplier-number:${String(supplier)}|Recibo|${number}|1`,
      ]);
    });

    it('par lançado que só diferia nos zeros: um fica com a chave, o outro sem reserva', async () => {
      const supplier = freshSupplier();
      const number = String(randomInt(1, 1_000_000));
      const padded = newUuid();
      const plain = newUuid();
      await seedRaw(padded, supplier, `00${number}`, new Date('2026-06-01T10:00:00.000Z'));
      await seedRaw(plain, supplier, number, new Date('2026-06-02T10:00:00.000Z'));
      const key = `supplier-number:${String(supplier)}|Recibo|${number}|1`;
      await reserve(padded, `supplier-number:${String(supplier)}|Recibo|00${number}|1`);
      await reserve(plain, key);

      await runBackfill();

      assert.deepEqual(await reservedKeysOf(plain), [key]);
      assert.deepEqual(await reservedKeysOf(padded), []);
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
        openReceipt(supplier, ` ab|c\\d${suffix} `, ' x\\y '),
        openReceipt(supplier, `\t7${suffix}\n`),
        openReceipt(supplier, `lower${suffix}`),
        openReceipt(supplier, `straße${suffix}`, 'ß'),
        openReceipt(freshSupplier(), `SEM-SERIE${suffix}`),
        openReceipt(supplier, ` 008${suffix} `, '001'),
        openReceipt(supplier, `00|${suffix}`, '0'),
        openReceipt(supplier, `0\\0${suffix}`, '000'),
        openReceipt(supplier, '000', `0${suffix}`),
        openReceipt(supplier, `0 ${suffix}`, '0 '),
        draftReceipt(supplier, `RASCUNHO${suffix}`),
        draftReceipt(null, `SEM-FORNECEDOR${suffix}`),
        openReceipt(supplier, '   '),
        withAccessKey(openDanfe(supplier, rawKey, `D${suffix}`), maskedKey),
        openDanfe(freshSupplier(), digits(44), `E${suffix}`),
        refused,
      ];
      for (const sample of samples) {
        seededIds.push(sample.document.id as unknown as string);
        assert.equal((await legacyRepo.create(sample, [])).ok, true);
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
