import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';

import {
  PROJECT_ROOT,
  filesContaining,
  filesUsing,
  importSpecifiers,
  importSpecifiersIn,
  isCommentLine,
  walkFiles,
} from './source-scan.ts';

const JOBS = join(PROJECT_ROOT, 'src', 'jobs');

const withMentionOnlyFixture = <R>(use: (dir: string, relFile: string) => R): R => {
  const dir = mkdtempSync(join(tmpdir(), 'source-scan-'));
  try {
    const file = join(dir, 'mention.ts');
    writeFileSync(file, '// new AbortController( só citado aqui\nexport const a = 1;\n');
    return use(dir, relative(PROJECT_ROOT, file).split(sep).join('/'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('source-scan — uso × menção', () => {
  it('filesContaining ACHA o nome citado em comentário', () => {
    withMentionOnlyFixture((dir, relFile) => {
      assert.deepEqual(filesContaining(dir, 'AbortController', { ext: '.ts' }), [relFile]);
    });
  });

  it('filesUsing IGNORA o mesmo nome quando só aparece em comentário', () => {
    withMentionOnlyFixture((dir) => {
      assert.deepEqual(filesUsing(dir, 'new AbortController(', { ext: '.ts' }), []);
    });
  });

  it('isCommentLine reconhece as três formas', () => {
    assert.equal(isCommentLine('  // nota'), true);
    assert.equal(isCommentLine('   * nota de bloco'), true);
    assert.equal(isCommentLine('/* abre bloco'), true);
    assert.equal(isCommentLine('const x = 1; // com código antes'), false);
  });
});

describe('source-scan — walk e imports', () => {
  it('walkFiles filtra por extensão e devolve paths relativos posix', () => {
    const files = walkFiles(JOBS, { ext: '.ts' });
    assert.ok(files.length > 0, 'src/jobs/ deveria ter arquivos .ts');
    assert.ok(
      files.every((f) => f.startsWith('src/jobs/') && f.endsWith('.ts') && !f.includes('\\')),
      'todo caminho deve ser relativo ao projeto, posix, e .ts',
    );
  });

  it('walkFiles sem `ext` devolve todo arquivo', () => {
    const all = walkFiles(join(PROJECT_ROOT, 'src', 'shared', 'primitives'));
    const onlyTs = walkFiles(join(PROJECT_ROOT, 'src', 'shared', 'primitives'), { ext: '.ts' });
    assert.ok(all.length >= onlyTs.length);
  });

  it('importSpecifiers lê o que vem depois de `from`, não texto solto', () => {
    const specs = importSpecifiers('src/shared/persistence/pool-registry.ts');
    assert.ok(specs.includes('mysql2/promise'), `esperado mysql2/promise em ${specs.join(', ')}`);
    assert.ok(
      specs.every((s) => !s.startsWith('//')),
      'nenhum specifier pode vir de comentário',
    );
  });

  it('importSpecifiersIn lê o import só de efeito e ignora a palavra import solta no texto', () => {
    assert.deepEqual(
      importSpecifiersIn(
        "import 'node:fs';\nimport { a } from './a.ts';\nconst s = 'texto import \"x\"';\n",
      ),
      ['node:fs', './a.ts'],
    );
  });
});
