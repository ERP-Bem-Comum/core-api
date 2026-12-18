import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  createPixKey,
  pixKeyNeedsCorrection,
  rehydratePixKey,
} from '#src/modules/partners/domain/shared/payment-target.ts';

describe('rehydratePixKey — a chave gravada carrega como está, mesmo fora da régua de entrada', () => {
  it('a chave de telefone gravada antes da régua de entrada carrega sem conversão', () => {
    assert.deepEqual(rehydratePixKey({ keyType: 'phone', key: '(85) 3333-4444' }), {
      ok: true,
      value: { keyType: 'phone', key: '(85) 3333-4444' },
    });
  });

  it('recusa com "invalid-pix-key" o tipo desconhecido e a chave em branco', () => {
    assert.deepEqual(
      [
        { keyType: 'iban', key: 'x' },
        { keyType: 'phone', key: '  ' },
      ].map(rehydratePixKey),
      [
        { ok: false, error: 'invalid-pix-key' },
        { ok: false, error: 'invalid-pix-key' },
      ],
    );
  });
});

describe('createPixKey — chave de telefone é celular, gravada em E.164', () => {
  it('aceita celular com ou sem máscara e com ou sem +55, e grava em E.164', () => {
    assert.deepEqual(
      ['(85) 99999-8888', '85999998888', '+55 85 99999-8888'].map((key) =>
        createPixKey({ keyType: 'phone', key }),
      ),
      [
        { ok: true, value: { keyType: 'phone', key: '+5585999998888' } },
        { ok: true, value: { keyType: 'phone', key: '+5585999998888' } },
        { ok: true, value: { keyType: 'phone', key: '+5585999998888' } },
      ],
    );
  });

  it('recusa com "invalid-pix-key" o telefone fixo e o que não é telefone válido', () => {
    assert.deepEqual(
      ['(85) 3333-4444', '(20) 99999-8888', 'abc', '11144477735'].map((key) =>
        createPixKey({ keyType: 'phone', key }),
      ),
      [
        { ok: false, error: 'invalid-pix-key' },
        { ok: false, error: 'invalid-pix-key' },
        { ok: false, error: 'invalid-pix-key' },
        { ok: false, error: 'invalid-pix-key' },
      ],
    );
  });

  it('recusa com "invalid-pix-key" a chave com caractere fora do ASCII imprimível', () => {
    assert.deepEqual(
      ['joão@exemplo.com', 'fulano\t@exemplo.com'].map((key) =>
        createPixKey({ keyType: 'email', key }),
      ),
      [
        { ok: false, error: 'invalid-pix-key' },
        { ok: false, error: 'invalid-pix-key' },
      ],
    );
  });

  it('aceita a chave de até 99 caracteres e recusa com "invalid-pix-key" a mais longa', () => {
    assert.deepEqual(
      [`${'a'.repeat(87)}@exemplo.com`, `${'a'.repeat(88)}@exemplo.com`].map(
        (key) => createPixKey({ keyType: 'email', key }).ok,
      ),
      [true, false],
    );
  });

  it('as demais chaves continuam como foram informadas, só sem espaço nas pontas', () => {
    assert.deepEqual(createPixKey({ keyType: 'email', key: '  Fulano@Exemplo.com ' }), {
      ok: true,
      value: { keyType: 'email', key: 'Fulano@Exemplo.com' },
    });
  });
});

describe('pixKeyNeedsCorrection — a chave gravada que o cadastro recusaria pede correção', () => {
  const rehydrated = (keyType: string, key: string) => {
    const r = rehydratePixKey({ keyType, key });
    if (!r.ok) throw new Error(`fixture pix key: ${r.error}`);
    return r.value;
  };

  it('pede correção da chave de telefone gravada que não é celular válido', () => {
    assert.deepEqual(
      ['(85) 3333-4444', '(20) 99999-8888', 'abc'].map((key) =>
        pixKeyNeedsCorrection(rehydrated('phone', key)),
      ),
      [true, true, true],
    );
  });

  it('pede correção da chave gravada com caractere fora do ASCII imprimível ou mais longa que 99', () => {
    assert.deepEqual(
      [
        rehydrated('email', 'joão@exemplo.com'),
        rehydrated('email', `${'a'.repeat(88)}@exemplo.com`),
      ].map(pixKeyNeedsCorrection),
      [true, true],
    );
  });

  it('não pede correção da chave que o cadastro aceita, mesmo gravada fora do E.164', () => {
    assert.deepEqual(
      [
        rehydrated('phone', '+5585999998888'),
        rehydrated('phone', '(85) 99999-8888'),
        rehydrated('email', 'fulano@exemplo.com'),
        rehydrated('cpf', '11144477735'),
      ].map(pixKeyNeedsCorrection),
      [false, false, false, false],
    );
  });
});
