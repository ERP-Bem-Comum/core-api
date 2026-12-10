import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { gitFixtureEnv } from '../support/git-fixture.ts';

import { checkCommitMessage, parseTrailers } from '#scripts/ci/check-commit-message.ts';
import { ASSISTED_BY_FORMAT } from '#scripts/ci/check-commit-trailers.ts';

const TRAILER = 'Assisted-by: Claude-Code:claude-opus-5';
const HOOK = path.resolve(import.meta.dirname, '../../.githooks/commit-msg');

describe('commit-msg — o hook alcança este repositório', () => {
  it('existe e é executável', () => {
    assert.doesNotThrow(() => {
      accessSync(HOOK, constants.X_OK);
    }, `${HOOK} ausente ou sem bit +x — o git não o executa`);
  });
});

const executableOnPath = (name: string): string => {
  for (const dir of (process.env['PATH'] ?? '').split(path.delimiter)) {
    const candidate = path.join(dir, name);
    if (dir !== '' && existsSync(candidate)) return candidate;
  }
  throw new Error(`${name} não encontrado no PATH`);
};

const FAKE_NODE = '#!/bin/sh\necho "$0"\n';

const nodeChosenByFallback = (fnmVersions: readonly string[]): string => {
  const root = mkdtempSync(path.join(tmpdir(), 'commit-msg-fnm-'));
  try {
    const bin = path.join(root, 'bin');
    mkdirSync(bin);
    for (const tool of ['perl', 'git']) symlinkSync(executableOnPath(tool), path.join(bin, tool));
    for (const version of fnmVersions) {
      const nodeDir = path.join(
        root,
        'home/.local/share/fnm/node-versions',
        version,
        'installation/bin',
      );
      mkdirSync(nodeDir, { recursive: true });
      writeFileSync(path.join(nodeDir, 'node'), FAKE_NODE, { mode: 0o755 });
    }
    const repo = path.join(root, 'repo');
    mkdirSync(path.join(repo, 'scripts/ci'), { recursive: true });
    writeFileSync(path.join(repo, 'scripts/ci/check-commit-message.ts'), '');
    const env = { ...gitFixtureEnv(), HOME: path.join(root, 'home'), PATH: bin };
    execFileSync(executableOnPath('git'), ['init', '-q'], { cwd: repo, env });
    const msg = path.join(repo, 'msg.txt');
    writeFileSync(msg, 'titulo\n');
    return execFileSync(executableOnPath('perl'), [HOOK, msg], {
      cwd: repo,
      env,
      encoding: 'utf8',
    }).trim();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

describe('commit-msg — sem node no PATH, o fallback do fnm compara a versão por número', () => {
  it('escolhe v26 e não v9, que ganharia como texto', () => {
    const chosen = nodeChosenByFallback(['v9.11.2', 'v26.9.0', 'v18.20.4']);
    assert.match(chosen, /\/v26\.9\.0\/installation\/bin\/node$/);
  });

  it('escolhe v26.10.0 e não v26.9.0, que ganharia como texto', () => {
    const chosen = nodeChosenByFallback(['v26.9.0', 'v26.10.0', 'v9.11.2', 'v18.20.4']);
    assert.match(chosen, /\/v26\.10\.0\/installation\/bin\/node$/);
  });

  it('aceita versão com sufixo, mesmo sendo a única', () => {
    const chosen = nodeChosenByFallback(['v26.0.0-rc.1']);
    assert.match(chosen, /\/v26\.0\.0-rc\.1\/installation\/bin\/node$/);
  });

  it('compara só a parte numérica: v26.1.0-nightly vence v26.0.0', () => {
    const chosen = nodeChosenByFallback(['v26.0.0', 'v26.1.0-nightly']);
    assert.match(chosen, /\/v26\.1\.0-nightly\/installation\/bin\/node$/);
  });

  it('em empate numérico, a versão sem sufixo vence', () => {
    const chosen = nodeChosenByFallback(['v26.0.0-rc.1', 'v26.0.0', 'v26.0.0-nightly']);
    assert.match(chosen, /\/v26\.0\.0\/installation\/bin\/node$/);
  });

  it('aceita metadado de build: v26.0.0+nightly é escolhido e empata abaixo de v26.0.0', () => {
    assert.match(
      nodeChosenByFallback(['v26.0.0+nightly']),
      /\/v26\.0\.0\+nightly\/installation\/bin\/node$/,
    );
    assert.match(
      nodeChosenByFallback(['v26.0.0+nightly', 'v26.0.0']),
      /\/v26\.0\.0\/installation\/bin\/node$/,
    );
  });

  it('sem nenhum diretório no formato de versão, cai no último do glob e roda o check', () => {
    const chosen = nodeChosenByFallback(['lts-latest', 'system']);
    assert.match(chosen, /\/system\/installation\/bin\/node$/);
  });

  it('segue sem erro quando não há versão alguma do fnm', () => {
    assert.equal(nodeChosenByFallback([]), '');
  });
});

describe('parseTrailers — quem decide o bloco é o git, não um regex nosso', () => {
  it('reconhece o trailer no último parágrafo', () => {
    const msg = `titulo\n\ncorpo\n\nRefs #708\n\n${TRAILER}\n`;
    assert.deepEqual(parseTrailers(msg, 'Assisted-by'), ['Claude-Code:claude-opus-5']);
  });

  it('NÃO reconhece o trailer colado numa linha comum', () => {
    const msg = `titulo\n\ncorpo\n\nRefs #708\n${TRAILER}\n`;
    assert.deepEqual(parseTrailers(msg, 'Assisted-by'), []);
  });

  it('devolve vazio quando não há trailer algum', () => {
    assert.deepEqual(parseTrailers('titulo\n\ncorpo\n', 'Assisted-by'), []);
  });

  it('aceita o trailer sozinho, sem outras linhas no bloco', () => {
    assert.deepEqual(parseTrailers(`titulo\n\n${TRAILER}\n`, 'Assisted-by'), [
      'Claude-Code:claude-opus-5',
    ]);
  });
});

describe('checkCommitMessage — presença exigida só de quem é agente', () => {
  it('recusa mensagem sem trailer quando o commit é do agente', () => {
    const v = checkCommitMessage([], { requirePresence: true });
    assert.equal(v.length, 1);
    assert.equal(v[0]?.kind, 'missing-assisted-by');
  });

  it('aceita mensagem sem trailer quando o commit é humano', () => {
    assert.deepEqual(checkCommitMessage([], { requirePresence: false }), []);
  });

  it('valida o FORMATO nos dois casos, presente ou não exigido', () => {
    for (const requirePresence of [true, false]) {
      const v = checkCommitMessage(['sem-dois-pontos'], { requirePresence });
      assert.equal(v.length, 1, `requirePresence=${String(requirePresence)}`);
      assert.equal(v[0]?.kind, 'malformed-assisted-by');
    }
  });

  it('aceita o formato canônico do ADR-0054', () => {
    assert.deepEqual(
      checkCommitMessage(['Claude-Code:claude-opus-5'], { requirePresence: true }),
      [],
    );
    assert.deepEqual(
      checkCommitMessage(['Claude-Code:claude-opus-5 [worktree]'], { requirePresence: true }),
      [],
    );
  });
});

describe('check-commit-message — não redefine a regra do CI', () => {
  it('usa a constante exportada pelo gate de CI', () => {
    assert.ok(ASSISTED_BY_FORMAT.test('Claude-Code:claude-opus-5'));
    assert.ok(!ASSISTED_BY_FORMAT.test('Claude Code claude-opus-5'));
    for (const value of ['A:B', 'A:B [x]', 'sem-dois-pontos', 'com espaço:x']) {
      const aprovadoPeloGate = checkCommitMessage([value], { requirePresence: true }).length === 0;
      assert.equal(aprovadoPeloGate, ASSISTED_BY_FORMAT.test(value), value);
    }
  });
});
