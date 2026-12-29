import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { openDatabase, recordDatabaseFailure, targetOf } from '#src/shared/persistence/database.ts';
import { captureEvents } from '#tests/support/event-log-capture.ts';
import { mysqlTestConnectionString } from '#tests/support/mysql-conn.ts';

const CONN = mysqlTestConnectionString({ user: 'core', password: 'pw' });

describe('targetOf: a connection string decide o TLS', () => {
  it('sem `ssl`, ou com `ssl=false`, conecta como hoje, sem TLS', () => {
    assert.deepEqual(targetOf(CONN), { url: CONN, tls: 'local-without-tls' });
    assert.deepEqual(targetOf(`${CONN}?ssl=false`), { url: CONN, tls: 'local-without-tls' });
  });

  it('qualquer outro `ssl` exige certificado conferido e sai da URL', () => {
    for (const value of ['true', '', '{"rejectUnauthorized":false}'])
      assert.deepEqual(targetOf(`${CONN}?ssl=${encodeURIComponent(value)}`), {
        url: CONN,
        tls: 'verify-full',
      });
  });

  it('senha codificada na URL chega intacta', () => {
    const url = mysqlTestConnectionString({ user: 'core', password: 'a%40b%2Fc%25' });
    assert.equal(targetOf(`${url}?ssl=true`).url, url);
  });
});

describe('openDatabase: os limites passam pelo builder compartilhado', () => {
  it('limite inválido é recusado sem abrir pool', () => {
    assert.deepEqual(openDatabase({ connectionString: CONN, connectionLimit: 0 }), {
      ok: false,
      error: 'pool-config-connection-limit-invalid',
    });
  });

  it('configuração válida abre o banco', async () => {
    const opened = openDatabase({ connectionString: CONN });
    assert.ok(opened.ok);
    await opened.value.close();
  });
});

describe('recordDatabaseFailure: a falha do kit vira operation-failed', () => {
  it('leva escopo, operação, texto e código', async () => {
    const { events } = await captureEvents(() => {
      recordDatabaseFailure('escopo', 'operacao', { tag: 'unavailable', code: '1040' });
      recordDatabaseFailure('escopo', 'operacao', { tag: 'deadlock' });
    });
    assert.deepEqual(
      events.map((e) => [e['level'], e['scope'], e['event'], e['operation'], e['code']]),
      [
        [50, 'escopo', 'operation-failed', 'operacao', '1040'],
        [50, 'escopo', 'operation-failed', 'operacao', 'deadlock'],
      ],
    );
    assert.equal(events[0]?.['cause'], 'banco indisponível: 1040');
  });
});
