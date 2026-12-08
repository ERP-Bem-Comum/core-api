import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  installLastResortHandlers,
  processLastResortDeps,
  type LastResortDeps,
  type LastResortFailure,
} from '#src/shared/runtime/last-resort.ts';
import { captureEvents } from '#tests/support/event-log-capture.ts';

type Harness = Readonly<{
  listeners: Map<string, (cause: unknown) => void>;
  writes: string[];
  order: string[];
  deps: LastResortDeps;
}>;

const makeHarness = (): Harness => {
  const listeners = new Map<string, (cause: unknown) => void>();
  const writes: string[] = [];
  const order: string[] = [];
  const deps: LastResortDeps = {
    on: (event, listener) => {
      listeners.set(event, listener);
    },
    exit: () => {
      order.push('exit');
    },
    write: (message) => {
      writes.push(message);
    },
  };
  return { listeners, writes, order, deps };
};

describe('last-resort — o que vai para o registro de eventos', () => {
  it('o erro fatal e a falha do shutdown chegam ao write com o tipo e a etapa', async () => {
    const failures: LastResortFailure[] = [];
    const listeners = new Map<string, (cause: unknown) => void>();
    installLastResortHandlers(() => Promise.reject(new Error('pool preso')), {
      on: (event, listener) => {
        listeners.set(event, listener);
      },
      exit: () => undefined,
      write: (_message, failure) => {
        failures.push(failure);
      },
    });

    listeners.get('unhandledRejection')!(new Error('boom'));
    await new Promise((r) => {
      setImmediate(r);
    });

    assert.deepEqual(failures, [
      { kind: 'unhandledRejection', stage: 'fatal' },
      { kind: 'unhandledRejection', stage: 'shutdown-failed' },
    ]);
  });

  it('o write do processo registra process-fatal e process-shutdown-failed como eventos distintos', async () => {
    const { events } = await captureEvents(() => {
      const { write } = processLastResortDeps();
      write('❌ uncaughtException: Error: boom\n', { kind: 'uncaughtException', stage: 'fatal' });
      write('❌ uncaughtException: shutdown falhou: Error: pool preso\n', {
        kind: 'uncaughtException',
        stage: 'shutdown-failed',
      });
    });

    assert.deepEqual(
      events.map((event) => [event['level'], event['scope'], event['event'], event['kind']]),
      [
        [50, 'last-resort', 'process-fatal', 'uncaughtException'],
        [50, 'last-resort', 'process-shutdown-failed', 'uncaughtException'],
      ],
    );
    assert.equal(events[0]?.['msg'], '❌ uncaughtException: Error: boom');
  });
});

describe('last-resort handlers', () => {
  it('CA1: registra uncaughtException e unhandledRejection', () => {
    const h = makeHarness();
    installLastResortHandlers(async () => {
      await Promise.resolve();
    }, h.deps);
    assert.ok(h.listeners.has('uncaughtException'));
    assert.ok(h.listeners.has('unhandledRejection'));
  });

  it('CA2: em uncaughtException loga o tipo+erro, roda shutdown e sai com 1', async () => {
    const h = makeHarness();
    let shutdownCalls = 0;
    installLastResortHandlers(async () => {
      await Promise.resolve();
      shutdownCalls += 1;
    }, h.deps);

    h.listeners.get('uncaughtException')!(new Error('boom'));
    await new Promise((r) => {
      setImmediate(r);
    });

    assert.equal(shutdownCalls, 1);
    assert.deepEqual(h.order, ['exit']);
    assert.match(h.writes.join(''), /uncaughtException/);
    assert.match(h.writes.join(''), /boom/);
  });

  it('CA3: exit ocorre DEPOIS de shutdown resolver', async () => {
    const h = makeHarness();
    installLastResortHandlers(async () => {
      await Promise.resolve();
      h.order.push('shutdown');
    }, h.deps);

    h.listeners.get('unhandledRejection')!('falha-async');
    await new Promise((r) => {
      setImmediate(r);
    });

    assert.deepEqual(h.order, ['shutdown', 'exit']);
  });

  it('CA4: shutdown que REJEITA não vira unhandledRejection, e exit(1) roda mesmo assim', async () => {
    const h = makeHarness();
    const solta: unknown[] = [];
    const capturar = (reason: unknown): void => {
      solta.push(reason);
    };
    process.on('unhandledRejection', capturar);

    try {
      installLastResortHandlers(async () => {
        await Promise.resolve();
        h.order.push('shutdown');
        throw new Error('pool.end falhou');
      }, h.deps);

      h.listeners.get('uncaughtException')!('boom');
      await new Promise((r) => {
        setImmediate(r);
      });
      await new Promise((r) => {
        setImmediate(r);
      });

      assert.deepEqual(solta, [], 'shutdown que rejeita produziu unhandledRejection');
      assert.deepEqual(
        h.order,
        ['shutdown', 'exit'],
        'exit(1) MUST rodar mesmo com shutdown falho',
      );
    } finally {
      process.off('unhandledRejection', capturar);
    }
  });
});
