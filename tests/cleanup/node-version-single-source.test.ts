import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';

import { PROJECT_ROOT, readSource } from '../support/source-scan.ts';

/**
 * Workflows VERSIONADOS. `git ls-files` e não `readdirSync`: gate estrutural pergunta ao git, que
 * responde a mesma coisa aqui e no runner (rule `testing.md`). O efeito colateral desejado é que
 * workflow novo só entra na varredura quando staged — e aí a cobertura cresce sozinha.
 */
const workflowFiles = (): readonly string[] =>
  execFileSync(
    'git',
    ['-C', PROJECT_ROOT, 'ls-files', '.github/workflows/*.yml', '.github/workflows/*.yaml'],
    { encoding: 'utf-8' },
  )
    .split('\n')
    .filter((l) => l.length > 0);

type PackageManifest = Readonly<{
  engines?: Readonly<{ node?: string }>;
  devEngines?: Readonly<{ runtime?: Readonly<{ name?: string; version?: string }> }>;
  devDependencies?: Readonly<Record<string, string>>;
}>;

const pkg = (): PackageManifest => JSON.parse(readSource('package.json')) as PackageManifest;

/** A fonte: `major.minor.patch` exato, sem `v`, como o fnm e o `setup-node` esperam. */
const NVMRC = readSource('.nvmrc').trim();

const PARSED = /^(\d+)\.(\d+)\.(\d+)$/.exec(NVMRC);
const MAJOR = PARSED?.[1];
const MINOR = PARSED?.[2];

/** `FROM node:24.21-bookworm-slim@sha256:…` → `24.21`, exigindo o digest pin do ADR-0011. */
const FROM_BASE = /^FROM node:(\d+\.\d+)-bookworm-slim@sha256:[0-9a-f]{64} AS base$/m;

describe('NODE-VERSION-SINGLE-SOURCE — a fonte é legível', () => {
  it('.nvmrc declara uma versão exata major.minor.patch', () => {
    assert.ok(
      PARSED !== null,
      `.nvmrc contém ${JSON.stringify(NVMRC)}, que não é uma versão exata. Este arquivo é a fonte ` +
        'que o fnm lê no `cd` e que o `setup-node` resolve por `node-version-file` — uma faixa ' +
        'aqui devolve ao CI a liberdade de escolher sozinho o runtime, que é o defeito que o ' +
        'ADR-0073 fecha.',
    );
  });
});

describe('NODE-VERSION-SINGLE-SOURCE — package.json deriva do .nvmrc', () => {
  it('devEngines.runtime fixa exatamente a versão do .nvmrc', () => {
    const runtime = pkg().devEngines?.runtime;
    assert.equal(
      runtime?.name,
      'node',
      'devEngines.runtime.name deixou de ser `node` — a declaração que faz o pnpm baixar o ' +
        'runtime certo (`onFail: "download"`) perde o efeito em silêncio.',
    );
    assert.equal(
      runtime?.version,
      NVMRC,
      `devEngines.runtime.version é ${String(runtime?.version)} e .nvmrc é ${NVMRC}. O pnpm ` +
        'baixaria um runtime e o fnm outro, na mesma máquina.',
    );
  });

  it('engines.node cobre o major do .nvmrc', () => {
    assert.match(
      pkg().engines?.node ?? '',
      new RegExp(`>=\\s*${String(MAJOR)}\\.`),
      `engines.node não cobre o major ${String(MAJOR)} do .nvmrc — o install passaria num runtime ` +
        'que ninguém testou.',
    );
  });

  it('@types/node acompanha o major do runtime', () => {
    const types = pkg().devDependencies?.['@types/node'];
    assert.ok(types !== undefined, '@types/node saiu de devDependencies');
    assert.match(
      types,
      new RegExp(`^[~^]?${String(MAJOR)}\\.`),
      `@types/node está em ${types} e o runtime é ${NVMRC}. Tipo de uma major e runtime de outra ` +
        'deixa o typecheck aprovar API que não existe em execução — ou reprovar a que existe.',
    );
  });
});

describe('NODE-VERSION-SINGLE-SOURCE — produção constrói do mesmo major.minor', () => {
  it('o FROM da base usa a major.minor do .nvmrc e continua pinado por digest', () => {
    const match = FROM_BASE.exec(readSource('Dockerfile'));
    assert.ok(
      match !== null,
      'não achei `FROM node:<major>.<minor>-bookworm-slim@sha256:<64 hex> AS base` no Dockerfile. ' +
        'O digest pin é exigência do ADR-0011 (supply chain) — perder a forma é perder a ' +
        'reproducibilidade, não só a legibilidade.',
    );
    assert.equal(
      match?.[1],
      `${String(MAJOR)}.${String(MINOR)}`,
      `a imagem base é node:${String(match?.[1])} e o repo desenvolve em ${NVMRC}. A diferença ` +
        'entre dev e produção é exatamente a classe de defeito que só reproduz no ambiente que ' +
        'ninguém usa para desenvolver.',
    );
  });

  it('o LABEL base.name cita a mesma tag do FROM', () => {
    const dockerfile = readSource('Dockerfile');
    const from = FROM_BASE.exec(dockerfile)?.[1];
    const label = /image\.base\.name="docker\.io\/library\/node:(\d+\.\d+)-bookworm-slim"/.exec(
      dockerfile,
    )?.[1];
    assert.equal(
      label,
      from,
      `o LABEL anuncia node:${String(label)} e o FROM constrói de node:${String(from)}. O label é ` +
        'o que Trivy, Scout e Snyk leem para decidir quais CVEs se aplicam — divergente, ele ' +
        'manda o scanner auditar uma imagem que não está no ar.',
    );
  });
});

describe('NODE-VERSION-SINGLE-SOURCE — o CI lê a fonte em vez de repetir o número', () => {
  const workflows = workflowFiles();

  it('há workflow versionado para varrer (guarda contra verde por vacuidade)', () => {
    assert.ok(
      workflows.length > 0,
      'nenhum workflow veio do `git ls-files` — o gate passaria sem verificar nada. Arquivo novo ' +
        'precisa estar staged para este gate o ver.',
    );
  });

  it('algum workflow usa actions/setup-node (guarda contra verde por vacuidade)', () => {
    const withSetupNode = workflows.filter((f) => readSource(f).includes('actions/setup-node'));
    assert.ok(
      withSetupNode.length > 0,
      'nenhum workflow usa actions/setup-node — ou o CI deixou de instalar Node, ou a action ' +
        'mudou de nome e os casos abaixo passaram a não verificar nada.',
    );
  });

  const RUNS_NODE = /^\s+(-\s+)?(run:\s*\|?.*)?\b(node|pnpm|npx|corepack)\b/m;

  it('todo workflow que roda Node declara o runtime por setup-node', () => {
    const offenders = workflows
      .filter((f) => {
        const body = readSource(f);
        return RUNS_NODE.test(body) && !body.includes('actions/setup-node');
      })
      .sort();
    assert.deepEqual(
      offenders,
      [],
      `workflow(s) executando Node sem declarar a versão: ${offenders.join(', ')}. Sem ` +
        '`setup-node` + `node-version-file: .nvmrc`, o job roda no Node pré-instalado do runner, ' +
        'que muda sem aviso e sem diff.',
    );
  });

  for (const workflow of workflows) {
    const body = readSource(workflow);
    if (!body.includes('actions/setup-node')) continue;

    it(`${workflow} resolve o runtime por node-version-file`, () => {
      const literal = /^\s*node-version:\s*(.+)$/m.exec(body);
      assert.ok(
        literal === null,
        `${workflow} fixa \`node-version: ${String(literal?.[1]).trim()}\` à mão. Um major solto ` +
          'flutua a cada release upstream e um valor exato vira a quarta cópia do número — as ' +
          'duas formas são o que o ADR-0073 proíbe. Trocar por `node-version-file: .nvmrc`.',
      );
      assert.match(
        body,
        /^\s*node-version-file:\s*\.nvmrc\s*$/m,
        `${workflow} usa actions/setup-node sem declarar \`node-version-file: .nvmrc\` — sem ` +
          'isso o runner cai no Node pré-instalado da imagem, que muda sem aviso.',
      );
    });
  }
});
