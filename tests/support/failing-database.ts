import { Database, type DatabaseError } from '#external/database-kit/index.ts';

const dialect: Database.Dialect = {
  quote: (identifier) => `\`${identifier}\``,
  escapeLike: (term) => term,
  upsert: () => '',
};

const DONE = { ok: true, value: undefined } as const;

/** Banco em que todo comando falha com `error`, dentro e fora de transação. */
export const failingDatabase = (error: DatabaseError.DatabaseError): Database.Handle => {
  const execute: Database.Driver['execute'] = () => Promise.resolve({ ok: false, error });
  return Database.connect({
    dialect,
    execute,
    openSession: () =>
      Promise.resolve({
        ok: true,
        value: {
          execute,
          savepoint: () => Promise.resolve(DONE),
          rollbackToSavepoint: () => Promise.resolve(DONE),
          commit: () => Promise.resolve(DONE),
          rollback: () => Promise.resolve(),
        },
      }),
    close: () => Promise.resolve(),
  });
};
