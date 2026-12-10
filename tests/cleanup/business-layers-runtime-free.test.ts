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

const APPLICATION_LAYER = /^src\/modules\/[^/]+\/application\//;

const RUNTIME_USES: Readonly<Record<string, RegExp>> = {
  'process.*': /(?:^|[^.\w])process\./,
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
  'import() dinâmico': /\bimport\(\s*[^'"\s)]/,
  'structuredClone()': /(?:^|[^.\w])structuredClone\(/,
  'queueMicrotask()': /(?:^|[^.\w])queueMicrotask\(/,
};

const NODE_SPECIFIER_LITERAL = /^['"]node:/;

const INTERPOLATION = /(\$\{[^}]*\})/;

const blankKeepingInterpolations = (body: string): string =>
  body
    .split(INTERPOLATION)
    .map((part, index) => (index % 2 === 1 ? part : ' '.repeat(part.length)))
    .join('');

const withoutStringContents = (line: string): string =>
  line.replace(/(['"`])((?:\\.|(?!\1).)*)\1/g, (literal: string, quote: string, body: string) => {
    if (NODE_SPECIFIER_LITERAL.test(literal)) return literal;
    const blanked = quote === '`' ? blankKeepingInterpolations(body) : ' '.repeat(body.length);
    return `${quote}${blanked}${quote}`;
  });

const withoutTrailingComment = (line: string): string =>
  withoutStringContents(line).replace(/\s\/\/.*$/, '');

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

  it('nenhum use case importa utils/hash.ts: na aplicação o hash chega pelo port ContentHasher', () => {
    const offenders = businessFiles
      .filter((file) => APPLICATION_LAYER.test(file))
      .flatMap((file) =>
        importSpecifiers(file)
          .filter((specifier) => specifier.endsWith('shared/utils/hash.ts'))
          .map((specifier) => `${file} → ${specifier}`),
      );
    assert.deepEqual(
      offenders,
      [],
      'Hash direto num use case. Na aplicação ele chega pelo port ContentHasher, injetado nas deps.',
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
    assert.deepEqual(runtimeUsesIn(['await deps.process.run(job);']), []);
    assert.deepEqual(runtimeUsesIn(['const env = process.env;']), ['process.*']);
    assert.deepEqual(runtimeUsesIn(["const msg = 'use process.env ou Buffer';"]), []);
    assert.deepEqual(runtimeUsesIn(['const url = "https://x // y"; const n = Date.now();']), [
      'Date.now()',
    ]);
    assert.deepEqual(runtimeUsesIn(['const copy = structuredClone(value);']), [
      'structuredClone()',
    ]);
    assert.deepEqual(runtimeUsesIn(['queueMicrotask(() => flush());']), ['queueMicrotask()']);
    assert.deepEqual(runtimeUsesIn(['const mod = await import(path);']), ['import() dinâmico']);
    assert.deepEqual(runtimeUsesIn(['const copy = deps.structuredClone(value);']), []);
    assert.deepEqual(runtimeUsesIn(['const key = `${Date.now()}-${id}`;']), ['Date.now()']);
    assert.deepEqual(runtimeUsesIn(['const p = `${process.env.HOME}/x`;']), ['process.*']);
    assert.deepEqual(runtimeUsesIn(['const msg = `use process.env, ${name}`;']), []);
  });
});
