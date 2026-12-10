import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import process from 'node:process';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..', '..');
const RUN = resolve(REPO_ROOT, 'src', 'jobs', 'auth', 'sync-permissions', 'run.ts');
const EX_CONFIG = 78;

type RunOutcome = Readonly<{ code: number; stderr: string }>;

const runJob = async (env: Readonly<Record<string, string>>): Promise<RunOutcome> =>
  new Promise<RunOutcome>((settle) => {
    const child = spawn(process.execPath, ['--enable-source-maps', RUN], {
      cwd: REPO_ROOT,
      env: { PATH: process.env['PATH'] ?? '', ...env },
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('close', (code) => {
      settle({ code: code ?? -1, stderr });
    });
  });

describe('job sync-permissions — exit codes — AUTH-SYNC-PERMISSIONS-JOB W0 (CA4)', () => {
  it('CA4: sem AUTH_DATABASE_URL → exit 78 (EX_CONFIG) e stderr nomeia a env', async () => {
    const { code, stderr } = await runJob({});
    assert.equal(
      code,
      EX_CONFIG,
      `esperado ${EX_CONFIG} (EX_CONFIG), veio ${code}. stderr: ${stderr}`,
    );
    assert.match(
      stderr,
      /AUTH_DATABASE_URL|auth-database-url-missing/,
      'o operador precisa ler no stderr QUAL env falta',
    );
  });

  it('CA4: AUTH_DATABASE_URL só com espaços → exit 78 (não passa por válida)', async () => {
    const { code } = await runJob({ AUTH_DATABASE_URL: '   ' });
    assert.equal(code, EX_CONFIG);
  });
});
