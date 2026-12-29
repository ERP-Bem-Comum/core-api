import { Column, Table, View } from '#external/database-kit/index.ts';

const identity = {
  id: Column.uuid().primaryKey(),
  programNumber: Column.bigInteger(),
  name: Column.text(255),
  sigla: Column.text(20),
};

const status = Column.oneOf(['ATIVO', 'INATIVO'], { length: 16 });

export const programs = Table.define('prg_programs', {
  ...identity,
  director: Column.text(255).nullable(),
  generalCharacteristics: Column.text(2000).nullable(),
  logoKey: Column.identifier(512).nullable(),
  status,
  version: Column.integer(),
  createdAt: Column.timestamp(),
  updatedAt: Column.timestamp(),
});

export const outbox = Table.define('prg_outbox', {
  eventId: Column.fixedUuid().primaryKey(),
  aggregateId: Column.fixedUuid(),
  aggregateType: Column.oneOf(['Program'], { length: 32 }),
  eventType: Column.text(64),
  schemaVersion: Column.smallInteger(),
  occurredAt: Column.timestamp(),
  enqueuedAt: Column.timestamp(),
  processedAt: Column.timestamp().nullable(),
  attempts: Column.smallInteger().default(0),
  payload: Column.text(8192),
});

export type ProgramRow = Table.Row<typeof programs>;

export type OutboxRow = Table.Row<typeof outbox>;

/** Leitura do programa inteiro. */
export const allPrograms = View.ofTable(programs, 'id');

/** Leitura só dos campos que identificam o programa para outros módulos. */
export const programSummaries = View.ofTable(
  Table.define('prg_programs', { ...identity, status }),
  'id',
);
