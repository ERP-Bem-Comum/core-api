import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  composeDownArgs,
  TEST_COMPOSE_ENV,
  TEST_COMPOSE_PROJECT,
} from '../../scripts/ci/compose-project.ts';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
const COMPOSE = readFileSync(join(ROOT, 'compose.yaml'), 'utf-8');

const PREFIX_VAR = '${CORE_API_NAME_PREFIX:-core-api}';

const namedLines = (key: 'container_name' | 'name'): readonly string[] =>
  COMPOSE.split('\n')
    .filter((line) => new RegExp(`^\\s+${key}:\\s`).test(line))
    .map((line) => line.trim());

const portDefaults = (): ReadonlyMap<string, string> =>
  new Map(
    [...COMPOSE.matchAll(/-\s*'\$\{([A-Z_]+):-(\d+)\}:\d+'/g)].map(
      (m) => [m[1] ?? '', m[2] ?? ''] as const,
    ),
  );

describe('compose-project — o projeto de teste não colide com o dev', () => {
  it('todo container_name do compose.yaml leva o prefixo do projeto', () => {
    const lines = namedLines('container_name');
    assert.ok(lines.length >= 5, `varredura vazia: ${String(lines.length)} container_name`);
    const fixed = lines.filter((line) => !line.includes(PREFIX_VAR));
    assert.deepEqual(fixed, [], `container_name fixo impede o projeto de teste de subir`);
  });

  it('todo nome de volume e de rede do compose.yaml leva o prefixo do projeto', () => {
    const lines = namedLines('name').filter((line) => !line.startsWith('name: core-api-dev'));
    assert.ok(lines.length >= 3, `varredura vazia: ${String(lines.length)} nomes`);
    const fixed = lines.filter((line) => !line.includes(PREFIX_VAR));
    assert.deepEqual(fixed, [], `nome fixo faz o projeto de teste reusar o volume do dev`);
  });

  it('o prefixo de teste não é o do dev', () => {
    assert.equal(TEST_COMPOSE_ENV['CORE_API_NAME_PREFIX'], TEST_COMPOSE_PROJECT);
    assert.notEqual(TEST_COMPOSE_ENV['CORE_API_NAME_PREFIX'], 'core-api');
  });

  it('toda porta de host dos serviços de infra tem valor de teste diferente do default do dev', () => {
    const infraPorts = ['MYSQL_PORT', 'MINIO_API_PORT', 'MINIO_CONSOLE_PORT'];
    const mailPorts = ['MAILPIT_SMTP_PORT', 'MAILPIT_UI_PORT'];
    const defaults = portDefaults();
    for (const name of [...infraPorts, ...mailPorts]) {
      const devDefault = defaults.get(name);
      assert.ok(devDefault !== undefined, `${name} não é parametrizada no compose.yaml`);
      const testPort = TEST_COMPOSE_ENV[name];
      assert.ok(testPort !== undefined, `${name} ausente do ambiente de teste`);
      assert.notEqual(testPort, devDefault, `${name} de teste igual à do dev (${devDefault})`);
    }
  });

  it('o cliente S3 dos testes aponta para a porta de teste do MinIO', () => {
    assert.equal(
      TEST_COMPOSE_ENV['S3_ENDPOINT'],
      `http://localhost:${TEST_COMPOSE_ENV['MINIO_API_PORT'] ?? ''}`,
    );
  });

  it('o down -v roda no projeto de teste', () => {
    assert.deepEqual(composeDownArgs().slice(0, 3), ['compose', '-p', TEST_COMPOSE_PROJECT]);
  });
});
