import Fastify, {
  type FastifyBaseLogger,
  type FastifyInstance,
  type FastifyPluginAsync,
  type RawReplyDefaultExpression,
  type RawRequestDefaultExpression,
  type RawServerDefault,
} from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  serializerCompiler,
  validatorCompiler,
  fastifyZodOpenApiPlugin,
  fastifyZodOpenApiTransformers,
  type FastifyZodOpenApiTypeProvider,
} from 'fastify-zod-openapi';
import { randomUUID } from 'node:crypto';

import { runWithCorrelation } from '#src/shared/observability/correlation.ts';
import { installErrorHandlers } from '#src/shared/http/errors.ts';
import { readHttpConfig, type HttpConfig } from '#src/shared/http/config.ts';
import { isProductionEnv } from '#src/shared/runtime/node-env.ts';

/**
 * Tipo do servidor retornado por buildApp. Preserva o FastifyZodOpenApiTypeProvider
 * (aplicado por withTypeProvider) para que rotas H1+ tenham inferencia automatica
 * de schemas Zod sem reaplicar o provider.
 */
export type FastifyAppWithZod = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression,
  RawReplyDefaultExpression,
  FastifyBaseLogger,
  FastifyZodOpenApiTypeProvider
>;

/**
 * Registro de rota: plugin direto (forma legada → default /api/v2) OU `{ plugin, prefix }`
 * com prefixo explícito (ADR-0033 — `/api/v1` espelha o legado). Uniao retrocompativel:
 * call-sites antigos (auth/contracts) seguem passando o plugin direto.
 */
export type RouteRegistration =
  | FastifyPluginAsync
  | Readonly<{ plugin: FastifyPluginAsync; prefix?: string }>;

export type BuildAppOptions = Readonly<{
  /** Plugins de rotas de negocio. Plugin direto → /api/v2; `{plugin, prefix}` → prefixo dado. Default: []. */
  routes?: readonly RouteRegistration[];
  /** Config HTTP (cors origins, rate-limit). Default: readHttpConfig({}) - origin: false, 200/min. */
  config?: HttpConfig;
}>;

const DEFAULT_API_PREFIX = '/api/v2';

/**
 * Opções do logger Pino com redact de credenciais (BE-050 — web-security-backend).
 * Função pura/testável: nenhum token, cookie ou secret deve aparecer em log.
 */
export const buildLoggerOptions = (
  env: Readonly<Record<string, string | undefined>>,
): Readonly<{ level: string; redact: readonly string[] }> => ({
  level: env['LOG_LEVEL'] ?? 'warn',
  redact: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    'req.headers["x-api-key"]',
    '*.password',
    '*.token',
    '*.accessToken',
    '*.refreshToken',
    '*.secret',
  ],
});

export const buildApp = async (opts: BuildAppOptions = {}): Promise<FastifyAppWithZod> => {
  const config = opts.config ?? readHttpConfig({});
  const loggerOptions = buildLoggerOptions(process.env);
  const app = Fastify({
    logger: { level: loggerOptions.level, redact: [...loggerOptions.redact] },
    genReqId: (req): string => {
      const incomingId = req.headers['x-request-id'];
      if (typeof incomingId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(incomingId)) {
        return incomingId;
      }
      return randomUUID();
    },
    bodyLimit: 1_048_576,
    trustProxy: config.trustProxy,
    requestTimeout: config.requestTimeout,
    keepAliveTimeout: config.keepAliveTimeout,
  }).withTypeProvider<FastifyZodOpenApiTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(fastifyZodOpenApiPlugin);

  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  await app.register(cors, {
    origin: config.corsOrigins.length > 0 ? [...config.corsOrigins] : false,
    credentials: true,
  });

  await app.register(rateLimit, {
    max: config.rateLimitMax,
    timeWindow: config.rateLimitWindow,
    addHeadersOnExceeding: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
  });

  if (!isProductionEnv(process.env)) {
    await app.register(swagger, {
      openapi: {
        openapi: '3.1.1',
        info: {
          title: 'core-api',
          description: 'ERP Bem Comum — core-api HTTP',
          version: '0.1.0',
        },
      },
      transform: fastifyZodOpenApiTransformers.transform,
      transformObject: fastifyZodOpenApiTransformers.transformObject,
    });

    await app.register(swaggerUi, {
      routePrefix: '/docs',
    });
  }

  app.addHook('onRequest', (req, _reply, done) => {
    runWithCorrelation(req.id, done as () => void);
  });

  app.addHook('onSend', (req, reply, payload, done) => {
    if (req.url.startsWith('/api/v1') || req.url.startsWith('/api/v2')) {
      reply.header('cache-control', 'no-store');
    }
    done(null, payload);
  });

  installErrorHandlers(app);

  app.get('/health', () => ({ status: 'ok' }));

  const routes = opts.routes ?? [];
  for (const entry of routes) {
    const reg = typeof entry === 'function' ? { plugin: entry } : entry;
    await app.register(reg.plugin, { prefix: reg.prefix ?? DEFAULT_API_PREFIX });
  }

  return app;
};
