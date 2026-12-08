import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { accessSync, constants } from 'node:fs';
import path from 'node:path';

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
