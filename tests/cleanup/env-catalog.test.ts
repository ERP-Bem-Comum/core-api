import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';

import {
  ADAPTER_ENVS,
  CAPABILITY_ADAPTERS,
  adapterOwning,
} from '#src/deploy/capability-adapters.ts';
import { CATALOGUED_ENVS, envDoc } from '#src/deploy/env-catalog.ts';
import { WORKLOADS } from '#src/deploy/workloads.ts';

import { PROJECT_ROOT, readSource, isCommentLine } from '../support/source-scan.ts';

/** Os arquivos cujo conteúdo é o próprio registro — saem da varredura de leitura. */
const SELF: readonly string[] = ['src/deploy/workloads.ts', 'src/deploy/env-catalog.ts'];

/**
 * As quatro formas de ler uma env pelo NOME.
 *
 */
const NAME_PATTERNS: readonly RegExp[] = [
  /process\.env\.([A-Z][A-Z0-9_]{2,})/g,
  /process\.env\[\s*['"]([A-Z][A-Z0-9_]{2,})['"]\s*\]/g,
  /\benv\.([A-Z][A-Z0-9_]{2,})/g,
  /\benv\[\s*['"]([A-Z][A-Z0-9_]{2,})['"]\s*\]/g,
];

/** Os `.ts` de `src/` que o git conhece, menos os dois arquivos de registro. */
const trackedTs = (): readonly string[] =>
  execFileSync('git', ['ls-files', 'src'], { cwd: PROJECT_ROOT, encoding: 'utf-8' })
    .split('\n')
    .filter((f) => f.endsWith('.ts') && !SELF.includes(f));

/** Nomes de variável lidos por um trecho de código, ignorando comentário. */
const namesReadIn = (text: string): readonly string[] => {
  const live = text
    .split('\n')
    .filter((l) => !isCommentLine(l))
    .join('\n');
  return NAME_PATTERNS.flatMap((re) => [...live.matchAll(re)].map((m) => m[1] ?? '')).filter(
    (n) => n !== '',
  );
};

/** Variável → arquivos de `src/` que a leem. */
const readersByEnv = (): ReadonlyMap<string, readonly string[]> => {
  const acc = new Map<string, string[]>();
  for (const file of trackedTs()) {
    for (const name of namesReadIn(readSource(file))) {
      const list = acc.get(name) ?? [];
      if (!list.includes(file)) list.push(file);
      acc.set(name, list);
    }
  }
  return acc;
};

/** Toda variável que alguma unidade declara, em qualquer das três listas ou nas constraints. */
const declaredInManifest = (): ReadonlySet<string> =>
  new Set(
    WORKLOADS.flatMap((w) => [
      ...w.env,
      ...w.envWithDefault,
      ...w.envProductionOnly,
      ...w.constraints.flatMap((c) => c.envs),
    ]),
  );

describe('ENV-CATALOG — o catálogo cobre o manifesto e o código', () => {
  it('toda variável declarada no manifesto tem entrada no catálogo', () => {
    const catalogued = new Set(CATALOGUED_ENVS);
    const undocumented = [...declaredInManifest()].filter((e) => !catalogued.has(e)).sort();

    assert.deepEqual(
      undocumented,
      [],
      'Variável que uma unidade exige e que ninguém descreveu. Sem entrada no catálogo ela sai do ' +
        '`.env.example` gerado, e um clone novo não sobe sem saber por quê — foi assim com as ' +
        `\`VAN_S3_*\` (#1059). Acrescente a entrada em \`src/deploy/env-catalog.ts\`:\n${undocumented.join('\n')}`,
    );
  });

  it('toda variável lida em src/ tem entrada no catálogo — a volta que o manifesto não cobre', () => {
    const catalogued = new Set(CATALOGUED_ENVS);
    const readers = readersByEnv();
    const undocumented = [...readers.keys()]
      .filter((e) => !catalogued.has(e))
      .sort()
      .map((e) => `${e} — lida em ${(readers.get(e) ?? []).join(', ')}`);

    assert.deepEqual(
      undocumented,
      [],
      'Variável lida pelo código e ausente do catálogo. Esta é a direção que ' +
        '`workloads-manifest.test.ts` NÃO cobre: lá o caso é manifesto → código, e uma env nova ' +
        'passava verde. Descreva-a no catálogo e, se alguma unidade a exigir, declare-a no ' +
        `manifesto:\n${undocumented.join('\n')}`,
    );
  });

  it('entrada que ninguém declara traz `notComposed` dizendo por quê', () => {
    const declared = declaredInManifest();
    const byAdapter = new Set(ADAPTER_ENVS);
    const unexplained = CATALOGUED_ENVS.filter(
      (e) => !declared.has(e) && !byAdapter.has(e) && envDoc(e)?.notComposed === undefined,
    ).sort();

    assert.deepEqual(
      unexplained,
      [],
      'Entrada no catálogo que nem unidade nem adapter declara, e que não explica o motivo. São ' +
        'três lugares possíveis, e a escolha diz o que a variável É: lista da unidade (o processo ' +
        'a exige sempre), `capability-adapters.ts` (só o adapter que a usa a exige) ou ' +
        `\`notComposed\` (ninguém a lê no caminho de boot):\n${unexplained.join('\n')}`,
    );
  });

  it('nenhuma variável é declarada por unidade E por adapter ao mesmo tempo', () => {
    const declared = declaredInManifest();
    const both = ADAPTER_ENVS.filter((e) => declared.has(e))
      .map((e) => `${e} — adapter \`${adapterOwning(e)?.name ?? '?'}\` e também a unidade`)
      .sort();

    assert.deepEqual(
      both,
      [],
      'Variável declarada nos dois lugares. É a divergência que a separação existe para impedir: ' +
        'a lista da unidade afirma "o processo exige sempre" e o adapter afirma "só quando ele for ' +
        'o escolhido" — as duas juntas garantem que uma delas mente, e o `.env.example` herda a ' +
        `mentira. Tire do lugar errado:\n${both.join('\n')}`,
    );
  });

  it('todo adapter atende capacidade que alguma unidade pede, e nomeia quem o valida', () => {
    const required = new Set(WORKLOADS.flatMap((w) => w.requires.map((c) => c.kind)));
    const orphans = CAPABILITY_ADAPTERS.filter((a) => !required.has(a.capability))
      .map((a) => `${a.name} → capacidade \`${a.capability}\`, que nenhuma unidade requer`)
      .sort();

    assert.deepEqual(
      orphans,
      [],
      `Adapter de capacidade que ninguém pede — ou a unidade esqueceu o \`requires\`, ou o adapter ` +
        `não deveria estar declarado:\n${orphans.join('\n')}`,
    );

    const unvalidated = CAPABILITY_ADAPTERS.filter(
      (a) => a.env.length + a.envWithDefault.length > 0 && a.validatedBy === '',
    ).map((a) => a.name);

    assert.deepEqual(
      unvalidated,
      [],
      'Adapter que exige ambiente e não diz onde isso é validado. O `validatedBy` é o que torna a ' +
        'declaração conferível: é lá que a ausência vira `Result` de erro em vez de comportamento ' +
        `estranho adiante:\n${unvalidated.join('\n')}`,
    );
  });

  it('a varredura enxerga leitura de ambiente (guarda contra verde por vacuidade)', () => {
    const readers = readersByEnv();
    assert.ok(
      readers.size > 40,
      `esperado 40+ variáveis lidas em src/, encontrado ${readers.size} — se a varredura casa ` +
        'pouco, os dois primeiros casos passam num repositório errado',
    );
  });

  it('o detector reconhece as quatro formas de leitura (contraprova invertida)', () => {
    const specimens: readonly { readonly form: string; readonly code: string }[] = [
      { form: 'process.env.NOME', code: 'const a = process.env.CORE_API_SPECIMEN;' },
      { form: "process.env['NOME']", code: "const b = process.env['CORE_API_SPECIMEN'];" },
      { form: 'env.NOME', code: 'const c = env.CORE_API_SPECIMEN;' },
      { form: "env['NOME']", code: "const d = env['CORE_API_SPECIMEN'];" },
    ];

    const blind = specimens
      .filter(({ code }) => !namesReadIn(code).includes('CORE_API_SPECIMEN'))
      .map(({ form }) => form);

    assert.deepEqual(
      blind,
      [],
      `Forma de leitura que o detector não reconhece — o gate ficaria cego a ela:\n${blind.join('\n')}`,
    );
  });

  it('o detector ignora linha comentada (contraprova: menção não é uso)', () => {
    const mentioned = '// antes lia process.env.CORE_API_SPECIMEN, hoje não';
    assert.deepEqual(
      namesReadIn(mentioned),
      [],
      'O detector casou um nome dentro de comentário. Varredura que confunde menção com uso ' +
        'acusa quem só documenta — e a doc do próprio catálogo cita nomes por toda parte.',
    );
  });
});
