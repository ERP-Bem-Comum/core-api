import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { parseSmtpConfig } from '#src/modules/notifications/adapters/email/nodemailer-config.ts';

const baseEnv = (): NodeJS.ProcessEnv => ({
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: 'user@example.com',
  SMTP_PASS: 'sekret',
});

describe('parseSmtpConfig', () => {
  it('CA-T1: env valido completo retorna ok com pool=true e maxConnections=5 (defaults)', () => {
    const r = parseSmtpConfig(baseEnv());

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.host, 'smtp.example.com');
      assert.equal(r.value.port, 587);
      assert.equal(r.value.secure, false);
      assert.equal(r.value.user, 'user@example.com');
      assert.equal(r.value.pass, 'sekret');
      assert.equal(r.value.pool, true, 'pool default deve ser true');
      assert.equal(r.value.maxConnections, 5, 'maxConnections default deve ser 5');
    }
  });

  it('CA-T2: SMTP_HOST ausente retorna err missing-env', () => {
    const env = baseEnv();
    delete env['SMTP_HOST'];

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'missing-env') {
      assert.equal(r.error.field, 'SMTP_HOST');
    } else {
      assert.fail(`esperado missing-env SMTP_HOST; obtido: ${JSON.stringify(r)}`);
    }
  });

  it('CA-T3: SMTP_PORT nao-numerico retorna err invalid-port', () => {
    const env = baseEnv();
    env['SMTP_PORT'] = 'abc';

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'invalid-port') {
      assert.equal(r.error.raw, 'abc');
    } else {
      assert.fail(`esperado invalid-port raw='abc'; obtido: ${JSON.stringify(r)}`);
    }
  });

  it('CA-T4: SMTP_POOL=false retorna ok com pool=false', () => {
    const env = baseEnv();
    env['SMTP_POOL'] = 'false';

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.pool, false);
    }
  });

  it('CA-T5: SMTP_MAX_CONNS=10 retorna ok com maxConnections=10', () => {
    const env = baseEnv();
    env['SMTP_MAX_CONNS'] = '10';

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.maxConnections, 10);
    }
  });

  it('CA-T6: SMTP_MAX_CONNS negativo retorna err invalid-max-connections', () => {
    const env = baseEnv();
    env['SMTP_MAX_CONNS'] = '-3';

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, false);
    if (!r.ok && r.error.tag === 'invalid-max-connections') {
      assert.equal(r.error.raw, '-3');
    } else {
      assert.fail(`esperado invalid-max-connections raw='-3'; obtido: ${JSON.stringify(r)}`);
    }
  });
});

describe('parseSmtpConfig - requireTLS (NOTIF-SMTP-REQUIRETLS)', () => {
  it('CA1: SMTP_SECURE=false e SMTP_REQUIRE_TLS ausente -> requireTLS=true (default fail-secure)', () => {
    const r = parseSmtpConfig(baseEnv());

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.requireTLS, true, 'default fail-secure quando secure=false');
    }
  });

  it('CA2: SMTP_REQUIRE_TLS=false explicito -> requireTLS=false (opt-out consciente, dev/Mailpit)', () => {
    const env = baseEnv();
    env['SMTP_REQUIRE_TLS'] = 'false';

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.requireTLS, false);
    }
  });

  it('CA3: SMTP_SECURE=true (465) e SMTP_REQUIRE_TLS ausente -> secure=true e requireTLS=false (nao interfere)', () => {
    const env = baseEnv();
    env['SMTP_SECURE'] = 'true';
    env['SMTP_PORT'] = '465';

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.secure, true, 'comportamento atual do secure preservado');
      assert.equal(r.value.requireTLS, false, 'fail-secure default so aplica quando secure=false');
    }
  });

  it('CA4: SMTP_REQUIRE_TLS malformado -> tolerante fail-secure (ok, requireTLS=true, sem rejeitar)', () => {
    const env = baseEnv();
    env['SMTP_REQUIRE_TLS'] = 'banana';

    const r = parseSmtpConfig(env);

    assert.equal(
      r.ok,
      true,
      'env booleana nao e rejeitada (padrao SMTP_POOL linha 75 / SMTP_SECURE linha 80)',
    );
    if (r.ok) {
      assert.equal(
        r.value.requireTLS,
        true,
        'so a string exata "false" desativa; typo mantem TLS exigido (fail-secure)',
      );
    }
  });

  it('CA4 (boundary): SMTP_REQUIRE_TLS=FALSE (maiusculo) nao desativa (match exato, como SMTP_POOL)', () => {
    const env = baseEnv();
    env['SMTP_REQUIRE_TLS'] = 'FALSE';

    const r = parseSmtpConfig(env);

    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.value.requireTLS, true, 'apenas "false" minusculo e opt-out');
    }
  });
});
