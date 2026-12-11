import type { FastifyReply } from 'fastify';
import type { Result } from '#src/shared/primitives/result.ts';
import { toErrorEnvelope } from '#src/shared/http/errors.ts';
import { currentCorrelationId } from '#src/shared/observability/correlation.ts';

export type SendResultOptions<E extends string> = Readonly<{
  /** Status HTTP para o caso ok. */
  ok?: number;
  /** Status HTTP de cada código de erro, sem exceção: o código que deve virar 500 o declara. */
  errors?: Readonly<Record<E, number>>;
  /** Mensagem pública do erro para o status da resposta. */
  publicMessage?: (code: E, status: number) => string;
}>;

const SERVER_ERROR_STATUS = 500;

const logServerError = (
  reply: FastifyReply,
  errorCode: string,
  status: number,
  requestId: string,
): void => {
  reply.request.log.error({ errorCode, status, requestId }, 'sendResult-server-error');
};

/**
 * Responde o erro com o código e a frase no envelope e registra no log o de status 5xx.
 * @param reply - Resposta do Fastify.
 * @param code - Código do erro, que vai no envelope.
 * @param status - Status HTTP da resposta.
 * @param message - Frase pública do envelope.
 * @returns A promessa do envio.
 * @see tests/shared/http/reply.test.ts
 */
export const sendCodedError = (
  reply: FastifyReply,
  code: string,
  status: number,
  message: string,
): Promise<void> => {
  const requestId = currentCorrelationId() ?? reply.request.id;
  if (status >= SERVER_ERROR_STATUS) logServerError(reply, code, status, requestId);
  return reply
    .code(status)
    .send(toErrorEnvelope(code, message, requestId)) as unknown as Promise<void>;
};

/** Opções com o mapa de erros obrigatório, exigidas quando o resultado pode ser erro. */
export type SendResultOptionsWithErrors<E extends string> = SendResultOptions<E> &
  Readonly<{ errors: Readonly<Record<E, number>> }>;

/** As opções de {@link sendResult}: opcionais sem erro possível, com o mapa de erros quando há. */
export type SendResultOptionsArgs<E extends string> = [E] extends [never]
  ? [opts?: SendResultOptions<E>]
  : [opts: SendResultOptionsWithErrors<E>];

export const sendResult = <T, E extends string>(
  reply: FastifyReply,
  result: Result<T, E>,
  ...args: SendResultOptionsArgs<E>
): Promise<void> => {
  const opts: SendResultOptions<E> = args[0] ?? {};
  if (result.ok) {
    const status = opts.ok ?? 200;
    return reply.code(status).send(result.value) as unknown as Promise<void>;
  }

  const errorCode = result.error;
  const status = opts.errors?.[errorCode] ?? 500;
  const requestId = currentCorrelationId() ?? reply.request.id;

  if (status >= 500) {
    logServerError(reply, errorCode, status, requestId);
    const message = opts.publicMessage?.(errorCode, status) ?? 'An internal error occurred';
    return reply
      .code(status)
      .send(toErrorEnvelope('internal', message, requestId)) as unknown as Promise<void>;
  }

  const message = opts.publicMessage?.(errorCode, status) ?? errorCode;
  return reply
    .code(status)
    .send(toErrorEnvelope(errorCode, message, requestId)) as unknown as Promise<void>;
};
