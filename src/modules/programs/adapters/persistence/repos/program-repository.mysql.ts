import {
  Command,
  Database,
  type DatabaseError,
  Filter,
  Query,
} from '#external/database-kit/index.ts';
import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import { recordFailure } from '#src/shared/observability/event-log.ts';
import { recordDatabaseFailure } from '#src/shared/persistence/database.ts';
import type { Program } from '#src/modules/programs/domain/program/types.ts';
import type { ProgramRepository } from '#src/modules/programs/domain/program/repository.ts';
import type { ProgramsModuleEvent } from '#src/modules/programs/public-api/events.ts';
import { eventToOutboxRow } from '../mappers/outbox.mapper.ts';
import { programFromRow } from '../mappers/program.mapper.ts';
import { allPrograms, outbox, programs, type ProgramRow } from '../schemas/tables.ts';

const LOG_SCOPE = 'program-repo';

const insertProgram = Command.insert(programs);

const insertEvents = Command.insertMany(outbox);

const updateProgram = Command.update(programs, {
  by: ['id'],
  set: [
    'programNumber',
    'name',
    'sigla',
    'director',
    'generalCharacteristics',
    'logoKey',
    'status',
    'version',
    'createdAt',
    'updatedAt',
  ],
});

type Unavailable = Result<never, 'program-repo-unavailable'>;

const databaseFailed = (operation: string, error: DatabaseError.DatabaseError): Unavailable => {
  recordDatabaseFailure(LOG_SCOPE, operation, error);
  return err('program-repo-unavailable');
};

const programOf = (
  operation: string,
  row: ProgramRow,
): Result<Program, 'program-repo-unavailable'> => {
  const program = programFromRow(row);
  if (program.ok) return program;
  recordFailure(LOG_SCOPE, operation, program.error);
  return err('program-repo-unavailable');
};

const appendEvents = async (
  tx: Database.Transaction,
  events: readonly ProgramsModuleEvent[],
): Promise<Result<void, DatabaseError.DatabaseError>> => {
  const now = new Date();
  const written = await Command.run(
    tx,
    insertEvents,
    events.map((event) => eventToOutboxRow(event, now)),
  );
  return written.ok ? ok(undefined) : written;
};

/**
 * Repositório de programas no MySQL.
 *
 * @param db - o banco aberto pelo driver do módulo.
 * @returns o port, com programa e eventos gravados na mesma transação.
 * @see tests/modules/programs/adapters/persistence/program-repository.mysql.test.ts
 */
export const createMysqlProgramRepository = (db: Database.Handle): ProgramRepository => {
  const findOne = async (
    operation: string,
    query: Query.Query<typeof programs.columns>,
  ): Promise<Result<Program | null, 'program-repo-unavailable'>> => {
    const row = await query.first(db);
    if (!row.ok) return databaseFailed(operation, row.error);
    return row.value === null ? ok(null) : programOf(operation, row.value);
  };

  return {
    findById: async (id) =>
      findOne('findById', Query.from(allPrograms).where(Filter.equals('id', String(id)))),

    findBySigla: async (siglaNormalized) =>
      findOne(
        'findBySigla',
        Query.from(allPrograms).where(Filter.equals('sigla', siglaNormalized)),
      ),

    listPaged: async ({ page, limit, order, search, status }) => {
      const term = search === '' ? undefined : search;
      const found = await Query.from(allPrograms)
        .where(
          Filter.all(
            Filter.equals('status', status),
            Filter.any(Filter.contains('name', term), Filter.contains('sigla', term)),
          ),
        )
        .orderBy('programNumber', order === 'DESC' ? 'desc' : 'asc')
        .page({ number: page, size: limit })
        .run(db);
      if (!found.ok) return databaseFailed('listPaged', found.error);
      const items: Program[] = [];
      for (const row of found.value.items) {
        const program = programOf('listPaged', row);
        if (!program.ok) return program;
        items.push(program.value);
      }
      return ok({ items, total: found.value.total });
    },

    nextProgramNumber: async () => {
      const last = await Query.from(allPrograms).orderBy('programNumber', 'desc').first(db);
      if (!last.ok) return databaseFailed('nextProgramNumber', last.error);
      return ok((last.value?.programNumber ?? 0) + 1);
    },

    create: async (program, events) => {
      const created = await Database.transaction(db, { label: 'program-create' }, async (tx) => {
        const inserted = await Command.run(tx, insertProgram, program);
        return inserted.ok ? appendEvents(tx, events) : inserted;
      });
      if (created.ok) return ok(undefined);
      if (created.error.tag === 'duplicate-key') return err('program-repo-conflict');
      return databaseFailed('create', created.error);
    },

    save: async (program, events) => {
      const saved = await Database.transaction(
        db,
        { label: 'program-save' },
        async (tx): Promise<Result<void, DatabaseError.DatabaseError | 'not-found'>> => {
          const updated = await Command.run(tx, updateProgram, program);
          if (!updated.ok) return updated;
          return updated.value.affectedRows === 0 ? err('not-found') : appendEvents(tx, events);
        },
      );
      if (saved.ok) return ok(undefined);
      if (saved.error === 'not-found') return err('program-not-found');
      return databaseFailed('save', saved.error);
    },
  };
};
