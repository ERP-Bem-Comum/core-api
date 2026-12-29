import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pkg = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf-8'),
) as { scripts?: Record<string, string> };
const script = pkg.scripts?.['test:integration:auth'] ?? '';
const orchestrator = readFileSync(
  fileURLToPath(new URL('../../scripts/ci/test-integration.ts', import.meta.url)),
  'utf-8',
);
const composeProject = readFileSync(
  fileURLToPath(new URL('../../scripts/ci/compose-project.ts', import.meta.url)),
  'utf-8',
);

describe('test:integration:auth (orquestrador)', () => {
  it('CA1: o script existe e delega ao orquestrador com a suite auth', () => {
    assert.ok(script.length > 0, 'scripts["test:integration:auth"] ausente no package.json');
    assert.match(script, /scripts\/ci\/test-integration\.ts auth\b/);
  });

  it('CA2: o orquestrador aplica o gate de ambiente (MYSQL_INTEGRATION) e roda em Bun, um arquivo por vez', () => {
    assert.match(orchestrator, /MYSQL_INTEGRATION/);
    assert.match(orchestrator, /spawnSync\('bun', \['test'/);
    assert.doesNotMatch(orchestrator, /--(parallel|concurrent)\b/);
  });

  it('CA3: cobre as 4 suites Drizzle/schema de auth', () => {
    assert.match(orchestrator, /refresh-token-repository\.drizzle/);
    assert.match(orchestrator, /user-repository\.drizzle/);
    assert.match(orchestrator, /role-repository\.drizzle/);
    assert.match(orchestrator, /schema-hardening/);
  });

  it('CA4: sobe mysql via compose --wait e faz cleanup (down -v + secrets) no projeto isolado', () => {
    assert.match(composeProject, /'compose',\s*'-p',\s*TEST_COMPOSE_PROJECT,\s*'up'/);
    assert.match(composeProject, /'--wait'/);
    assert.match(composeProject, /'compose',\s*'-p',\s*TEST_COMPOSE_PROJECT,\s*'down',\s*'-v'/);
    assert.match(orchestrator, /restoreSecrets/);
  });
});
