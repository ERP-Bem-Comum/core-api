import { after, before, describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import Fastify from 'fastify';

import { ok, err } from '#src/shared/primitives/result.ts';
import type { AuthContext, HttpGuards } from '#src/shared/http/auth-guards.ts';
import { authContextOf, toFastifyGuards } from '#src/shared/http/fastify-guards.ts';
import { request } from '#tests/support/http-client.ts';

const USER = '11111111-1111-4111-8111-111111111111';

const wiredPermissions: string[] = [];
const issuedContexts = new WeakSet<AuthContext>();
const checkedContexts: AuthContext[] = [];

const guards: HttpGuards = {
  authenticate: (authorization) => {
    if (authorization !== 'Bearer good' && authorization !== 'Bearer reader') {
      return Promise.resolve(err('unauthenticated'));
    }
    const ctx: AuthContext = { userId: USER };
    issuedContexts.add(ctx);
    return Promise.resolve(ok(ctx));
  },
  requirePermission: (permissionName) => {
    wiredPermissions.push(permissionName);
    if (permissionName === 'ghost:read') return () => Promise.resolve(err('unauthenticated'));
    return (ctx) => {
      checkedContexts.push(ctx);
      return Promise.resolve(
        ctx.userId === USER && permissionName === 'doc:read' ? ok(undefined) : err('forbidden'),
      );
    };
  },
  hasPermission: (ctx, permissionName) =>
    Promise.resolve(ctx.userId === USER && permissionName === 'doc:read'),
};

interface ErrBody {
  error: { code: string; message: string; requestId: string };
}

const OK_BODY = (): Promise<{ ok: boolean }> => Promise.resolve({ ok: true });

describe('toFastifyGuards', () => {
  const app = Fastify();
  const hooks = toFastifyGuards(guards);

  before(async () => {
    app.get('/me', { preHandler: [hooks.requireAuth] }, (req) =>
      Promise.resolve(authContextOf(req)),
    );
    app.get('/read', { preHandler: [hooks.requireAuth, hooks.authorize('doc:read')] }, OK_BODY);
    app.get('/write', { preHandler: [hooks.requireAuth, hooks.authorize('doc:write')] }, OK_BODY);
    app.get('/ghost', { preHandler: [hooks.requireAuth, hooks.authorize('ghost:read')] }, OK_BODY);
    app.get('/can', { preHandler: [hooks.requireAuth] }, async (req) => ({
      read: await hooks.hasPermission(req, 'doc:read'),
      write: await hooks.hasPermission(req, 'doc:write'),
    }));
    await app.ready();
  });
  after(async () => {
    await app.close();
  });

  it('requireAuth expõe o AuthContext autenticado ao handler', async () => {
    const res = await request(app).get('/me', { token: 'good' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), { userId: USER });
  });

  it('requireAuth responde 401 com o envelope unauthorized quando a autenticação falha', async () => {
    const res = await request(app).get('/me', { token: 'bad' });
    assert.equal(res.status, 401);
    const body = res.json() as ErrBody;
    assert.equal(body.error.code, 'unauthorized');
    assert.equal(body.error.message, 'Authentication required');
  });

  it('requireAuth responde 401 sem o cabeçalho Authorization', async () => {
    assert.equal((await request(app).get('/me')).status, 401);
  });

  it('authorize deixa passar quando a permissão é concedida', async () => {
    assert.equal((await request(app).get('/read', { token: 'reader' })).status, 200);
  });

  it('authorize responde 403 com o envelope forbidden quando a permissão é negada', async () => {
    const res = await request(app).get('/write', { token: 'good' });
    assert.equal(res.status, 403);
    const body = res.json() as ErrBody;
    assert.equal(body.error.code, 'forbidden');
    assert.equal(body.error.message, 'Forbidden');
  });

  it('authorize recebe o mesmo AuthContext que o authenticate devolveu', async () => {
    checkedContexts.length = 0;
    await request(app).get('/read', { token: 'reader' });
    assert.equal(checkedContexts.length, 1);
    assert.ok(issuedContexts.has(checkedContexts[0]!));
  });

  it('authorize responde 401 quando a checagem não reconhece mais o usuário', async () => {
    const res = await request(app).get('/ghost', { token: 'good' });
    assert.equal(res.status, 401);
    assert.equal((res.json() as ErrBody).error.code, 'unauthorized');
  });

  it('authorize resolve a permissão uma vez, ao montar a rota', async () => {
    await request(app).get('/read', { token: 'reader' });
    assert.deepEqual(wiredPermissions, ['doc:read', 'doc:write', 'ghost:read']);
  });

  it('hasPermission consulta a permissão sem responder pelo handler', async () => {
    const res = await request(app).get('/can', { token: 'good' });
    assert.deepEqual(res.json(), { read: true, write: false });
  });
});
