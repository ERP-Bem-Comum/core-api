import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..');
const PACKAGE_JSON = join(PROJECT_ROOT, 'package.json');
const SECRETS_VAULT = join(PROJECT_ROOT, 'scripts', 'ci', 'secrets-vault.ts');

const CHMOD_600_SECRETS = /chmod\s+0?600\s+secrets\/mysql_/;

describe('CTR-INFRA-INTEGRATION-SECRET-PERMS — orquestrador de integração', () => {
  it('CA-1: o cofre de secrets NÃO grava os secrets MySQL com 0o600', () => {
    const src = readFileSync(SECRETS_VAULT, 'utf-8');
    assert.doesNotMatch(
      src,
      /0o600/,
      'secrets-vault usa 0o600 — o seed readonly_bi falha (uid mysql não lê 0600). Use 0o644.',
    );
  });

  it('CA-1b: o cofre de secrets grava os secrets MySQL em 0o644', () => {
    const src = readFileSync(SECRETS_VAULT, 'utf-8');
    assert.match(
      src,
      /chmodSync\([^)]*0o644\)/,
      'secrets-vault deveria gravar os secrets em 0o644 (alinhado a setup-secrets.ts e ao seed do MySQL).',
    );
  });

  it('CA-4: nenhum script de package.json usa chmod 600 para secrets MySQL', () => {
    const scripts = (
      JSON.parse(readFileSync(PACKAGE_JSON, 'utf-8')) as {
        scripts: Readonly<Record<string, string>>;
      }
    ).scripts;
    const offenders = Object.entries(scripts)
      .filter(([, body]) => CHMOD_600_SECRETS.test(body))
      .map(([name]) => name);
    assert.deepEqual(
      offenders,
      [],
      `scripts com chmod 600 para secrets MySQL (devem usar 0644): ${offenders.join(', ')}`,
    );
  });
});
