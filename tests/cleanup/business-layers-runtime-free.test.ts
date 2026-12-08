import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { join } from 'node:path';

import {
  PROJECT_ROOT,
  importSpecifiers,
  isCommentLine,
  readSource,
  walkFiles,
} from '../support/source-scan.ts';

const BUSINESS_LAYER = /^src\/(modules\/[^/]+\/(domain|application)|shared\/(kernel|primitives))\//;

const RUNTIME_USES: Readonly<Record<string, RegExp>> = {
  'process.*': /\bprocess\./,
  'globalThis.*': /\bglobalThis\./,
  Buffer: /\bBuffer\b/,
  'TextEncoder / TextDecoder': /\bnew\s+Text(?:En|De)coder\b/,
  'URL / URLSearchParams': /\bnew\s+URL(?:SearchParams)?\s*\(/,
  'fetch()': /(?:^|[^.\w])fetch\(/,
  timers: /\bset(?:Timeout|Interval|Immediate)\(/,
  'new Date() sem argumento': /\bnew\s+Date\(\s*\)/,
  'Date.now()': /\bDate\.now\(/,
  'performance.now()': /\bperformance\.now\(/,
  'Math.random()': /\bMath\.random\(/,
  'crypto global': /(?:^|[^.\w])crypto\./,
  'console.*': /\bconsole\./,
  'AbortController / AbortSignal': /\bAbort(?:Controller|Signal)\b/,
  'import() de node:*': /\bimport\(\s*['"]node:/,
};

const withoutTrailingComment = (line: string): string => line.replace(/\s\/\/.*$/, '');

const businessFiles = walkFiles(join(PROJECT_ROOT, 'src'), { ext: '.ts' }).filter((file) =>
  BUSINESS_LAYER.test(file),
);

const codeLines = (file: string): readonly string[] =>
  readSource(file)
    .split('\n')
    .filter((line) => !isCommentLine(line));

const runtimeUsesIn = (lines: readonly string[]): readonly string[] =>
  Object.entries(RUNTIME_USES)
    .filter(([, pattern]) => lines.some((line) => pattern.test(withoutTrailingComment(line))))
    .map(([label]) => label);

describe('BUSINESS-LAYERS-RUNTIME-FREE — domínio e aplicação não chamam o runtime do Node', () => {
  it('nenhum arquivo de domain, application, kernel ou primitives importa node:* diretamente', () => {
    const offenders = businessFiles.flatMap((file) =>
      importSpecifiers(file)
        .filter((specifier) => specifier.startsWith('node:'))
        .map((specifier) => `${file} → ${specifier}`),
    );
    assert.deepEqual(
      offenders,
      [],
      'Módulo do runtime numa camada de negócio. A chamada vai para um port ou para uma função ' +
        'de src/shared/, e quem importa node:* é o adapter.',
    );
  });

  it('nenhum arquivo dessas camadas usa global de efeito do runtime', () => {
    const offenders = businessFiles.flatMap((file) =>
      runtimeUsesIn(codeLines(file)).map((label) => `${file} → ${label}`),
    );
    assert.deepEqual(
      offenders,
      [],
      'Global do runtime numa camada de negócio. Hora vem do Clock, id e hash vêm por ' +
        'dependência, e bytes e texto passam pelas funções de src/shared/utils/.',
    );
  });

  it('a varredura enxerga as quatro camadas (guarda contra verde por vacuidade)', () => {
    for (const layer of ['/domain/', '/application/', 'shared/kernel/', 'shared/primitives/']) {
      assert.ok(
        businessFiles.some((file) => file.includes(layer)),
        `nenhum arquivo encontrado em ${layer}`,
      );
    }
  });

  it('contraprova: o detector acusa cada uso e ignora o que só parece', () => {
    assert.deepEqual(runtimeUsesIn(['const now = new Date();']), ['new Date() sem argumento']);
    assert.deepEqual(runtimeUsesIn(['const at = new Date(iso);']), []);
    assert.deepEqual(runtimeUsesIn(['const h = createHash("sha256");']), []);
    assert.deepEqual(runtimeUsesIn(['const id = crypto.randomUUID();']), ['crypto global']);
    assert.deepEqual(runtimeUsesIn(['await deps.fetch(url);']), []);
    assert.deepEqual(runtimeUsesIn(['await fetch(url);']), ['fetch()']);
    assert.deepEqual(runtimeUsesIn(['if (Buffer.byteLength(raw) > 1) {}']), ['Buffer']);
    assert.deepEqual(runtimeUsesIn(['const now = new Date( );']), ['new Date() sem argumento']);
    assert.deepEqual(runtimeUsesIn(['const d = new  TextDecoder();']), [
      'TextEncoder / TextDecoder',
    ]);
    assert.deepEqual(runtimeUsesIn(['const id = globalThis.crypto.randomUUID();']), [
      'globalThis.*',
    ]);
    assert.deepEqual(runtimeUsesIn(["const fs = await import('node:fs');"]), [
      'import() de node:*',
    ]);
    assert.deepEqual(runtimeUsesIn(['const size = bytes.length; // sem Buffer aqui']), []);
  });
});
