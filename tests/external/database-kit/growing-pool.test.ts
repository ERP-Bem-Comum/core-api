import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import type { SqlPool } from 'bun';

import { growingPool } from '#external/database-kit/adapters/bun-mysql/growing-pool.ts';
import { gate } from './_support.ts';

const lost = () => Object.assign(new Error('caiu'), { code: 'ERR_MYSQL_CONNECTION_CLOSED' });

const setup = (max: number) => {
  const opened: string[] = [];
  const closed: string[] = [];
  const release = gate();
  const openLane = (): SqlPool => {
    const name = `c${opened.length + 1}`;
    opened.push(name);
    const answer = async (text: string): Promise<string> => {
      if (text === 'wait') await release.opened;
      if (text === 'lost') throw lost();
      if (text === 'invalid') throw new Error('consulta ruim');
      return name;
    };
    const unsafe: SqlPool['unsafe'] = (text) =>
      Object.assign(answer(text), { simple: async () => answer(text) });
    const close = async () => {
      closed.push(name);
      return Promise.resolve();
    };
    return {
      unsafe,
      reserve: async () => Promise.resolve({ unsafe, release: () => undefined, close }),
      close,
    };
  };
  return { pool: growingPool(max, openLane), opened, closed, release };
};

describe('database-kit: pool que cresce sob demanda', () => {
  it('não abre nada antes da primeira consulta, e em série usa uma conexão só', async () => {
    const { pool, opened } = setup(10);
    assert.deepEqual(opened, []);
    for (let i = 0; i < 5; i += 1) assert.equal(await pool.unsafe('ok'), 'c1');
    assert.deepEqual(opened, ['c1']);
  });

  it('abre até o limite, e quem passa dele espera uma vaga', async () => {
    const { pool, opened, release } = setup(2);
    const all = Promise.all([1, 2, 3, 4, 5].map(async () => pool.unsafe('wait')));
    assert.deepEqual(opened, ['c1', 'c2']);
    release.open();
    assert.equal((await all).length, 5);
    assert.deepEqual(opened, ['c1', 'c2']);
  });

  it('conexão reservada não atende mais ninguém até ser devolvida', async () => {
    const { pool } = setup(2);
    const reserved = await pool.reserve();
    assert.equal(await pool.unsafe('ok'), 'c2');
    assert.equal(await pool.unsafe('ok'), 'c2');
    reserved.release();
    assert.equal(await pool.unsafe('ok'), 'c1');
  });

  it('conexão que caiu sai do pool e quem espera recebe uma nova', async () => {
    const { pool, opened, closed } = setup(1);
    const [failed, next] = await Promise.allSettled([pool.unsafe('lost'), pool.unsafe('ok')]);
    assert.equal(failed.status, 'rejected');
    assert.deepEqual(next, { status: 'fulfilled', value: 'c2' });
    assert.deepEqual([opened, closed], [['c1', 'c2'], ['c1']]);
  });

  it('reserva descartada libera a vaga', async () => {
    const { pool } = setup(1);
    const reserved = await pool.reserve();
    const next = pool.unsafe('ok');
    await reserved.close();
    assert.equal(await next, 'c2');
  });

  it('erro de consulta não derruba a conexão', async () => {
    const { pool, opened } = setup(1);
    await assert.rejects(async () => pool.unsafe('invalid'), /consulta ruim/);
    assert.equal(await pool.unsafe('ok'), 'c1');
    assert.deepEqual(opened, ['c1']);
  });

  it('fechar encerra as conexões, recusa quem espera e quem chega depois', async () => {
    const { pool, closed, release } = setup(1);
    const running = pool.unsafe('wait');
    const waiting = assert.rejects(async () => pool.unsafe('ok'), /pool fechado/);
    await pool.close();
    await waiting;
    await assert.rejects(async () => pool.unsafe('ok'), /pool fechado/);
    assert.deepEqual(closed, ['c1']);
    release.open();
    await running;
  });
});
