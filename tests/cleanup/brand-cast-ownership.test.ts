import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { INLINE_BRAND, INLINE_MARKER } from '../support/brand-cast-scan.ts';
import type { BrandFacts } from '../support/brand-cast-scan.ts';
import { collectFacts } from '../support/lint-facts.ts';
import { PROJECT_ROOT } from '../support/source-scan.ts';

/** Nome de tipo brandado mapeado para o conjunto de arquivos que o declaram. */
type BrandOwners = ReadonlyMap<string, ReadonlySet<string>>;

const INLINE_TARGETS: ReadonlySet<string> = new Set([INLINE_BRAND, INLINE_MARKER]);

const brandOwnersOf = (facts: ReadonlyMap<string, BrandFacts>): BrandOwners => {
  const owners = new Map<string, Set<string>>();
  for (const [file, { declared }] of facts) {
    for (const name of declared) {
      const set = owners.get(name) ?? new Set<string>();
      set.add(file);
      owners.set(name, set);
    }
  }
  return owners;
};

/** Resultado da varredura de um conjunto de arquivos. */
type Scan = Readonly<{
  owners: BrandOwners;
  foreign: readonly string[];
  own: readonly string[];
  unparsed: readonly string[];
}>;

const scan = (root: string, relPaths: readonly string[]): Scan => {
  const { facts, unparsed } = collectFacts<BrandFacts>(root, relPaths, 'brand-casts');
  const owners = brandOwnersOf(facts);
  const foreign: string[] = [];
  const own: string[] = [];
  for (const [file, { casts }] of facts) {
    for (const { line, targets } of casts) {
      const brands = targets.filter((t) => INLINE_TARGETS.has(t) || owners.has(t));
      const isOwned = (brand: string): boolean => owners.get(brand)?.has(file) === true;
      const at = `${file}:${String(line)}`;
      foreign.push(...brands.filter((b) => !isOwned(b)).map((b) => `${at} (${b})`));
      if (brands.some(isOwned)) own.push(at);
    }
  }
  return { owners, foreign, own, unparsed };
};

/** Um arquivo de fixture e os achados `arquivo:linha (tipo)` que o detector deve devolver nele. */
type CastFixture = Readonly<{ file: string; code: string; expected: readonly string[] }>;

/** Casos adversos que o detector deve acusar e vizinhos válidos que ele deve deixar passar. */
const CAST_FIXTURES: readonly CastFixture[] = [
  {
    file: 'kernel/money.ts',
    code: `import type { Brand } from './brand.ts';\nexport type Money = Brand<{ readonly cents: number }, 'Money'>;\nexport const mk = (cents: number) => ({ cents }) as Money;`,
    expected: [],
  },
  {
    file: 'kernel/non-zero.ts',
    code: `import type { Money } from './money.ts';\nexport type NonZeroMoney = Money & { readonly __nonZeroMoney: true };\nexport const from = (m: Money) => m as NonZeroMoney;`,
    expected: [],
  },
  {
    file: 'kernel/cpf.ts',
    code: `import type { Brand } from './brand.ts';\nexport type Cpf = Brand<string, 'Cpf'>;\nexport const mk = (raw: string) => raw as Cpf;`,
    expected: [],
  },
  {
    file: 'auth/cpf.ts',
    code: `import type { Brand } from '../kernel/brand.ts';\nexport type Cpf = Brand<string, 'Cpf'>;\nexport const mk = (raw: string) => raw as Cpf;`,
    expected: [],
  },
  {
    file: 'outside/as-money.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (raw: object) => raw as Money;`,
    expected: ['outside/as-money.ts:2 (Money)'],
  },
  {
    file: 'outside/as-unknown-as-money.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (cents: number) =>\n  ({ cents }) as unknown as Money;`,
    expected: ['outside/as-unknown-as-money.ts:3 (Money)'],
  },
  {
    file: 'outside/angle-bracket.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (raw: object) => <Money>raw;`,
    expected: ['outside/angle-bracket.ts:2 (Money)'],
  },
  {
    file: 'outside/import-alias.ts',
    code: `import type { Money as Cash } from '../kernel/money.ts';\nexport const f = (raw: object) => raw as Cash;`,
    expected: ['outside/import-alias.ts:2 (Money)'],
  },
  {
    file: 'outside/namespace.ts',
    code: `import * as M from '../kernel/money.ts';\nexport const f = (raw: object) => raw as M.Money;`,
    expected: ['outside/namespace.ts:2 (Money)'],
  },
  {
    file: 'outside/non-zero.ts',
    code: `import type { Money } from '../kernel/money.ts';\nimport type { NonZeroMoney } from '../kernel/non-zero.ts';\nexport const f = (m: Money) => m as NonZeroMoney;`,
    expected: ['outside/non-zero.ts:3 (NonZeroMoney)'],
  },
  {
    file: 'outside/intersection-and-parens.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (raw: object) => raw as Money & { extra: 1 };\nexport const g = (raw: object) => raw as (Money);`,
    expected: [
      'outside/intersection-and-parens.ts:2 (Money)',
      'outside/intersection-and-parens.ts:3 (Money)',
    ],
  },
  {
    file: 'outside/union.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (raw: object) => raw as Money | null;`,
    expected: ['outside/union.ts:2 (Money)'],
  },
  {
    file: 'outside/local-alias.ts',
    code: `import type { Money } from '../kernel/money.ts';\ntype Cash = Money;\ntype Till = Cash;\nexport const f = (raw: object) => raw as Till;`,
    expected: ['outside/local-alias.ts:4 (Money)'],
  },
  {
    file: 'outside/inline-brand.ts',
    code: `import type { Brand } from '../kernel/brand.ts';\nexport const f = (raw: string) => raw as Brand<string, 'Money'>;`,
    expected: [`outside/inline-brand.ts:2 (${INLINE_BRAND})`],
  },
  {
    file: 'outside/inline-marker.ts',
    code: `export const f = (raw: string) => raw as string & { readonly __tag: true };`,
    expected: [`outside/inline-marker.ts:1 (${INLINE_MARKER})`],
  },
  {
    file: 'outside/cpf-user.ts',
    code: `import type { Cpf } from '../kernel/cpf.ts';\nexport const f = (raw: string) => raw as Cpf;`,
    expected: ['outside/cpf-user.ts:2 (Cpf)'],
  },
  {
    file: 'outside/array.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (raw: object) => raw as Money[];\nexport const g = (raw: object) => raw as readonly Money[];\nexport const h = (raw: object) => raw as Array<Money>;`,
    expected: [
      'outside/array.ts:2 (Money)',
      'outside/array.ts:3 (Money)',
      'outside/array.ts:4 (Money)',
    ],
  },
  {
    file: 'outside/type-arguments.ts',
    code: `import type { Money } from '../kernel/money.ts';\nimport type { NonZeroMoney } from '../kernel/non-zero.ts';\nimport type { Result } from './result.ts';\nexport const f = (x: object) => x as Readonly<NonZeroMoney>;\nexport const g = (r: object) => r as Result<Money, 'e'>;\nexport const h = (p: object) => p as Promise<Money>;`,
    expected: [
      'outside/type-arguments.ts:4 (NonZeroMoney)',
      'outside/type-arguments.ts:5 (Money)',
      'outside/type-arguments.ts:6 (Money)',
    ],
  },
  {
    file: 'outside/tuple.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (raw: object) => raw as readonly [Money, number];\nexport const h = (raw: object) => raw as [first: Money, ...rest: Money[]];\nexport const i = (raw: object) => raw as [Money?];`,
    expected: [
      'outside/tuple.ts:2 (Money)',
      'outside/tuple.ts:3 (Money)',
      'outside/tuple.ts:3 (Money)',
      'outside/tuple.ts:4 (Money)',
    ],
  },
  {
    file: 'outside/record-member.ts',
    code: `import type { Money } from '../kernel/money.ts';\ntype Active = Readonly<{ total: Money; status: 'Active' }>;\nexport const g = (raw: object) => raw as { readonly total: Money };\nexport const h = (raw: object) => raw as Active;`,
    expected: [],
  },
  {
    file: 'outside/generic-helper.ts',
    code: `import type { Money } from '../kernel/money.ts';\nconst cast = <T,>(x: unknown) => x as T;\nexport const m = cast<Money>({ cents: -5 });`,
    expected: [],
  },
  {
    file: 'valid/wrappers-without-brand.ts',
    code: `export const f = (raw: object) => raw as readonly string[];\nexport const g = (raw: object) => raw as Promise<number>;\nexport const h = (raw: object) => raw as Readonly<{ cents: number }>;\nexport const i = (raw: object) => raw as [number, string];\nexport const j = (raw: object) => raw as { readonly total: number };`,
    expected: [],
  },
  {
    file: 'valid/satisfies.ts',
    code: `import type { Money } from '../kernel/money.ts';\nimport { mk } from '../kernel/money.ts';\nexport const m = mk(1) satisfies Money;`,
    expected: [],
  },
  {
    file: 'valid/annotation-and-other-casts.ts',
    code: `import type { Money } from '../kernel/money.ts';\nexport const f = (m: Money): Money => m;\nexport const g = (raw: unknown) => raw as string;\nexport const h = [1] as const;`,
    expected: [],
  },
  {
    file: 'valid/mention-only.ts',
    code: `export const s = 'raw as Money';\nexport const t = \`raw as NonZeroMoney\`;`,
    expected: [],
  },
  {
    file: 'valid/local-shadow.ts',
    code: `type Money = { cents: number };\ninterface Cpf { digits: string }\nexport const f = (raw: object) => raw as Money;\nexport const g = (raw: object) => raw as Cpf;`,
    expected: [],
  },
  {
    file: 'valid/plain-readonly-intersection.ts',
    code: `export type Wide = { a: 1 } & { readonly extra: string };\nexport const f = (raw: object) => raw as Wide;`,
    expected: [],
  },
  {
    file: 'valid/wide-user.ts',
    code: `import type { Wide } from './plain-readonly-intersection.ts';\nexport const f = (raw: object) => raw as Wide;`,
    expected: [],
  },
];

const scanFixtures = (): Scan => {
  const dir = mkdtempSync(join(tmpdir(), 'brand-cast-ownership-'));
  try {
    for (const f of CAST_FIXTURES) {
      mkdirSync(dirname(join(dir, f.file)), { recursive: true });
      writeFileSync(join(dir, f.file), `${f.code}\n`);
    }
    return scan(
      dir,
      CAST_FIXTURES.map((f) => f.file),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * Casts para tipo brandado fora do arquivo dono que já existiam em `src/` quando o gate nasceu,
 * como `arquivo (Tipo)` e quantidade.
 */
const KNOWN_FOREIGN_CASTS: ReadonlyMap<string, number> = new Map([
  [
    'src/modules/contracts/adapters/event-delivery/timeline-projection.delivery.ts (AmendmentId)',
    1,
  ],
  ['src/modules/contracts/adapters/event-delivery/timeline-projection.delivery.ts (ContractId)', 1],
  ['src/modules/contracts/adapters/http/plugin.ts (ContractorId)', 1],
  ['src/modules/contracts/domain/timeline/projection.ts (AmendmentId)', 1],
  ['src/modules/financial/adapters/persistence/mappers/timeline.mapper.ts (DocumentId)', 2],
  ['src/modules/financial/adapters/persistence/mappers/timeline.mapper.ts (PayableId)', 1],
  [
    'src/modules/financial/adapters/persistence/repos/reconciliation-repository.drizzle.ts (DocumentId)',
    2,
  ],
  [
    'src/modules/financial/adapters/persistence/repos/reconciliation-repository.drizzle.ts (PayableId)',
    2,
  ],
  [
    'src/modules/financial/adapters/persistence/repos/reconciliation-repository.in-memory.ts (DocumentId)',
    2,
  ],
  [
    'src/modules/financial/adapters/persistence/repos/reconciliation-repository.in-memory.ts (PayableId)',
    2,
  ],
  ['src/modules/financial/application/use-cases/generate-remittance.ts (DocumentId)', 1],
  ['src/modules/financial/application/use-cases/generate-remittance.ts (PayableId)', 1],
  ['src/modules/notifications/adapters/email/email-config.ts (EmailAddress)', 1],
  ['src/modules/partners/domain/geography/municipality.ts (StateAbbreviation)', 1],
]);

const countByFileAndBrand = (casts: readonly string[]): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();
  for (const c of casts) {
    const key = c.replace(/:\d+ \(/, ' (');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};

const sortedEntries = (m: ReadonlyMap<string, number>): readonly (readonly [string, number])[] =>
  [...m].sort(([a], [b]) => a.localeCompare(b));

const trackedSrc = (): readonly string[] =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'src'], {
    cwd: PROJECT_ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((p) => p.endsWith('.ts'));

const ownersOf = (owners: BrandOwners, name: string): readonly string[] =>
  [...(owners.get(name) ?? [])].sort();

describe('BRAND-CAST-OWNERSHIP — o detector, sobre fixtures', () => {
  const fixtures = scanFixtures();

  it('todo fixture é aberto pelo linter', () => {
    assert.deepEqual(fixtures.unparsed, []);
  });

  it('o mapa de brands tem Brand<…> e interseção com marcador readonly __, e um nome declarado em dois arquivos fica com os dois', () => {
    assert.deepEqual(
      [...fixtures.owners.keys()].sort().map((name) => [name, ownersOf(fixtures.owners, name)]),
      [
        ['Cpf', ['auth/cpf.ts', 'kernel/cpf.ts']],
        ['Money', ['kernel/money.ts']],
        ['NonZeroMoney', ['kernel/non-zero.ts']],
      ],
    );
  });

  for (const f of CAST_FIXTURES) {
    it(`${f.file}: ${f.expected.length === 0 ? 'nenhum achado' : f.expected.join(', ')}`, () => {
      const got = fixtures.foreign.filter((c) => c.startsWith(`${f.file}:`));
      assert.deepEqual(got, f.expected);
    });
  }

  it('contraprova: os casts no arquivo dono são vistos pelo detector e permitidos', () => {
    assert.deepEqual(fixtures.own, [
      'kernel/money.ts:3',
      'kernel/non-zero.ts:3',
      'kernel/cpf.ts:3',
      'auth/cpf.ts:3',
    ]);
  });
});

describe('BRAND-CAST-OWNERSHIP — cast para tipo brandado só no arquivo que declara o tipo', () => {
  const files = trackedSrc();
  const src = scan(PROJECT_ROOT, files);

  it('o git devolve .ts de src/ e o linter abre todos', () => {
    assert.ok(files.length > 0, 'git ls-files não devolveu .ts algum em src/');
    assert.deepEqual(src.unparsed, []);
  });

  it('o mapa de brands de src/ acha Money, NonZeroMoney e PlainDate nos arquivos do kernel', () => {
    assert.deepEqual(
      [
        ownersOf(src.owners, 'Money'),
        ownersOf(src.owners, 'NonZeroMoney'),
        ownersOf(src.owners, 'PlainDate'),
      ],
      [
        ['src/shared/kernel/money.ts'],
        ['src/shared/kernel/non-zero-money.ts'],
        ['src/shared/kernel/plain-date.ts'],
      ],
    );
  });

  it('os casts para tipo brandado fora do arquivo dono em src/ são exatamente os de KNOWN_FOREIGN_CASTS', () => {
    assert.deepEqual(
      sortedEntries(countByFileAndBrand(src.foreign)),
      sortedEntries(KNOWN_FOREIGN_CASTS),
      `Tipo brandado forjado por cast fora do arquivo dono — use o smart constructor:\n${src.foreign.join('\n')}`,
    );
  });

  it('nenhum tipo brandado de src/shared/kernel/ aparece em KNOWN_FOREIGN_CASTS', () => {
    const kernelBrands = [...src.owners]
      .filter(([, declaring]) => [...declaring].some((f) => f.startsWith('src/shared/kernel/')))
      .map(([name]) => name);
    const kernelEntries = [...KNOWN_FOREIGN_CASTS.keys()].filter((k) =>
      kernelBrands.some((b) => k.endsWith(` (${b})`)),
    );
    assert.ok(kernelBrands.includes('NonZeroMoney'));
    assert.deepEqual(kernelEntries, []);
  });

  it('contraprova da lista: um cast novo para NonZeroMoney fora do dono muda a contagem e reprova', () => {
    const extra = [...src.foreign, 'src/modules/x/y.ts:1 (NonZeroMoney)'];
    assert.notDeepEqual(
      sortedEntries(countByFileAndBrand(extra)),
      sortedEntries(KNOWN_FOREIGN_CASTS),
    );
  });

  it('contraprova: os casts do construtor em money.ts, non-zero-money.ts e auth/domain/identity/cpf.ts são vistos e permitidos', () => {
    const owned = (prefix: string): boolean => src.own.some((c) => c.startsWith(`${prefix}:`));
    assert.deepEqual(
      [
        owned('src/shared/kernel/money.ts'),
        owned('src/shared/kernel/non-zero-money.ts'),
        owned('src/modules/auth/domain/identity/cpf.ts'),
      ],
      [true, true, true],
    );
  });
});
