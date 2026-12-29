import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { collectFacts } from '../support/lint-facts.ts';
import { PROJECT_ROOT, walkFiles } from '../support/source-scan.ts';

/** Caminho do módulo do VO, relativo à raiz do repositório. */
const PLAIN_DATE_MODULE = 'src/shared/kernel/plain-date.ts';

/** Um arquivo de fixture e quantas asserções para `PlainDate` o detector deve achar nele. */
type CastFixture = Readonly<{ file: string; code: string; casts: number }>;

const ABS = "'#src/shared/kernel/plain-date.ts'";
const REL = "'../../shared/kernel/plain-date.ts'";

/** Casos adversos que o detector deve acusar e vizinhos válidos que ele deve deixar passar. */
const CAST_FIXTURES: readonly CastFixture[] = [
  {
    file: 'alias-import-type.ts',
    code: `import type { PlainDate as PlainDateType } from ${ABS};\nexport const f = (raw: object) => raw as PlainDateType;`,
    casts: 1,
  },
  {
    file: 'alias-inline-type.ts',
    code: `import { type PlainDate as PD } from ${REL};\nexport const f = (raw: object) => raw as PD;`,
    casts: 1,
  },
  {
    file: 'double-cast-unknown.ts',
    code: `import type { PlainDate as PlainDateType } from ${ABS};\nexport const f = (year: number, month: number, day: number) => ({ year, month, day }) as unknown as PlainDateType;`,
    casts: 1,
  },
  {
    file: 'angle-bracket.ts',
    code: `import type { PlainDate } from ${ABS};\nexport const f = (raw: object) => <PlainDate>raw;`,
    casts: 1,
  },
  {
    file: 'namespace-alias.ts',
    code: `import * as PDNS from ${REL};\nexport const f = (raw: object) => raw as PDNS.PlainDate;`,
    casts: 1,
  },
  {
    file: 'namespace-plain-date.ts',
    code: `import * as PlainDate from ${ABS};\nexport const f = (raw: object) => raw as PlainDate.PlainDate;`,
    casts: 1,
  },
  {
    file: 'brand-literal.ts',
    code: `import type { Brand } from '#src/shared/primitives/brand.ts';\nexport const f = (raw: { year: number }) => raw as Brand<{ year: number }, 'PlainDate'>;`,
    casts: 1,
  },
  {
    file: 'local-type-alias.ts',
    code: `import type { PlainDate as PlainDateType } from ${ABS};\ntype Day = PlainDateType;\ntype Today = Day;\nexport const f = (raw: object) => raw as Today;`,
    casts: 1,
  },
  {
    file: 'parenthesized-and-intersection.ts',
    code: `import type { PlainDate as PlainDateType } from ${ABS};\nexport const f = (raw: object) => raw as (PlainDateType);\nexport const g = (raw: object) => raw as PlainDateType & { extra: 1 };`,
    casts: 2,
  },
  {
    file: 'immutable-from-parts.ts',
    code: `import { immutable } from '#src/shared/primitives/immutable.ts';\nimport type { PlainDate as PlainDateType } from ${ABS};\nexport const fromParts = (year: number, month: number, day: number) => immutable({ year, month, day }) as PlainDateType;`,
    casts: 1,
  },
  {
    file: 'valid-namespace-annotation.ts',
    code: `import * as PlainDate from ${ABS};\nexport const f = (at: Date): PlainDate.PlainDate => PlainDate.fromDate(at);`,
    casts: 0,
  },
  {
    file: 'valid-alias-annotation.ts',
    code: `import * as PlainDate from ${ABS};\nimport type { PlainDate as PlainDateType } from ${ABS};\nexport const f = (at: Date): PlainDateType => PlainDate.fromDate(at);\nexport const g = (raw: unknown) => raw as string;`,
    casts: 0,
  },
  {
    file: 'valid-other-brand.ts',
    code: `import type { Brand } from '#src/shared/primitives/brand.ts';\nexport const f = (raw: number) => raw as Brand<number, 'Money'>;`,
    casts: 0,
  },
  {
    file: 'valid-similar-name.ts',
    code: `type PlainDateLike = { year: number };\nexport const f = (raw: object) => raw as PlainDateLike;`,
    casts: 0,
  },
  {
    file: 'valid-other-namespace.ts',
    code: `import * as Other from '#src/shared/kernel/period.ts';\nexport const f = (raw: object) => raw as Other.PlainDate;`,
    casts: 0,
  },
  {
    file: 'valid-mention-only.ts',
    code: `export const s = 'raw as PlainDate';\nexport const t = \`raw as PlainDateType\`;`,
    casts: 0,
  },
];

const RULE = 'plain-date-casts';

const scanFixtures = (): ReadonlyMap<string, number> => {
  const dir = mkdtempSync(join(tmpdir(), 'plain-date-cast-'));
  try {
    for (const f of CAST_FIXTURES) writeFileSync(join(dir, f.file), `${f.code}\n`);
    const { facts } = collectFacts<readonly number[]>(
      dir,
      CAST_FIXTURES.map((f) => f.file),
      RULE,
    );
    return new Map([...facts].map(([file, lines]) => [file, lines.length]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('PLAIN-DATE-NO-CAST — PlainDate só nasce dentro de plain-date.ts', () => {
  const fixtures = scanFixtures();
  const src = collectFacts<readonly number[]>(
    PROJECT_ROOT,
    walkFiles(join(PROJECT_ROOT, 'src'), { ext: '.ts' }),
    RULE,
  );

  it('todo fixture do detector foi aberto pelo linter', () => {
    assert.deepEqual([...fixtures.keys()].sort(), CAST_FIXTURES.map((f) => f.file).sort());
  });

  it('o detector acusa cast por alias, namespace, Brand, <T> e as unknown as, e deixa passar anotação e outros tipos', () => {
    const wrong = CAST_FIXTURES.filter((f) => fixtures.get(f.file) !== f.casts).map(
      (f) => `${f.file}: esperado ${String(f.casts)}, achado ${String(fixtures.get(f.file))}`,
    );
    assert.deepEqual(wrong, []);
  });

  it('todo .ts de src/ no disco, versionado ou não, é varrido', () => {
    assert.ok(src.facts.size > 0);
    assert.deepEqual(src.unparsed, []);
  });

  it('nenhum arquivo de src/ fora de plain-date.ts faz asserção de tipo para PlainDate', () => {
    const offenders = [...src.facts]
      .filter(([file]) => file !== PLAIN_DATE_MODULE)
      .flatMap(([file, lines]) => lines.map((line) => `${file}:${String(line)}`));
    assert.deepEqual(
      offenders,
      [],
      `PlainDate forjado por cast — use PlainDate.from ou PlainDate.fromDate:\n${offenders.join('\n')}`,
    );
  });

  it('contraprova: em plain-date.ts a varredura acha exatamente os dois casts, o de from e o de fromDate', () => {
    assert.equal(src.facts.get(PLAIN_DATE_MODULE)?.length, 2);
  });
});
