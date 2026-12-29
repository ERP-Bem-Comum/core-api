import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf-8');
const tryRead = (rel: string): string => {
  try {
    return read(rel);
  } catch {
    return '';
  }
};

const wf = tryRead('../../.github/workflows/integration.yml');

const present = (): void => {
  assert.ok(
    wf.length > 0,
    'workflow .github/workflows/integration.yml ausente — o W1 ainda não o escreveu (RED esperado)',
  );
};

const body = wf
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .join('\n');

const matrixItem = (suite: string): RegExp =>
  new RegExp(`^\\s*-\\s*["']?${suite.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?\\s*(#.*)?$`, 'm');

const MYSQL_SUITES = [
  'contracts',
  'auth',
  'partners',
  'programs',
  'budget-plans',
  'financial',
  'database-kit',
] as const;
const MINIO_SUITES = ['storage', 'photo', 'logo'] as const;
const EXCLUDED_SUITES = [
  'notifications',
  'etl',
  'etl:orchestrate',
  'etl:contracts',
  'etl:financial',
  'etl:budget-plans',
] as const;

describe('integration.yml — CA1: matrix por suíte (7 MySQL + 3 MinIO)', () => {
  it('declara o job `integration` com strategy.matrix.suite e fail-fast:false', () => {
    present();
    assert.match(wf, /^\s*integration:/m, 'job `integration` ausente');
    assert.match(wf, /strategy:/, 'bloco `strategy:` ausente');
    assert.match(wf, /matrix:/, 'bloco `matrix:` ausente');
    assert.match(wf, /suite:/, 'eixo `suite:` da matrix ausente');
    assert.match(
      wf,
      /fail-fast:\s*false/,
      'fail-fast:false obrigatório — uma suíte vermelha não pode sumir as outras',
    );
  });

  it('inclui as 10 suítes esperadas (7 MySQL + 3 MinIO) na matrix', () => {
    present();
    for (const suite of [...MYSQL_SUITES, ...MINIO_SUITES]) {
      assert.match(wf, matrixItem(suite), `suíte \`${suite}\` ausente da matrix`);
    }
  });

  it('NÃO inclui `notifications` nem as suítes `etl*` na matrix', () => {
    present();
    for (const suite of EXCLUDED_SUITES) {
      assert.doesNotMatch(
        wf,
        matrixItem(suite),
        `\`${suite}\` NÃO deve estar na matrix (notifications=já coberta; etl*=ETL removido, ADR-0078)`,
      );
    }
  });
});

describe('integration.yml — CA1: gatilhos (on:)', () => {
  it('dispara em PR para dev/main + schedule (cron) + workflow_dispatch', () => {
    present();
    assert.match(wf, /pull_request:/, '`on.pull_request` ausente');
    assert.match(wf, /branches:\s*\[dev,\s*main\]/, 'PR deve ser filtrado para [dev, main]');
    assert.match(wf, /schedule:/, '`on.schedule` (nightly) ausente');
    assert.match(wf, /cron:\s*["'][^"']+["']/, 'cron do schedule ausente');
    assert.match(wf, /workflow_dispatch/, '`on.workflow_dispatch` (run manual) ausente');
  });
});

describe('integration.yml — CA2: invoca o runner, sem `services:` nativo', () => {
  it('o step de execução chama scripts/ci/test-integration.ts com a suíte da matrix', () => {
    present();
    assert.match(
      wf,
      /scripts\/ci\/test-integration\.ts\s+["']?\$\{\{\s*matrix\.suite\s*\}\}/,
      'o runner deve ser invocado com "${{ matrix.suite }}"',
    );
  });

  it('NÃO usa `services:` nativo do Actions (mascararia a paridade conf.d/initdb.d → esconderia #519)', () => {
    present();
    assert.doesNotMatch(
      wf,
      /^\s*services:/m,
      '`services:` nativo sobe antes do checkout e não monta docker/mysql/conf.d — usar o `docker compose up` do runner',
    );
  });
});

describe('integration.yml — CA3: gate bloqueante (Fase 2)', () => {
  it('o job da matrix NÃO tem continue-on-error (fase report-only encerrada — #519/#520/#521/#522 fechados)', () => {
    present();
    assert.doesNotMatch(
      wf,
      /continue-on-error:\s*true/,
      'Fase 2: com os 4 defeitos corrigidos, o gate passa a refletir o resultado real da matriz ' +
        '(sem continue-on-error, um leg vermelho torna needs.integration.result=failure). ' +
        'Marcar `integração (gate)` como required no branch protection é a op de repo pós-merge.',
    );
  });
});

describe('integration.yml — CA5: job agregador `gate` (futuro required check)', () => {
  it('existe o job `gate` com needs:[integration] e if:always()', () => {
    present();
    assert.match(wf, /^\s*gate:/m, 'job `gate` ausente');
    assert.match(
      wf,
      /needs:\s*\[integration\]/,
      'gate deve depender da matrix (`needs: [integration]`)',
    );
    assert.match(
      wf,
      /if:\s*always\(\)/,
      'gate deve rodar com `if: always()` (mesmo com a matrix vermelha)',
    );
  });

  it('o gate confere `needs.integration.result == success`', () => {
    present();
    assert.match(wf, /needs\.integration\.result/, 'gate deve ler `needs.integration.result`');
    assert.match(
      wf,
      /=\s*["']success["']|==\s*["']success["']/,
      'gate deve exigir o resultado `success` (só `success` passa)',
    );
  });
});

describe('integration.yml — CA6: hardening (SHA-pin + concurrency)', () => {
  it('todas as actions estão pinadas por SHA de 40 hex (ADR-0011)', () => {
    present();
    const uses = [...wf.matchAll(/uses:\s*(\S+)/g)].map((m) => m[1] ?? '');
    assert.ok(uses.length > 0, 'nenhuma action `uses:` no workflow');
    for (const u of uses) {
      assert.match(u, /@[0-9a-f]{40}$/, `action não pinada por SHA: ${u}`);
    }
  });

  it('tem `concurrency` com cancel-in-progress:true', () => {
    present();
    assert.match(wf, /concurrency:/, 'bloco `concurrency:` ausente');
    assert.match(wf, /cancel-in-progress:\s*true/, 'concurrency deve cancelar runs redundantes');
  });
});

describe('integration.yml — invariante de segurança do gate', () => {
  it('NENHUM step `run:` contém `|| true` (engoliria o exit code do runner — furo do #521)', () => {
    present();
    assert.doesNotMatch(
      body,
      /\|\|\s*true/,
      'nenhum `run:` pode usar `|| true` — confiar SÓ no exit code (o #521 sai 1 com "fail 0")',
    );
  });
});

describe('integration.yml — suítes MinIO precisam de secrets', () => {
  it('roda `pnpm run secrets:setup` ANTES do runner (o runner só cria os secrets do MySQL)', () => {
    present();
    assert.match(wf, /pnpm run secrets:setup/, 'step `pnpm run secrets:setup` ausente');
    const setupAt = body.indexOf('secrets:setup');
    const runnerAt = body.indexOf('test-integration.ts');
    assert.ok(
      setupAt >= 0 && runnerAt >= 0 && setupAt < runnerAt,
      '`pnpm run secrets:setup` deve rodar ANTES da invocação do runner',
    );
  });
});
