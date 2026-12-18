import type { FastifyInstance } from 'fastify';

/** Servidor HTTP visto pela suíte: recebe um `Request` da Fetch API e devolve um `Response`. */
export type HttpHandler = (request: Request) => Promise<Response>;

/** Opções de uma chamada do {@link HttpClient}. */
export type HttpRequestOptions = Readonly<{
  /** Corpo serializado como JSON, com `content-type: application/json`. */
  json?: unknown;
  /** Corpo enviado como está, sem serialização. */
  body?: string | Uint8Array;
  /** Token de acesso, enviado como `Authorization: Bearer`. */
  token?: string;
  /** Cabeçalhos da requisição. */
  headers?: Readonly<Record<string, string>>;
}>;

/** Resposta já lida por inteiro, para asserção. */
export type HttpTestResponse = Readonly<{
  /** Status HTTP. */
  status: number;
  /** Cabeçalhos com o nome em minúsculas. */
  headers: Readonly<Record<string, string | undefined>>;
  /** Corpo decodificado como UTF-8, com o BOM preservado. */
  text: string;
  /** Corpo em bytes. */
  bytes: Uint8Array;
  /** Corpo interpretado como JSON. */
  json: () => unknown;
}>;

type HttpCall = (path: string, options?: HttpRequestOptions) => Promise<HttpTestResponse>;

/** Verbo HTTP aceito pelo {@link HttpClient}. */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Cliente HTTP de teste, um método por verbo e o `send` para o verbo que vem de uma variável. */
export type HttpClient = Readonly<{
  get: HttpCall;
  post: HttpCall;
  put: HttpCall;
  patch: HttpCall;
  delete: HttpCall;
  send: (
    method: HttpMethod,
    path: string,
    options?: HttpRequestOptions,
  ) => Promise<HttpTestResponse>;
}>;

const TEST_ORIGIN = 'http://core-api.test';

const toRequest = (method: string, path: string, options: HttpRequestOptions): Request => {
  const headers = new Headers(options.headers);
  if (options.token !== undefined) headers.set('authorization', `Bearer ${options.token}`);
  const body = options.json === undefined ? options.body : JSON.stringify(options.json);
  if (options.json !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new Request(new URL(path, TEST_ORIGIN), { method, headers, body: body ?? null });
};

const headerRecord = (headers: Headers): Readonly<Record<string, string>> => {
  const record: Record<string, string> = {};
  for (const [name, value] of headers) {
    const previous = record[name];
    record[name] = previous === undefined ? value : `${previous}, ${value}`;
  }
  return record;
};

const readResponse = async (response: Response): Promise<HttpTestResponse> => {
  const bytes = new Uint8Array(await response.arrayBuffer());
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  return {
    status: response.status,
    headers: headerRecord(response.headers),
    text,
    bytes,
    json: () => JSON.parse(text) as unknown,
  };
};

/**
 * Monta o cliente de teste sobre um {@link HttpHandler}.
 *
 * @param handler - servidor que atende as chamadas
 * @returns um método por verbo, que devolve a resposta lida por inteiro
 * @see tests/support/http-client.test.ts
 */
export const httpClient = (handler: HttpHandler): HttpClient => {
  const send = async (
    method: HttpMethod,
    path: string,
    options: HttpRequestOptions = {},
  ): Promise<HttpTestResponse> => readResponse(await handler(toRequest(method, path, options)));
  const call =
    (method: HttpMethod): HttpCall =>
    (path, options) =>
      send(method, path, options);
  return {
    get: call('GET'),
    post: call('POST'),
    put: call('PUT'),
    patch: call('PATCH'),
    delete: call('DELETE'),
    send,
  };
};

const BODYLESS_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

const toHeaders = (raw: Readonly<Record<string, unknown>>): Headers => {
  const headers = new Headers();
  for (const [name, value] of Object.entries(raw)) {
    const values = Array.isArray(value) ? value : [value];
    for (const item of values) {
      if (item !== undefined) headers.append(name, String(item));
    }
  }
  return headers;
};

/**
 * Adapta uma instância Fastify a {@link HttpHandler}, atendendo pelo `inject` sem abrir porta.
 *
 * @param app - instância Fastify com as rotas registradas
 * @returns o handler que converte `Request` em `inject` e a resposta em `Response`
 * @see tests/support/http-client.test.ts
 */
export const fastifyHandler =
  (app: Pick<FastifyInstance, 'inject'>): HttpHandler =>
  async (request) => {
    const url = new URL(request.url);
    const payload = new Uint8Array(await request.arrayBuffer());
    const res = await app.inject({
      method: request.method as 'GET',
      url: `${url.pathname}${url.search}`,
      headers: Object.fromEntries(request.headers),
      ...(payload.byteLength > 0 ? { payload: Buffer.from(payload) } : {}),
    });
    const body = BODYLESS_STATUSES.has(res.statusCode) ? null : new Uint8Array(res.rawPayload);
    return new Response(body, { status: res.statusCode, headers: toHeaders(res.headers) });
  };

/**
 * Cliente de teste sobre o app que `buildApp` devolve.
 *
 * @param app - app montado por `buildApp`
 * @returns o {@link HttpClient} que atende pelo app
 * @see tests/support/http-client.test.ts
 */
export const request = (app: Pick<FastifyInstance, 'inject'>): HttpClient =>
  httpClient(fastifyHandler(app));
