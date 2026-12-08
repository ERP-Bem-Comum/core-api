import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { findInsertsAfterLockedRead } from './locked-read-scan.ts';
import type { InsertAfterLockedRead } from './locked-read-scan.ts';
import { withSourceFiles } from './ts-ast.ts';

const scan = (source: string): readonly InsertAfterLockedRead[] => {
  const dir = mkdtempSync(join(tmpdir(), 'locked-read-scan-'));
  const file = join(dir, 'fixture.ts');
  try {
    writeFileSync(file, source);
    return withSourceFiles([file], (files) => {
      const sf = files.get(file);
      if (sf === undefined) throw new Error('fixture não abriu');
      return findInsertsAfterLockedRead(sf);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const LOCK_THEN_INSERT_OR_UPDATE = `
export const save = async (db, row) =>
  db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.id, row.id))
      .for('update');
    if (existing[0] === undefined) {
      await tx.insert(accounts).values(row);
      return;
    }
    await tx.update(accounts).set(row).where(eq(accounts.id, row.id));
  });
`;

describe('findInsertsAfterLockedRead — o que é o idioma', () => {
  it('acusa a leitura travada seguida de INSERT na mesma tabela, com as duas linhas', () => {
    assert.deepEqual(scan(LOCK_THEN_INSERT_OR_UPDATE), [
      { table: 'accounts', lockedReadLine: 4, insertLine: 10 },
    ]);
  });

  it('acusa também quando a tabela vem qualificada pelo schema', () => {
    const found = scan(`
      export const save = async (db, schema, row) =>
        db.transaction(async (tx) => {
          await tx.select().from(schema.authUser).where(eq(schema.authUser.id, row.id)).for('update');
          await tx.insert(schema.authUser).values(row);
        });
    `);

    assert.deepEqual(
      found.map((f) => f.table),
      ['authUser'],
    );
  });

  it('acusa dentro de função auxiliar que recebe a transação, mesmo com o INSERT fora do laço', () => {
    const found = scan(`
      export const upsertInTx = async (tx, rows) => {
        const creating = [];
        for (const row of rows) {
          const existing = await tx.select().from(plans).where(eq(plans.id, row.id)).for('update');
          if (existing[0] === undefined) creating.push(row);
        }
        await Promise.all(creating.map(async (row) => tx.insert(plans).values(row)));
      };
    `);

    assert.deepEqual(
      found.map((f) => f.table),
      ['plans'],
    );
  });
});

describe('findInsertsAfterLockedRead — o que não é o idioma', () => {
  it('não acusa a leitura travada seguida só de UPDATE', () => {
    const found = scan(`
      export const save = async (db, row) =>
        db.transaction(async (tx) => {
          await tx.select().from(accounts).where(eq(accounts.id, row.id)).for('update');
          await tx.update(accounts).set(row).where(eq(accounts.id, row.id));
        });
    `);

    assert.deepEqual(found, []);
  });

  it('não acusa a linha materializada ANTES de ser travada', () => {
    const found = scan(`
      export const allocate = async (db, key) =>
        db.transaction(async (tx) => {
          await tx.insert(sequences).values({ key, next: 1 }).onDuplicateKeyUpdate({ set: { key } });
          await tx.select().from(sequences).where(eq(sequences.key, key)).for('update');
          await tx.update(sequences).set({ next: 2 }).where(eq(sequences.key, key));
        });
    `);

    assert.deepEqual(found, []);
  });

  it('não acusa INSERT em tabela diferente da que foi travada', () => {
    const found = scan(`
      export const reserve = async (db, ids, row) =>
        db.transaction(async (tx) => {
          await tx.select().from(payables).where(inArray(payables.id, ids)).for('update');
          await tx.insert(remittances).values(row);
        });
    `);

    assert.deepEqual(found, []);
  });

  it('não acusa o claim de fila com SKIP LOCKED', () => {
    const found = scan(`
      export const claim = async (db, row) =>
        db.transaction(async (tx) => {
          await tx.select().from(outbox).limit(10).for('update', { skipLocked: true });
          await tx.insert(outbox).values(row);
        });
    `);

    assert.deepEqual(found, []);
  });

  it('não acusa INSERT de outra transação do mesmo arquivo', () => {
    const found = scan(`
      export const create = async (db, row) => db.insert(accounts).values(row);
      export const remove = async (db, id) =>
        db.transaction(async (tx) => {
          await tx.select().from(accounts).where(eq(accounts.id, id)).for('update');
          await tx.delete(accounts).where(eq(accounts.id, id));
        });
      export const createLater = async (db, row) =>
        db.transaction(async (tx) => {
          await tx.insert(accounts).values(row);
        });
    `);

    assert.deepEqual(found, []);
  });
});
