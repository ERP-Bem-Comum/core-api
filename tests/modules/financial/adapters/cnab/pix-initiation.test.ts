import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import { pixInitiationFor } from '#src/modules/financial/adapters/cnab/pix-initiation.ts';

const PARTNERS_PIX_KEY_TYPES = ['cpf', 'cnpj', 'email', 'phone', 'random-key'] as const;

describe('pixInitiationFor — forma de iniciação do Pix a partir do tipo da chave (#838)', () => {
  it('traduz cada tipo de chave para o código do domínio G100', () => {
    const expected = new Map([
      ['phone', '01'],
      ['email', '02'],
      ['cpf', '03'],
      ['cnpj', '03'],
      ['random-key', '04'],
    ]);

    for (const [keyType, code] of expected) {
      const r = pixInitiationFor(keyType);
      assert.ok(isOk(r), `${keyType} deveria traduzir`);
      assert.equal(r.value, code, `${keyType} → ${code}`);
    }
  });

  it('todo tipo de chave que `partners` sabe cadastrar tem tradução', () => {
    const untranslatable = PARTNERS_PIX_KEY_TYPES.filter((t) => !isOk(pixInitiationFor(t)));
    assert.deepEqual(untranslatable, []);
  });

  it('devolve DOIS dígitos — o alinhamento em 3 posições é do montador', () => {
    for (const keyType of PARTNERS_PIX_KEY_TYPES) {
      const r = pixInitiationFor(keyType);
      assert.ok(isOk(r));
      assert.match(r.value, /^\d{2}$/, `${keyType} deveria produzir dois dígitos`);
    }
  });

  it('nunca produz `05` — Dados Bancários não se origina de chave', () => {
    const wrong = PARTNERS_PIX_KEY_TYPES.filter((t) => {
      const r = pixInitiationFor(t);
      return isOk(r) && r.value === '05';
    });
    assert.deepEqual(wrong, []);
  });

  it('recusa tipo de chave fora do domínio, com nome próprio', () => {
    const r = pixInitiationFor('iban');
    assert.equal(isOk(r), false);
    assert.equal(isOk(r) ? null : r.error, 'remittance-pix-key-type-unsupported');
  });

  it('recusa entrada vazia, com espaço ou em caixa trocada — a chave é exata', () => {
    for (const bad of ['', ' ', 'CPF', 'cpf ', 'Random-Key', 'chave-aleatoria']) {
      const r = pixInitiationFor(bad);
      assert.equal(isOk(r), false, `deveria recusar ${JSON.stringify(bad)}`);
    }
  });

  it('não alcança o protótipo — `toString` não é forma de iniciação', () => {
    for (const attack of ['toString', 'constructor', '__proto__', 'valueOf', 'hasOwnProperty']) {
      const r = pixInitiationFor(attack);
      assert.equal(isOk(r), false, `deveria recusar ${attack}`);
    }
  });
});
