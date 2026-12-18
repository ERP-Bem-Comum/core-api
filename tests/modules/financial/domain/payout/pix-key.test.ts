import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { pixKeyForTransmission } from '#src/modules/financial/domain/payout/pix-key.ts';

describe('pixKeyForTransmission — a chave como ela vai para o G101', () => {
  it('a chave de telefone sai em E.164, qualquer que seja a máscara cadastrada', () => {
    assert.deepEqual(
      ['(85) 99999-8888', '85999998888', '+55 85 99999-8888', ' +5585999998888 '].map((key) =>
        pixKeyForTransmission('phone', key),
      ),
      [
        { ok: true, value: '+5585999998888' },
        { ok: true, value: '+5585999998888' },
        { ok: true, value: '+5585999998888' },
        { ok: true, value: '+5585999998888' },
      ],
    );
  });

  it('a chave de telefone que não é celular válido é malformada', () => {
    assert.deepEqual(
      ['8533334444', '(20) 99999-8888', 'x', ''].map((key) => pixKeyForTransmission('phone', key)),
      [
        { ok: false, error: 'pix-key-malformed' },
        { ok: false, error: 'pix-key-malformed' },
        { ok: false, error: 'pix-key-malformed' },
        { ok: false, error: 'pix-key-malformed' },
      ],
    );
  });

  it('as demais chaves saem como foram cadastradas, sem mudar a caixa, só sem espaço nas pontas', () => {
    assert.deepEqual(
      [
        ['random-key', ' 1a2b3c4d-0000-4000-8000-00000000abcd '],
        ['email', 'Fulano.Tal@Exemplo.com'],
        ['cpf', '00000000191'],
      ].map(([keyType, key]) => pixKeyForTransmission(keyType ?? '', key ?? '')),
      [
        { ok: true, value: '1a2b3c4d-0000-4000-8000-00000000abcd' },
        { ok: true, value: 'Fulano.Tal@Exemplo.com' },
        { ok: true, value: '00000000191' },
      ],
    );
  });

  it('caractere fora do ASCII imprimível ou chave acima de 99 posições é malformada', () => {
    assert.deepEqual(
      ['joão@exemplo.com', 'a\tb', 'k'.repeat(100)].map((key) =>
        pixKeyForTransmission('email', key),
      ),
      [
        { ok: false, error: 'pix-key-malformed' },
        { ok: false, error: 'pix-key-malformed' },
        { ok: false, error: 'pix-key-malformed' },
      ],
    );
  });
});
