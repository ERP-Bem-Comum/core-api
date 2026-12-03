import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isProductionEnv } from '#src/shared/runtime/node-env.ts';

describe('isProductionEnv — normaliza antes de decidir', () => {
  it('reconhece produção independente de caixa e espaço', () => {
    for (const value of ['production', 'Production', 'PRODUCTION', ' production ', '\tprod\n']) {
      assert.equal(
        isProductionEnv({ NODE_ENV: value }),
        true,
        `"${value}" pretendia ser produção e precisa ser reconhecido`,
      );
    }
  });

  it('aceita a abreviação `prod`', () => {
    assert.equal(isProductionEnv({ NODE_ENV: 'prod' }), true);
    assert.equal(isProductionEnv({ NODE_ENV: 'Prod' }), true);
  });

  it('não confunde outros ambientes com produção', () => {
    for (const value of ['development', 'test', 'staging', 'homolog', 'qa', '']) {
      assert.equal(
        isProductionEnv({ NODE_ENV: value }),
        false,
        `"${value}" não é produção e não pode ativar o modo restritivo`,
      );
    }
  });

  it('ausência de NODE_ENV não é produção', () => {
    assert.equal(isProductionEnv({}), false);
    assert.equal(isProductionEnv({ NODE_ENV: undefined }), false);
  });

  it('não casa por prefixo nem por substring', () => {
    assert.equal(isProductionEnv({ NODE_ENV: 'preproduction' }), false);
    assert.equal(isProductionEnv({ NODE_ENV: 'production-like' }), false);
    assert.equal(isProductionEnv({ NODE_ENV: 'not-prod' }), false);
  });
});
