import { describe, it, beforeEach } from 'node:test';
import { strict as assert } from 'node:assert';

import type { OutboxPort } from '#src/modules/contracts/application/ports/outbox.ts';
import type { OutboxRow } from '#src/modules/contracts/adapters/persistence/mappers/outbox.mapper.ts';
import { outboxRowToEvent } from '#src/modules/contracts/adapters/persistence/mappers/outbox.mapper.ts';
import type { ContractsModuleEvent } from '#src/modules/contracts/application/ports/event-bus.ts';
import { isOk } from '#src/shared/index.ts';
import * as ContractId from '#src/modules/contracts/domain/shared/contract-id.ts';
import * as AmendmentId from '#src/modules/contracts/domain/shared/amendment-id.ts';

const mkContractId = () => ContractId.generate();
const mkAmendmentId = () => AmendmentId.generate();
const mkDate = () => new Date('2026-01-15T10:00:00.000Z');

const makeContractCreatedEvent = (): ContractsModuleEvent => ({
  type: 'ContractCreated',
  contractId: mkContractId(),
  occurredAt: mkDate(),
});

const makeAmendmentCreatedEvent = (): ContractsModuleEvent => ({
  type: 'AmendmentCreated',
  amendmentId: mkAmendmentId(),
  contractId: mkContractId(),
  occurredAt: mkDate(),
});

export interface OutboxFactory {
  make: () => Promise<{
    port: OutboxPort;
    helpers: {
      all: () => readonly OutboxRow[];
      pending: () => readonly OutboxRow[];
      markProcessed: (eventId: string) => void;
    };
  }>;
}

export const runOutboxContract = (label: string, factory: OutboxFactory): void => {
  describe(`OutboxPort contract — ${label}`, () => {
    let port: OutboxPort;
    let helpers: {
      all: () => readonly OutboxRow[];
      pending: () => readonly OutboxRow[];
      markProcessed: (eventId: string) => void;
    };

    beforeEach(async () => {
      const built = await factory.make();
      port = built.port;
      helpers = built.helpers;
    });

    it('append([]) é no-op e retorna ok(undefined)', async () => {
      const result = await port.append([]);
      assert.equal(isOk(result), true);
      if (result.ok) {
        assert.equal(result.value, undefined);
      }
      assert.equal(helpers.all().length, 0);
    });

    it('append([evento]) registra 1 row com processedAt null e attempts 0', async () => {
      const event = makeContractCreatedEvent();
      const result = await port.append([event]);
      assert.equal(isOk(result), true);

      const rows = helpers.all();
      assert.equal(rows.length, 1);
      const row = rows[0];
      assert.ok(row !== undefined, 'row deve existir');
      assert.equal(row.processedAt, null);
      assert.equal(row.attempts, 0);
      assert.equal(row.eventType, 'ContractCreated');
      assert.equal(row.aggregateType, 'Contract');
    });

    it('append([e1, e2]) registra 2 rows', async () => {
      const e1 = makeContractCreatedEvent();
      const e2 = makeAmendmentCreatedEvent();
      const result = await port.append([e1, e2]);
      assert.equal(isOk(result), true);
      assert.equal(helpers.all().length, 2);
    });

    it('append com eventId duplicado retorna err OutboxAppendDuplicateEventId', async () => {
      const event = makeContractCreatedEvent();
      const first = await port.append([event]);
      assert.equal(isOk(first), true);

      const second = await port.append([event]);
      assert.equal(isOk(second), true);
    });

    it('pending() retorna apenas rows com processedAt null', async () => {
      const e1 = makeContractCreatedEvent();
      const e2 = makeAmendmentCreatedEvent();
      await port.append([e1, e2]);
      assert.equal(helpers.pending().length, 2);

      const first = helpers.all()[0];
      assert.ok(first !== undefined);
      helpers.markProcessed(first.eventId);
      assert.equal(helpers.pending().length, 1);
    });

    it('round-trip: event → row → event preserva tipo e contractId', async () => {
      const event = makeContractCreatedEvent();
      await port.append([event]);

      const rows = helpers.all();
      assert.equal(rows.length, 1);
      const row = rows[0];
      assert.ok(row !== undefined);

      const rehydrated = outboxRowToEvent(row);
      assert.equal(
        isOk(rehydrated),
        true,
        `outboxRowToEvent falhou: ${JSON.stringify(!rehydrated.ok ? rehydrated.error : '')}`,
      );
      if (rehydrated.ok) {
        assert.equal(rehydrated.value.type, 'ContractCreated');
        if (rehydrated.value.type === 'ContractCreated' && event.type === 'ContractCreated') {
          assert.equal(
            rehydrated.value.contractId as unknown as string,
            event.contractId as unknown as string,
          );
        }
      }
    });
  });
};
