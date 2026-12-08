import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { runWithCorrelation } from '#src/shared/observability/correlation.ts';
import {
  recordEvent,
  recordFailure,
  withEventLogSink,
} from '#src/shared/observability/event-log.ts';
import { captureEvents, FIXED_EVENT_TIME } from '#tests/support/event-log-capture.ts';

describe('shared/observability/event-log — recordEvent', () => {
  it('escreve uma linha JSON por evento, terminada em quebra de linha', async () => {
    const { lines } = await captureEvents(() => {
      recordEvent({ level: 'info', scope: 'exemplo', event: 'coisa-feita', message: 'feito' });
      recordEvent({ level: 'info', scope: 'exemplo', event: 'coisa-feita', message: 'de novo' });
    });
    assert.equal(lines.length, 2);
    for (const line of lines) {
      assert.equal(line.endsWith('\n'), true);
      assert.equal(line.trimEnd().includes('\n'), false);
    }
  });

  it('usa as chaves do Pino: level numérico, time em milissegundos e msg', async () => {
    const { events } = await captureEvents(() => {
      recordEvent({ level: 'info', scope: 'exemplo', event: 'coisa-feita', message: 'feito' });
    });
    assert.deepEqual(events, [
      { level: 30, time: FIXED_EVENT_TIME, scope: 'exemplo', event: 'coisa-feita', msg: 'feito' },
    ]);
  });

  it('info, warn e error viram 30, 40 e 50', async () => {
    const { events } = await captureEvents(() => {
      for (const level of ['info', 'warn', 'error'] as const) {
        recordEvent({ level, scope: 'exemplo', event: 'nivel', message: level });
      }
    });
    assert.deepEqual(
      events.map((event) => event['level']),
      [30, 40, 50],
    );
  });

  it('os campos do evento entram na linha, ao lado das chaves fixas', async () => {
    const { events } = await captureEvents(() => {
      recordEvent({
        level: 'warn',
        scope: 'exemplo',
        event: 'tentativa',
        message: 'repetindo',
        fields: { attempt: 2, waitMs: 50, final: false, label: null },
      });
    });
    assert.deepEqual(events[0], {
      level: 40,
      time: FIXED_EVENT_TIME,
      attempt: 2,
      waitMs: 50,
      final: false,
      label: null,
      scope: 'exemplo',
      event: 'tentativa',
      msg: 'repetindo',
    });
  });

  it('campo com nome de chave fixa não sobrescreve a chave fixa', async () => {
    const { events } = await captureEvents(() => {
      recordEvent({
        level: 'error',
        scope: 'exemplo',
        event: 'real',
        message: 'mensagem real',
        fields: { level: 10, time: 1, scope: 'forjado', event: 'forjado', msg: 'forjada' },
      });
    });
    assert.deepEqual(events[0], {
      level: 50,
      time: FIXED_EVENT_TIME,
      scope: 'exemplo',
      event: 'real',
      msg: 'mensagem real',
    });
  });

  it('dentro de um escopo de correlação, a linha leva o correlationId', async () => {
    const { events } = await captureEvents(() => {
      runWithCorrelation('corr-123', () => {
        recordEvent({ level: 'info', scope: 'exemplo', event: 'coisa-feita', message: 'feito' });
      });
    });
    assert.equal(events[0]?.['correlationId'], 'corr-123');
  });

  it('fora de escopo de correlação, a linha não tem a chave correlationId', async () => {
    const { events } = await captureEvents(() => {
      recordEvent({ level: 'info', scope: 'exemplo', event: 'coisa-feita', message: 'feito' });
    });
    assert.equal('correlationId' in (events[0] ?? {}), false);
  });

  it('valor com quebra de linha não forja uma segunda linha (CWE-117)', async () => {
    const { lines, events } = await captureEvents(() => {
      recordEvent({
        level: 'error',
        scope: 'exemplo',
        event: 'entrada-suspeita',
        message: 'valor recusado',
        fields: { raw: '80\n{"level":50,"msg":"linha forjada"}' },
      });
    });
    assert.equal(lines.length, 1);
    assert.equal(lines[0]?.trimEnd().includes('\n'), false);
    assert.equal(events[0]?.['raw'], '80\n{"level":50,"msg":"linha forjada"}');
  });

  it('o escritor trocado vale só dentro do escopo, inclusive depois de await', async () => {
    const inner: string[] = [];
    const outer = await captureEvents(async () => {
      await withEventLogSink(
        {
          write: (line) => {
            inner.push(line);
          },
          now: () => 1,
        },
        async () => {
          await Promise.resolve();
          recordEvent({ level: 'info', scope: 'dentro', event: 'e', message: 'm' });
        },
      );
      recordEvent({ level: 'info', scope: 'fora', event: 'e', message: 'm' });
    });
    assert.equal(inner.length, 1);
    assert.deepEqual(
      outer.events.map((event) => event['scope']),
      ['fora'],
    );
  });

  it('sem escritor trocado, a linha vai para o stderr do processo', (t) => {
    const written: string[] = [];
    t.mock.method(process.stderr, 'write', (chunk: string): boolean => {
      written.push(chunk);
      return true;
    });
    recordEvent({ level: 'info', scope: 'exemplo', event: 'coisa-feita', message: 'feito' });
    assert.equal(written.length, 1);
    const parsed = JSON.parse(written[0] ?? '') as Readonly<Record<string, unknown>>;
    assert.equal(parsed['event'], 'coisa-feita');
    assert.equal(typeof parsed['time'], 'number');
  });
});

describe('shared/observability/event-log — recordFailure', () => {
  it('registra um erro com a operação e a causa em texto', async () => {
    const { events } = await captureEvents(() => {
      recordFailure('fin-exemplo-repo', 'save', new Error('conexão recusada'));
    });
    assert.deepEqual(events, [
      {
        level: 50,
        time: FIXED_EVENT_TIME,
        operation: 'save',
        cause: 'Error: conexão recusada',
        scope: 'fin-exemplo-repo',
        event: 'operation-failed',
        msg: 'save falhou',
      },
    ]);
  });

  it('aceita causa que não é Error', async () => {
    const { events } = await captureEvents(() => {
      recordFailure('fin-exemplo-repo', 'save', 'pool-config-invalid');
    });
    assert.equal(events[0]?.['cause'], 'pool-config-invalid');
  });
});
