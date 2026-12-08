import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..', '..', '..', '..');
const REPO_SRC = resolve(
  PROJECT_ROOT,
  'src',
  'modules',
  'contracts',
  'adapters',
  'persistence',
  'repos',
  'contract-repository.drizzle.ts',
);

const readSource = (): string => readFileSync(REPO_SRC, 'utf-8');

const extractBlock = (source: string, header: RegExp): string => {
  const match = header.exec(source);
  if (!match) throw new Error(`bloco não encontrado: ${header.toString()}`);
  const start = match.index;
  let depth = 0;
  let i = start;
  let started = false;
  for (; i < source.length; i++) {
    const c = source[i];
    if (c === '{') {
      depth += 1;
      started = true;
    } else if (c === '}') {
      depth -= 1;
      if (started && depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  throw new Error(`bloco não fechou: ${header.toString()}`);
};

describe('CTR-DB-REPO-LIST-N1 — CA-13: list() sem N+1', () => {
  it('CA-13.1: list() faz no máximo 1 SELECT em ctr_contract_homologated_amendments', () => {
    const src = readSource();
    const listBlock = extractBlock(src, /list:\s*async\s*\(\)\s*=>/);
    const fromMatches = listBlock.match(/\.from\(\s*schema\.contractHomologatedAmendments\s*\)/g);
    const count = fromMatches?.length ?? 0;
    assert.ok(
      count <= 1,
      `list() deve ter no máximo 1 SELECT na junction; encontrado ${count}. ` +
        `Audit §H1: substituir loop por inArray + Map.`,
    );
  });

  it('CA-13.2: list() não contém SELECT da junction dentro de loop `for ... of rows`', () => {
    const src = readSource();
    const listBlock = extractBlock(src, /list:\s*async\s*\(\)\s*=>/);
    const offending =
      /for\s*\(\s*const\s+\w+\s+of\s+rows\s*\)\s*\{[\s\S]*?\.from\(\s*schema\.contractHomologatedAmendments\s*\)/.exec(
        listBlock,
      );
    assert.equal(
      offending,
      null,
      'list() ainda contém SELECT na junction dentro de for-loop sobre rows — padrão N+1 do audit §H1.',
    );
  });
});

describe('CTR-DB-REPO-LIST-N1 — CA-14: persistContract junction em batch', () => {
  it('CA-14: junction insert NÃO está dentro de for-loop linha-a-linha', () => {
    const src = readSource();
    const persistBlock = extractBlock(src, /const\s+insertHomologatedLinksInTx\s*=\s*async/);
    const offending =
      /for\s*\([\s\S]*?\)\s*\{[\s\S]*?\.insert\(\s*schema\.contractHomologatedAmendments\s*\)[\s\S]*?\.values\(\s*\{/.exec(
        persistBlock,
      );
    assert.equal(
      offending,
      null,
      'insertHomologatedLinksInTx ainda popula junction linha-a-linha (audit §M4). ' +
        'Use `tx.insert(schema.contractHomologatedAmendments).values(rows)` com array.',
    );
  });
});
