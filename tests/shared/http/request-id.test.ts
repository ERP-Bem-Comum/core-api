import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { resolveRequestId } from '#src/shared/http/request-id.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('resolveRequestId', () => {
  it('reaproveita o id do cliente quando é curto e só tem letras, dígitos, _ e -', () => {
    assert.equal(resolveRequestId('req_abc-123'), 'req_abc-123');
  });

  it('gera um UUID quando o cliente não manda id', () => {
    assert.match(resolveRequestId(undefined), UUID);
  });

  it('gera um UUID quando o id tem quebra de linha', () => {
    assert.match(resolveRequestId('abc\r\ninjected: 1'), UUID);
  });

  it('gera um UUID quando o id passa de 128 caracteres', () => {
    assert.match(resolveRequestId('a'.repeat(129)), UUID);
  });

  it('aceita o id de exatamente 128 caracteres', () => {
    assert.equal(resolveRequestId('a'.repeat(128)), 'a'.repeat(128));
  });

  it('gera um UUID quando o cabeçalho chega repetido', () => {
    assert.match(resolveRequestId(['a', 'b']), UUID);
  });
});
