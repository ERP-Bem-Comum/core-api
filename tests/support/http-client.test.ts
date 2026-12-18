import { after, before, describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import Fastify, { type FastifyInstance } from 'fastify';

import {
  fastifyHandler,
  httpClient,
  request,
  type HttpHandler,
} from '#tests/support/http-client.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const buildEchoApp = (): FastifyInstance => {
  const app = Fastify();
  app.addContentTypeParser('image/png', { parseAs: 'buffer' }, (_req, body, done) => {
    done(null, body);
  });
  app.all('/echo', async (req, reply) => {
    await reply.header('x-seen-method', req.method).send({
      method: req.method,
      query: req.query,
      authorization: req.headers.authorization ?? null,
      contentType: req.headers['content-type'] ?? null,
      body: req.body ?? null,
    });
  });
  app.post('/bytes', async (req, reply) => {
    await reply.type('image/png').send(req.body);
  });
  app.delete('/empty', async (_req, reply) => {
    await reply.code(204).send();
  });
  app.get('/cookies', async (_req, reply) => {
    await reply.header('set-cookie', ['a=1', 'b=2']).send('ok');
  });
  return app;
};

describe('httpClient sobre fastifyHandler', () => {
  const app = buildEchoApp();
  const http = httpClient(fastifyHandler(app));

  before(async () => {
    await app.ready();
  });
  after(async () => {
    await app.close();
  });

  it('envia o JSON com content-type application/json e lê a resposta como JSON', async () => {
    const res = await http.post('/echo', { json: { name: 'EPV' } });
    assert.equal(res.status, 200);
    assert.deepEqual(res.json(), {
      method: 'POST',
      query: {},
      authorization: null,
      contentType: 'application/json',
      body: { name: 'EPV' },
    });
  });

  it('o token vira o cabeçalho Authorization Bearer', async () => {
    const res = await http.get('/echo', { token: 'abc' });
    assert.equal((res.json() as { authorization: string }).authorization, 'Bearer abc');
  });

  it('preserva a query string do caminho', async () => {
    const res = await http.get('/echo?page=2&search=escola');
    assert.deepEqual((res.json() as { query: unknown }).query, { page: '2', search: 'escola' });
  });

  it('cada verbo chega ao servidor com o método certo', async () => {
    for (const verb of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const res = await http[verb]('/echo');
      assert.equal(res.headers['x-seen-method'], verb.toUpperCase());
    }
  });

  it('send usa o verbo recebido como argumento', async () => {
    const res = await http.send('PATCH', '/echo', { json: { a: 1 } });
    assert.equal(res.headers['x-seen-method'], 'PATCH');
    assert.deepEqual((res.json() as { body: unknown }).body, { a: 1 });
  });

  it('envia e recebe bytes sem alterá-los', async () => {
    const res = await http.post('/bytes', { body: PNG, headers: { 'content-type': 'image/png' } });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'image/png');
    assert.deepEqual(res.bytes, PNG);
  });

  it('expõe o corpo como texto', async () => {
    const res = await http.get('/cookies');
    assert.equal(res.text, 'ok');
  });

  it('o texto preserva o BOM do UTF-8', async () => {
    const res = await http.post('/bytes', {
      body: new Uint8Array([0xef, 0xbb, 0xbf, 0x61]),
      headers: { 'content-type': 'image/png' },
    });
    assert.equal(res.text, '\uFEFFa');
  });

  it('resposta 204 chega com corpo vazio', async () => {
    const res = await http.delete('/empty');
    assert.equal(res.status, 204);
    assert.equal(res.text, '');
  });

  it('cabeçalho repetido na resposta chega junto, separado por vírgula', async () => {
    const res = await http.get('/cookies');
    assert.equal(res.headers['set-cookie'], 'a=1, b=2');
  });

  it('rota inexistente devolve o status do servidor, sem lançar', async () => {
    const res = await http.get('/nao-existe');
    assert.equal(res.status, 404);
  });
});

describe('request', () => {
  it('atende pelo app sem abrir porta', async () => {
    const app = buildEchoApp();
    const res = await request(app).get('/echo', { token: 't' });
    assert.equal(res.status, 200);
    assert.equal((res.json() as { authorization: string }).authorization, 'Bearer t');
    await app.close();
  });
});

describe('httpClient sobre qualquer HttpHandler', () => {
  it('aceita um handler Fetch puro, sem framework', async () => {
    const handler: HttpHandler = (incoming) =>
      Promise.resolve(Response.json({ url: new URL(incoming.url).pathname }, { status: 201 }));
    const res = await httpClient(handler).get('/qualquer');
    assert.equal(res.status, 201);
    assert.deepEqual(res.json(), { url: '/qualquer' });
  });
});
