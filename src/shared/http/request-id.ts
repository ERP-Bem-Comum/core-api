import { randomUUID } from 'node:crypto';

const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * Id da requisição: o `x-request-id` do cliente quando é seguro, senão um UUID novo.
 *
 * @param incoming - valor bruto do cabeçalho `x-request-id`
 * @returns o id do cliente, se tiver até 128 letras, dígitos, `_` ou `-`, ou um UUID v4
 * @see tests/shared/http/request-id.test.ts
 */
export const resolveRequestId = (incoming: string | readonly string[] | undefined): string =>
  typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
