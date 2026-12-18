import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { ok, err } from '#src/shared/primitives/result.ts';
import {
  AUTHORIZATION_MODES,
  authorizationBypassBanner,
  describeAuthorizationModeError,
  readAuthorizationMode,
} from '#src/shared/runtime/authorization-mode-config.ts';

describe('readAuthorizationMode', () => {
  for (const mode of AUTHORIZATION_MODES) {
    it(`aceita AUTH_RBAC_MODE=${mode}`, () => {
      assert.deepEqual(readAuthorizationMode({ AUTH_RBAC_MODE: mode }), ok(mode));
    });
  }

  it('recusa a variável ausente, sem default', () => {
    assert.deepEqual(readAuthorizationMode({}), err({ tag: 'missing' }));
  });

  it('recusa a variável vazia como ausente', () => {
    assert.deepEqual(readAuthorizationMode({ AUTH_RBAC_MODE: '' }), err({ tag: 'missing' }));
  });

  for (const raw of ['1', 'true', 'on', 'off', 'BYPASS', ' bypass', 'Enforced', 'disabled']) {
    it(`recusa o valor fora da lista: ${JSON.stringify(raw)}`, () => {
      assert.deepEqual(
        readAuthorizationMode({ AUTH_RBAC_MODE: raw }),
        err({ tag: 'invalid', raw }),
      );
    });
  }
});

describe('describeAuthorizationModeError', () => {
  it('nomeia a variável e os valores aceitos quando ela falta', () => {
    assert.equal(
      describeAuthorizationModeError({ tag: 'missing' }),
      'AUTH_RBAC_MODE ausente ou vazia — aceitos: enforced, bypass',
    );
  });

  it('ecoa o valor recusado sem caractere de controle', () => {
    assert.equal(
      describeAuthorizationModeError({ tag: 'invalid', raw: 'by\npass' }),
      'AUTH_RBAC_MODE inválida "by?pass" — aceitos: enforced, bypass',
    );
  });
});

describe('authorizationBypassBanner', () => {
  it('avisa que a autorização caiu, mostra o NODE_ENV e como desligar', () => {
    const banner = authorizationBypassBanner('production');
    assert.match(banner, /RBAC DESLIGADA/);
    assert.match(banner, /SUPER-USUÁRIO/);
    assert.match(banner, /NODE_ENV=production/);
    assert.match(banner, /AUTH_RBAC_MODE=enforced/);
  });
});
