import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { DrizzleQueryError } from 'drizzle-orm';

import { runWithCorrelation } from '#src/shared/observability/correlation.ts';
import {
  causeFieldsOf,
  describeCause,
  recordEvent,
  recordFailure,
  withEventLogSink,
  type EventFields,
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

  it('campo com nome de chave fixa é recusado pelo tipo', () => {
    const accepted: EventFields = { attempt: 1 };
    // @ts-expect-error
    const rejected: EventFields = { correlationId: 'corr-1' };
    assert.notEqual(accepted, rejected);
  });

  it('campo com nome de chave fixa que fure o tipo não sobrescreve a chave fixa', async () => {
    const forged = {
      level: 10,
      time: 1,
      scope: 'forjado',
      event: 'forjado',
      msg: 'forjada',
    } as unknown as EventFields;
    const { events } = await captureEvents(() => {
      recordEvent({
        level: 'error',
        scope: 'exemplo',
        event: 'real',
        message: 'mensagem real',
        fields: forged,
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

  it('leva code e errno do erro como campos, quando existem', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
      errno: -111,
    });
    const { events } = await captureEvents(() => {
      recordFailure('fin-exemplo-repo', 'smoke', refused);
    });
    assert.deepEqual([events[0]?.['code'], events[0]?.['errno']], ['ECONNREFUSED', -111]);
  });

  it('lê code e errno do erro embrulhado em cause, e o do próprio erro vence', async () => {
    const driverError = Object.assign(new Error('Deadlock found'), {
      code: 'ER_LOCK_DEADLOCK',
      errno: 1213,
    });
    const wrapped = Object.assign(new Error('Failed query'), { cause: driverError });
    const own = Object.assign(new Error('Failed query'), { cause: driverError, code: 'OWN_CODE' });
    const { events } = await captureEvents(() => {
      recordFailure('fin-exemplo-repo', 'save', wrapped);
      recordFailure('fin-exemplo-repo', 'save', own);
    });
    assert.deepEqual(
      events.map((event) => [event['code'], event['errno']]),
      [
        ['ER_LOCK_DEADLOCK', 1213],
        ['OWN_CODE', 1213],
      ],
    );
  });

  it('erro sem code nem errno não ganha essas chaves', async () => {
    const { events } = await captureEvents(() => {
      recordFailure('fin-exemplo-repo', 'save', new Error('falha simples'));
    });
    assert.equal('code' in (events[0] ?? {}), false);
    assert.equal('errno' in (events[0] ?? {}), false);
  });

  it('aceita causa que não é Error', async () => {
    const { events } = await captureEvents(() => {
      recordFailure('fin-exemplo-repo', 'save', 'pool-config-invalid');
    });
    assert.equal(events[0]?.['cause'], 'pool-config-invalid');
  });

  it('causa sem toString não faz recordFailure lançar', async () => {
    const { events } = await captureEvents(() => {
      recordFailure('fin-exemplo-repo', 'save', Object.create(null));
    });
    assert.equal(events[0]?.['cause'], '[object Object]');
  });
});

describe('shared/observability/event-log — describeCause e causeFieldsOf', () => {
  it('describeCause devolve o texto da causa e não lança quando o toString lança', () => {
    const hostile = {
      toString: () => {
        throw new Error('toString quebrado');
      },
    };
    assert.equal(describeCause(new Error('boom')), 'Error: boom');
    assert.equal(describeCause(Object.create(null)), '[object Object]');
    assert.equal(describeCause(hostile), '[object Object]');
  });

  it('describeCause omite os parâmetros da query que falhou e mantém o SQL', () => {
    const failedQuery = new DrizzleQueryError(
      'insert into auth_user (email, password_hash) values (?, ?)',
      ['pessoa@example.org', '$argon2id$hash'],
      new Error('Duplicate entry'),
    );
    const text = describeCause(failedQuery);
    assert.equal(
      text,
      'Error: Failed query: insert into auth_user (email, password_hash) values (?, ?)\nparams: [omitidos]',
    );
  });

  it('recordFailure não leva os parâmetros da query para o log, mas leva o code do driver', async () => {
    const driverError = Object.assign(new Error('Duplicate entry'), {
      code: 'ER_DUP_ENTRY',
      errno: 1062,
    });
    const failedQuery = new DrizzleQueryError(
      'insert into auth_user (email) values (?)',
      ['pessoa@example.org'],
      driverError,
    );
    const { lines, events } = await captureEvents(() => {
      recordFailure('user-repo', 'create', failedQuery);
    });
    assert.equal(lines.join('').includes('pessoa@example.org'), false);
    assert.deepEqual([events[0]?.['code'], events[0]?.['errno']], ['ER_DUP_ENTRY', 1062]);
  });

  it('causeFieldsOf leva o texto em cause e o code e o errno do erro', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
      errno: -111,
    });
    assert.deepEqual(causeFieldsOf(refused), {
      cause: 'Error: connect ECONNREFUSED',
      code: 'ECONNREFUSED',
      errno: -111,
    });
  });

  it('causeFieldsOf não lança quando ler code ou errno lança', () => {
    const hostile = Object.defineProperty(new Error('x'), 'code', {
      get: () => {
        throw new Error('getter quebrado');
      },
    });
    assert.deepEqual(causeFieldsOf(hostile), { cause: 'Error: x' });
  });
});
