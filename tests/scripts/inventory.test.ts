import { describe, it, before, after } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { extractMentions, buildReferences } from '../../scripts/handbook/inventory.ts';

describe('INVENTORY — menção em prosa é referência', () => {
  it('captura caminho citado em crase, que o extrator de LINK ignora', () => {
    const md = 'A fonte canônica é `handbook/research/feture_propose/x.md` — ver lá.';
    assert.ok(extractMentions(md).includes('handbook/research/feture_propose/x.md'));
  });

  it('captura caminho em prosa sem crase', () => {
    assert.ok(
      extractMentions('ver handbook/specs/008/spec.md hoje').includes('handbook/specs/008/spec.md'),
    );
  });

  it('ignora bloco cercado — ali caminho é saída de comando, não referência', () => {
    assert.deepEqual(extractMentions('```\nhandbook/research/x.md\n```'), []);
  });

  it('não arrasta pontuação final para dentro do caminho', () => {
    assert.deepEqual(extractMentions('ver handbook/a/b.md.'), ['handbook/a/b.md']);
  });
});

describe('INVENTORY — crédito de referência', () => {
  let root = '';

  before(() => {
    root = mkdtempSync(join(tmpdir(), 'inventory-'));
    mkdirSync(join(root, 'handbook/research/feture_propose/tema'), { recursive: true });
    mkdirSync(join(root, 'handbook/specs'), { recursive: true });
    writeFileSync(join(root, 'handbook/research/feture_propose/tema/a.md'), '# a\n');
    writeFileSync(join(root, 'handbook/research/feture_propose/tema/b.md'), '# b\n');
    writeFileSync(join(root, 'handbook/research/solto.md'), '# solto\n');
    writeFileSync(
      join(root, 'handbook/redirects.json'),
      JSON.stringify({
        'handbook/handbook/research/solto.md': {
          to: 'handbook/research/solto.md',
          reason: 'prefixo duplicado',
          since: '2026-08-07',
        },
      }),
    );
  });

  after(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const refsOf = (doc: string): ReadonlyMap<string, readonly string[]> => {
    writeFileSync(join(root, 'handbook/specs/spec.md'), doc);
    return buildReferences(root, ['handbook']);
  };

  it('citar o DIRETÓRIO específico credita os arquivos dentro dele', () => {
    const refs = refsOf('Insumo: `handbook/research/feture_propose/tema`');
    assert.deepEqual(refs.get('handbook/research/feture_propose/tema/a.md'), [
      'handbook/specs/spec.md',
    ]);
    assert.deepEqual(refs.get('handbook/research/feture_propose/tema/b.md'), [
      'handbook/specs/spec.md',
    ]);
  });

  it('citar o diretório de TOPO não credita o conteúdo', () => {
    const refs = refsOf('| `handbook/research` | 8 | 6.830 |');
    assert.equal(refs.get('handbook/research/feture_propose/tema/a.md'), undefined);
  });

  it('redirect resolve: citar o caminho morto credita o documento vivo', () => {
    const refs = refsOf('ver `handbook/handbook/research/solto.md`');
    assert.deepEqual(refs.get('handbook/research/solto.md'), ['handbook/specs/spec.md']);
  });

  it('documento que ninguém cita segue sem crédito', () => {
    const refs = refsOf('sem citação nenhuma aqui');
    assert.equal(refs.get('handbook/research/solto.md'), undefined);
  });
});
