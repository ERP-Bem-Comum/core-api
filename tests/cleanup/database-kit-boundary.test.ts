import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import { PROJECT_ROOT, importSpecifiers, walkFiles } from '../support/source-scan.ts';

const KIT = 'external/database-kit/';

const BUN_SQL_ADAPTER = `${KIT}adapters/bun-mysql/driver.ts`;

const NODE_MODULES_OF_CORE: ReadonlySet<string> = new Set([
  'node:async_hooks',
  'node:timers/promises',
]);

const kitFiles = walkFiles(join(PROJECT_ROOT, KIT), { ext: '.ts' });

const appFiles = ['src', 'scripts', 'db'].flatMap((root) =>
  walkFiles(join(PROJECT_ROOT, root), { ext: '.ts' }),
);

const importsBun = (file: string): boolean =>
  importSpecifiers(file).some((spec) => spec === 'bun' || spec === 'bun:sql');

const importsKit = (file: string): boolean =>
  importSpecifiers(file).some((spec) => spec.includes('external/database-kit'));

const isAllowedKitUser = (file: string): boolean =>
  /^src\/(?:modules\/[^/]+|shared)\/(?:adapters|persistence)\//.test(file);

describe('DATABASE-KIT-BOUNDARY — só o kit toca no Bun.SQL, e só adapters tocam no kit', () => {
  it('o kit só importa a si mesmo, o Bun no driver e módulos node: no núcleo', () => {
    const offenders = kitFiles.flatMap((file) =>
      importSpecifiers(file)
        .filter((spec) => !spec.startsWith('.'))
        .filter((spec) => !(file === BUN_SQL_ADAPTER && spec === 'bun'))
        .filter((spec) => !NODE_MODULES_OF_CORE.has(spec))
        .map((spec) => `${file}: ${spec}`),
    );
    assert.deepEqual(offenders, []);
  });

  it('o kit não sai da própria pasta', () => {
    const offenders = kitFiles.flatMap((file) =>
      importSpecifiers(file)
        .filter((spec) => spec.startsWith('.'))
        .filter((spec) => !join(file, '..', spec).startsWith(KIT))
        .map((spec) => `${file}: ${spec}`),
    );
    assert.deepEqual(offenders, []);
  });

  it('o núcleo não conhece adaptador nem serviço', () => {
    const offenders = kitFiles
      .filter((file) => file.startsWith(`${KIT}core/`))
      .filter((file) =>
        importSpecifiers(file).some((spec) => spec.startsWith('.') && !spec.startsWith('./')),
      );
    assert.deepEqual(offenders, []);
  });

  it('nenhum arquivo do projeto importa o Bun.SQL fora do kit', () => {
    assert.deepEqual(appFiles.filter(importsBun), []);
  });

  it('só adapters e a persistência compartilhada importam o kit', () => {
    assert.deepEqual(
      appFiles.filter(importsKit).filter((file) => !isAllowedKitUser(file)),
      [],
    );
  });

  it('a varredura enxerga o kit e o importador do Bun (guarda contra verde por vacuidade)', () => {
    assert.ok(kitFiles.length > 15, `só ${kitFiles.length} arquivos no kit`);
    assert.deepEqual(kitFiles.filter(importsBun), [BUN_SQL_ADAPTER]);
  });
});
