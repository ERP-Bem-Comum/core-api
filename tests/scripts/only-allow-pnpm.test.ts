import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const SCRIPT = fileURLToPath(new URL('../../scripts/ci/only-allow-pnpm.ts', import.meta.url));
const CWD = resolve(fileURLToPath(new URL('../../', import.meta.url)));

const runWith = (userAgent: string, execPath = '') =>
  spawnSync('node', ['--enable-source-maps', SCRIPT], {
    cwd: CWD,
    encoding: 'utf-8',
    timeout: 30_000,
    env: { ...process.env, npm_config_user_agent: userAgent, npm_execpath: execPath },
  });

const NPM_EXECPATH = '/usr/lib/node_modules/npm/bin/npm-cli.js';
const PNPM_EXECPATH = '/home/dev/.cache/node/corepack/v1/pnpm/11.5.0/bin/pnpm.mjs';

describe('only-allow-pnpm guard', () => {
  it('CA1: aborta (exit ≠ 0) quando o user agent é npm', () => {
    const r = runWith('npm/10.0.0 node/v24.16.0 linux x64', NPM_EXECPATH);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /ADR-0076/);
  });

  it('CA1: aborta (exit ≠ 0) quando o user agent é yarn', () => {
    const r = runWith('yarn/4.0.0 npm/? node/v24.16.0 linux x64', '/usr/lib/yarn/bin/yarn.js');
    assert.notEqual(r.status, 0);
  });

  it('CA1: aborta quando UA vazio e o execpath não é pnpm', () => {
    const r = runWith('', NPM_EXECPATH);
    assert.notEqual(r.status, 0);
  });

  it('CA1: aborta com UA "npm" mesmo que o execpath herdado seja pnpm', () => {
    const r = runWith('npm/10.0.0 node/v24.16.0 linux x64', PNPM_EXECPATH);
    assert.notEqual(r.status, 0);
  });

  it('CA2: permite (exit 0) quando o user agent é pnpm (v10)', () => {
    const r = runWith('pnpm/10.33.4 npm/? node/v24.16.0 linux x64', PNPM_EXECPATH);
    assert.equal(r.status, 0);
  });

  it('CA2: permite (exit 0) no pnpm 11 — UA vazio + execpath pnpm', () => {
    const r = runWith('', PNPM_EXECPATH);
    assert.equal(r.status, 0);
  });

  it('CA2: permite (exit 0) no pnpm 12 — UA volta a vir preenchido', () => {
    const r = runWith('pnpm/12.21.0 npm/? node/? linux x64', '');
    assert.equal(r.status, 0);
  });

  it('CA3: mensagem de erro está em PT-BR e cita o ADR vigente (0076)', () => {
    const r = runWith('npm/10.0.0 node/v24.16.0 linux x64', NPM_EXECPATH);
    assert.match(r.stderr, /pnpm/);
    assert.match(r.stderr, /ADR-0076/);
  });
});
