import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import Fastify, { type FastifyReply } from 'fastify';

import { err, ok } from '#src/shared/primitives/result.ts';
import { sendCodedError, sendResult } from '#src/shared/http/reply.ts';

const appSending = async (
  code: 'x-not-found' | 'x-unavailable',
  publicMessage?: (code: string, status: number) => string,
) => {
  const app = Fastify({ logger: false });
  app.get('/', (_req, reply) =>
    sendResult(reply, err(code), {
      errors: { 'x-not-found': 404, 'x-unavailable': 503 },
      ...(publicMessage !== undefined ? { publicMessage } : {}),
    }),
  );
  await app.ready();
  return app;
};

const bodyOf = async (app: Awaited<ReturnType<typeof appSending>>) => {
  const res = await app.inject({ method: 'GET', url: '/' });
  const body = res.json() as { error: { code: string; message: string } };
  await app.close();
  return { status: res.statusCode, code: body.error.code, message: body.error.message };
};

const statusWhen = async (send: (reply: FastifyReply) => Promise<void>) => {
  const app = Fastify({ logger: false });
  app.get('/', (_req, reply) => send(reply));
  await app.ready();
  const res = await app.inject({ method: 'GET', url: '/' });
  await app.close();
  return res.statusCode;
};

describe('sendResult — mapa de erros', () => {
  it('o mapa de erros declara o status de todo código do erro: deixar um de fora não compila', async () => {
    const code = 'x-unavailable' as 'x-not-found' | 'x-unavailable';
    const status = await statusWhen((reply) =>
      // @ts-expect-error
      sendResult(reply, err(code), { errors: { 'x-not-found': 404 } }),
    );
    assert.equal(status, 500);
  });

  it('com erro possível, omitir o mapa de erros não compila', async () => {
    const code = 'x-not-found' as 'x-not-found' | 'x-unavailable';
    const status = await statusWhen((reply) =>
      // @ts-expect-error
      sendResult(reply, err(code), { ok: 204 }),
    );
    assert.equal(status, 500);
  });

  it('sem erro possível, o mapa de erros e as opções podem ser omitidos', async () => {
    assert.deepEqual(
      [
        await statusWhen((reply) => sendResult(reply, ok('feito'))),
        await statusWhen((reply) => sendResult(reply, ok(undefined), { ok: 204 })),
      ],
      [200, 204],
    );
  });

  it('o status declarado no mapa é o da resposta', async () => {
    const code = 'x-not-found' as 'x-not-found' | 'x-unavailable';
    const status = await statusWhen((reply) =>
      sendResult(reply, err(code), { errors: { 'x-not-found': 404, 'x-unavailable': 503 } }),
    );
    assert.equal(status, 404);
  });
});

describe('sendCodedError — erro com o código no envelope', () => {
  const sending = async (status: number) => {
    const lines: string[] = [];
    const app = Fastify({
      logger: {
        level: 'error',
        stream: {
          write: (line: string) => {
            lines.push(line);
          },
        },
      },
    });
    app.get('/', (_req, reply) => sendCodedError(reply, 'x-code', status, 'frase pública'));
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/' });
    await app.close();
    const body = res.json() as { error: { code: string; message: string } };
    const logged = lines
      .map((line) => JSON.parse(line) as { msg?: string; errorCode?: string; status?: number })
      .filter((entry) => entry.msg === 'sendResult-server-error')
      .map(({ errorCode, status: loggedStatus }) => ({ errorCode, status: loggedStatus }));
    return { status: res.statusCode, code: body.error.code, message: body.error.message, logged };
  };

  it('responde o status pedido com o código e a frase no envelope, também no 5xx', async () => {
    assert.deepEqual(
      (await Promise.all([sending(404), sending(503)])).map(({ status, code, message }) => ({
        status,
        code,
        message,
      })),
      [
        { status: 404, code: 'x-code', message: 'frase pública' },
        { status: 503, code: 'x-code', message: 'frase pública' },
      ],
    );
  });

  it('registra no log o erro de status 5xx, e só ele', async () => {
    assert.deepEqual(
      (await Promise.all([sending(404), sending(500), sending(503)])).map(({ logged }) => logged),
      [[], [{ errorCode: 'x-code', status: 500 }], [{ errorCode: 'x-code', status: 503 }]],
    );
  });
});

describe('sendResult — mensagem pública', () => {
  it('sem publicMessage, 4xx mantém o código como mensagem (comportamento de antes)', async () => {
    assert.deepEqual(await bodyOf(await appSending('x-not-found')), {
      status: 404,
      code: 'x-not-found',
      message: 'x-not-found',
    });
  });

  it('sem publicMessage, 5xx mantém o envelope internal de antes', async () => {
    assert.deepEqual(await bodyOf(await appSending('x-unavailable')), {
      status: 503,
      code: 'internal',
      message: 'An internal error occurred',
    });
  });

  it('com publicMessage, 4xx usa a frase dele e mantém o código no campo code', async () => {
    const app = await appSending(
      'x-not-found',
      (code, status) => `frase ${code} ${String(status)}`,
    );
    assert.deepEqual(await bodyOf(app), {
      status: 404,
      code: 'x-not-found',
      message: 'frase x-not-found 404',
    });
  });

  it('com publicMessage, 5xx usa a frase dele e mantém o code internal', async () => {
    const app = await appSending(
      'x-unavailable',
      (code, status) => `frase ${code} ${String(status)}`,
    );
    assert.deepEqual(await bodyOf(app), {
      status: 503,
      code: 'internal',
      message: 'frase x-unavailable 503',
    });
  });
});
