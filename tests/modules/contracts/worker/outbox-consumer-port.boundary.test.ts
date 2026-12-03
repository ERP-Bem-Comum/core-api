import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..', '..', '..');

const read = (relPath: string): string => readFileSync(join(PROJECT_ROOT, relPath), 'utf-8');

const WORKER = 'src/modules/contracts/worker/outbox-worker.ts';
const DRIZZLE = 'src/modules/contracts/adapters/persistence/repos/outbox-repository.drizzle.ts';
const INMEMORY = 'src/modules/contracts/adapters/outbox/outbox.in-memory.ts';
const PORTS_DIR = 'src/modules/contracts/application/ports';
const APPLICATION_DIR = 'src/modules/contracts/application';

const CONTRACT_TYPES = ['OutboxBatchOps', 'WorkerOutboxOps'] as const;

/** Pares { bindings, path } de cada `import [type] { ... } from '...'` do conteúdo. */
const parseImports = (content: string): readonly { bindings: string; path: string }[] => {
  const re = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g;
  const out: { bindings: string; path: string }[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    out.push({ bindings: m[1] ?? '', path: m[2] ?? '' });
  }
  return out;
};

/** Lista recursiva de .ts sob um dir relativo ao PROJECT_ROOT. */
const listTsFiles = (relDir: string): readonly string[] => {
  const abs = join(PROJECT_ROOT, relDir);
  const acc: string[] = [];
  for (const entry of readdirSync(abs, { withFileTypes: true })) {
    const childRel = join(relDir, entry.name);
    if (entry.isDirectory()) acc.push(...listTsFiles(childRel));
    else if (entry.name.endsWith('.ts')) acc.push(childRel);
  }
  return acc;
};

const importsFromWorkerLayer = (content: string): boolean =>
  parseImports(content).some((i) => /(^|\/)worker\//.test(i.path) || i.path.includes('/worker/'));

describe('CTR-OUTBOX-CONSUMER-PORT — INV-1: adapters não importam de worker/', () => {
  it('outbox-repository.drizzle.ts não importa nada de worker/', () => {
    assert.equal(
      importsFromWorkerLayer(read(DRIZZLE)),
      false,
      'adapter Drizzle ainda importa da camada worker (esperado: importar o contrato do port)',
    );
  });

  it('outbox.in-memory.ts não importa nada de worker/', () => {
    assert.equal(
      importsFromWorkerLayer(read(INMEMORY)),
      false,
      'adapter InMemory ainda importa da camada worker (esperado: importar o contrato do port)',
    );
  });
});

describe('CTR-OUTBOX-CONSUMER-PORT — INV-2: contrato não mora na camada worker', () => {
  for (const t of CONTRACT_TYPES) {
    it(`worker/outbox-worker.ts não declara \`${t}\``, () => {
      const re = new RegExp(`export\\s+type\\s+${t}\\b`);
      assert.equal(
        re.test(read(WORKER)),
        false,
        `${t} ainda é declarado no worker (esperado: declarado num port de application/ports/)`,
      );
    });
  }
});

const SHARED_OUTBOX_DIR = 'src/shared/outbox';

describe('CTR-OUTBOX-CONSUMER-PORT — INV-3: contrato canônico em shared/outbox, re-exportado pelo port', () => {
  it('src/shared/outbox declara OutboxBatchOps E WorkerOutboxOps', () => {
    const declarers = listTsFiles(SHARED_OUTBOX_DIR).filter((rel) => {
      const c = read(rel);
      return CONTRACT_TYPES.every((t) => new RegExp(`export\\s+type\\s+${t}\\b`).test(c));
    });
    assert.ok(
      declarers.length >= 1,
      'shared/outbox não declara o contrato de consumo (OutboxBatchOps + WorkerOutboxOps)',
    );
  });

  it('o port application/ports/ re-exporta WorkerOutboxOps de shared/outbox', () => {
    const reexports = listTsFiles(PORTS_DIR).some((rel) => {
      const c = read(rel);
      return /\bWorkerOutboxOps\b/.test(c) && c.includes('shared/outbox');
    });
    assert.ok(
      reexports,
      'nenhum port em application/ports/ re-exporta o contrato de shared/outbox',
    );
  });
});

describe('CTR-OUTBOX-CONSUMER-PORT — INV-5: worker importa o contrato (shared/outbox)', () => {
  it('worker importa `WorkerOutboxOps` do contrato compartilhado, nunca de adapter', () => {
    const imp = parseImports(read(WORKER)).find((i) => /\bWorkerOutboxOps\b/.test(i.bindings));
    assert.ok(imp !== undefined, 'worker não importa WorkerOutboxOps de lugar algum');
    assert.ok(
      imp.path.includes('shared/outbox') || imp.path.includes('application/ports'),
      `worker importa WorkerOutboxOps de local inesperado (${imp.path}); esperado shared/outbox ou application/ports`,
    );
    assert.equal(
      imp.path.includes('adapters/'),
      false,
      'worker importa o contrato de adapters/ (proibido — quebraria a inversão de dependência)',
    );
  });
});

describe('CTR-OUTBOX-CONSUMER-PORT — INV-4 (guard): application não importa de adapters/', () => {
  it('nenhum arquivo em application/ importa de adapters/', () => {
    const offenders = listTsFiles(APPLICATION_DIR).filter((rel) =>
      parseImports(read(rel)).some((i) => i.path.includes('adapters/')),
    );
    assert.deepEqual(
      offenders,
      [],
      `arquivos de application/ importando de adapters/: ${offenders.join(', ')}`,
    );
  });
});
