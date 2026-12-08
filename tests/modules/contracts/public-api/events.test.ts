import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  CONTRACTS_SCHEMA_VERSION,
  isContractsModuleEvent,
  decodeContractsModuleEventV1,
  decoderInvalidShape,
  decoderSchemaVersionMismatch,
  decoderInvalidPayload,
} from '#src/modules/contracts/public-api/events.ts';
import type {
  ContractsModuleEvent,
  DecoderError,
  DecoderInvalidShape,
  DecoderSchemaVersionMismatch,
  DecoderInvalidPayload,
  OutboxRow,
} from '#src/modules/contracts/public-api/events.ts';
import { isOk, isErr } from '#src/shared/index.ts';

const mkDate = (iso: string) => new Date(iso);
const NOW = mkDate('2026-01-15T10:00:00.000Z');

const UUID_EVENT = '12345678-1234-4abc-8def-123456789012';
const UUID_CONTRACT = 'abcdef12-abcd-4abc-9abc-abcdef123456';

/** Cria uma OutboxRow v1 válida para ContractCreated. */
const mkValidContractCreatedRow = (): OutboxRow => ({
  eventId: UUID_EVENT,
  aggregateId: UUID_CONTRACT,
  aggregateType: 'Contract',
  eventType: 'ContractCreated',
  schemaVersion: 1,
  occurredAt: NOW,
  enqueuedAt: NOW,
  processedAt: null,
  attempts: 0,
  payload: JSON.stringify({
    contractId: UUID_CONTRACT,
    occurredAt: NOW.toISOString(),
  }),
});

describe('CONTRACTS_SCHEMA_VERSION', () => {
  it('CA-T1: deve ser 1', () => {
    assert.strictEqual(CONTRACTS_SCHEMA_VERSION, 1);
  });
});

describe('isContractsModuleEvent — casos válidos', () => {
  const validTypes = [
    'ContractCreated',
    'ContractStateUpdated',
    'ContractEnded',
    'AmendmentCreated',
    'AmendmentDocumentAttached',
    'AmendmentHomologated',
  ] as const;

  for (const eventType of validTypes) {
    it(`CA-T2: deve aceitar { type: '${eventType}' }`, () => {
      const candidate = { type: eventType, contractId: 'some-id', occurredAt: NOW };

      const result = isContractsModuleEvent(candidate);

      assert.strictEqual(result, true);
    });
  }
});

describe('isContractsModuleEvent — type desconhecido', () => {
  it("CA-T3: deve rejeitar { type: 'UnknownEvent' }", () => {
    const candidate = { type: 'UnknownEvent', contractId: 'some-id' };

    const result = isContractsModuleEvent(candidate);

    assert.strictEqual(result, false);
  });

  it("CA-T3: deve rejeitar { type: 'contractcreated' } (case-sensitive)", () => {
    const candidate = { type: 'contractcreated' };

    const result = isContractsModuleEvent(candidate);

    assert.strictEqual(result, false);
  });
});

describe('isContractsModuleEvent — não-objetos e objetos sem type', () => {
  it('CA-T4: deve rejeitar null', () => {
    assert.strictEqual(isContractsModuleEvent(null), false);
  });

  it('CA-T4: deve rejeitar string primitiva', () => {
    assert.strictEqual(isContractsModuleEvent('ContractCreated'), false);
  });

  it('CA-T4: deve rejeitar número primitivo', () => {
    assert.strictEqual(isContractsModuleEvent(42), false);
  });

  it('CA-T4: deve rejeitar objeto sem campo type', () => {
    assert.strictEqual(isContractsModuleEvent({ contractId: 'abc' }), false);
  });

  it('CA-T4: deve rejeitar objeto com type não-string (número)', () => {
    assert.strictEqual(isContractsModuleEvent({ type: 123 }), false);
  });

  it('CA-T4: deve rejeitar undefined', () => {
    assert.strictEqual(isContractsModuleEvent(undefined), false);
  });
});

describe('decodeContractsModuleEventV1 — row válida v1', () => {
  it('CA-T5: deve retornar ok com ContractCreated reidratado', () => {
    const row = mkValidContractCreatedRow();

    const result = decodeContractsModuleEventV1(row);

    assert.ok(isOk(result), `esperado ok, obtido: ${JSON.stringify(result)}`);
    assert.strictEqual(result.value.type, 'ContractCreated');
  });

  it('CA-T5: event reidratado passa no type guard isContractsModuleEvent', () => {
    const row = mkValidContractCreatedRow();

    const result = decodeContractsModuleEventV1(row);

    assert.ok(isOk(result));
    assert.ok(isContractsModuleEvent(result.value));
  });
});

describe('decodeContractsModuleEventV1 — schema version mismatch', () => {
  it('CA-T6: deve retornar err(DecoderSchemaVersionMismatch) para schemaVersion 2', () => {
    const row: OutboxRow = { ...mkValidContractCreatedRow(), schemaVersion: 2 };

    const result = decodeContractsModuleEventV1(row);

    assert.ok(isErr(result), `esperado err, obtido: ${JSON.stringify(result)}`);
    assert.strictEqual(result.error.tag, 'DecoderSchemaVersionMismatch');
    const e = result.error as DecoderSchemaVersionMismatch;
    assert.strictEqual(e.expected, 1);
    assert.strictEqual(e.actual, 2);
  });
});

describe('decodeContractsModuleEventV1 — payload corrompido', () => {
  it('CA-T7: deve retornar err(DecoderInvalidPayload) para payload JSON inválido', () => {
    const row: OutboxRow = { ...mkValidContractCreatedRow(), payload: 'not-valid-json{{' };

    const result = decodeContractsModuleEventV1(row);

    assert.ok(isErr(result), `esperado err, obtido: ${JSON.stringify(result)}`);
    assert.strictEqual(result.error.tag, 'DecoderInvalidPayload');
  });

  it('CA-T7: deve retornar err(DecoderInvalidPayload) para payload sem campo contractId', () => {
    const row: OutboxRow = {
      ...mkValidContractCreatedRow(),
      payload: JSON.stringify({ occurredAt: NOW.toISOString() }),
    };

    const result = decodeContractsModuleEventV1(row);

    assert.ok(isErr(result), `esperado err, obtido: ${JSON.stringify(result)}`);
    assert.strictEqual(result.error.tag, 'DecoderInvalidPayload');
  });
});

describe('ContractsModuleEvent — smoke type-level', () => {
  it('CA-T8: o tipo deve aceitar todos os 6 event types (compile-time smoke)', () => {
    const examples: ContractsModuleEvent[] = [
      { type: 'ContractCreated', contractId: 'id' as never, occurredAt: NOW },
      {
        type: 'ContractStateUpdated',
        contractId: 'id' as never,
        amendmentId: 'id' as never,
        occurredAt: NOW,
        newCurrentValue: { cents: 100 } as never,
        newCurrentPeriod: {} as never,
      },
      {
        type: 'ContractEnded',
        contractId: 'id' as never,
        occurredAt: NOW,
        kind: 'Expired',
        terminationReason: null,
      },
      {
        type: 'AmendmentCreated',
        amendmentId: 'id' as never,
        contractId: 'id' as never,
        occurredAt: NOW,
      },
      {
        type: 'AmendmentDocumentAttached',
        amendmentId: 'id' as never,
        signedDocumentRef: 'id' as never,
        occurredAt: NOW,
      },
      {
        type: 'AmendmentHomologated',
        amendmentId: 'id' as never,
        homologatedBy: 'id' as never,
        occurredAt: NOW,
      },
    ];

    assert.strictEqual(examples.length, 6);
  });
});

describe('Case constructors de DecoderError', () => {
  it('decoderInvalidShape produz tagged record correto', () => {
    const e: DecoderInvalidShape = decoderInvalidShape('missing-field');

    assert.strictEqual(e.tag, 'DecoderInvalidShape');
    assert.strictEqual(e.reason, 'missing-field');
  });

  it('decoderSchemaVersionMismatch produz tagged record correto', () => {
    const e: DecoderSchemaVersionMismatch = decoderSchemaVersionMismatch(1, 2);

    assert.strictEqual(e.tag, 'DecoderSchemaVersionMismatch');
    assert.strictEqual(e.expected, 1);
    assert.strictEqual(e.actual, 2);
  });

  it('decoderInvalidPayload produz tagged record correto', () => {
    const mapperError = {
      tag: 'OutboxMapperInvalidPayload' as const,
      reason: 'missing-contractId',
    };

    const e: DecoderInvalidPayload = decoderInvalidPayload(mapperError);

    assert.strictEqual(e.tag, 'DecoderInvalidPayload');
    assert.deepStrictEqual(e.mapperError, mapperError);
  });

  it('DecoderError discriminated union cobre os 3 tags', () => {
    const errors: DecoderError[] = [
      decoderInvalidShape('r'),
      decoderSchemaVersionMismatch(1, 2),
      decoderInvalidPayload({ tag: 'OutboxMapperInvalidPayload', reason: 'r' }),
    ];

    assert.strictEqual(errors.length, 3);
  });
});
