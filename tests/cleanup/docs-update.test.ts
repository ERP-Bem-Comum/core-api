import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const HERE = import.meta.dirname;
const PROJECT_ROOT = resolve(HERE, '..', '..');

const read = (relPath: string): string => readFileSync(join(PROJECT_ROOT, relPath), 'utf-8');

describe('CTR-DOCS-UPDATE — CA-1..4: CLAUDE.md (doc canônica)', () => {
  const canonicalDoc = (): string => read('CLAUDE.md');

  it('CA-1: CLAUDE.md sem strings operacionais SQLite (flags CLI, scripts, paths)', () => {
    const content = canonicalDoc();
    const offenders: string[] = [];

    if (content.includes('--driver sqlite')) offenders.push('--driver sqlite');
    if (content.includes('--in-memory')) offenders.push('--in-memory');
    if (content.includes('db:generate:sqlite')) offenders.push('db:generate:sqlite');
    if (content.includes('db:generate:mysql'))
      offenders.push('db:generate:mysql (sufixo desnecessário agora)');
    if (content.includes('schemas/sqlite.ts')) offenders.push('schemas/sqlite.ts');
    if (content.includes('drivers/sqlite.ts')) offenders.push('drivers/sqlite.ts');
    if (content.includes('drivers/sqlite-driver.ts')) offenders.push('drivers/sqlite-driver.ts');

    assert.equal(offenders.length, 0, `CLAUDE.md ainda menciona: ${offenders.join(', ')}`);
  });

  it('CA-2: a decisão MySQL-único está registrada e vigente (ADR-0020 Accepted)', () => {
    const adr = read('handbook/architecture/adr/0020-mysql-only-supersedes-dual-dialect.md');
    assert.match(adr, /\*\*Status:\*\*\s*Accepted/i, 'ADR-0020 deixou de estar Accepted');
  });

  it('CA-3: o manifesto declara mysql2 e não declara better-sqlite3', () => {
    const pkg = read('package.json');
    assert.match(pkg, /"mysql2"\s*:/, 'package.json não declara mysql2');
    assert.doesNotMatch(pkg, /"better-sqlite3"\s*:/, 'package.json ainda declara better-sqlite3');
  });

  it('CA-4: CLAUDE.md topologia por driver lista só memory e mysql', () => {
    const content = canonicalDoc();
    assert.doesNotMatch(
      content,
      /\|\s*`sqlite`\s*\|/,
      'tabela de topologia ainda lista driver sqlite como vigente',
    );
  });
});

describe('CTR-DOCS-UPDATE — CA-5..6: handbook', () => {
  it('CA-5a: a supersessão ADR-0018 → ADR-0020 está declarada nos dois ADRs', () => {
    const superseded = read('handbook/architecture/adr/0018-persistence-dual-dialect-drizzle.md');
    assert.match(
      superseded,
      /\*\*Status:\*\*\s*Superseded by \[ADR-0020\]/i,
      'ADR-0018 não declara mais que foi superseded pelo ADR-0020',
    );
    const superseding = read(
      'handbook/architecture/adr/0020-mysql-only-supersedes-dual-dialect.md',
    );
    assert.match(
      superseding,
      /\*\*Supersedes:\*\*\s*\[ADR-0018\]/i,
      'ADR-0020 não declara mais que supersede o ADR-0018',
    );
  });

  it('CA-5b: a estratégia de persistência não descreve SQLite como caminho ativo', () => {
    const content = read('handbook/architecture/06-persistence-strategy.md');
    assert.doesNotMatch(
      content,
      /better-sqlite3.*:memory:/,
      'ainda menciona better-sqlite3 :memory: como caminho ativo',
    );
    assert.doesNotMatch(
      content,
      /--driver sqlite/,
      'ainda menciona --driver sqlite como caminho ativo',
    );
  });

  it('CA-6: handbook/architecture/README.md descrição da seção 06 atualizada (sem Dual-dialect)', () => {
    const content = read('handbook/architecture/README.md');
    assert.doesNotMatch(
      content,
      /Dual-dialect.*MySQL.*SQLite/,
      'índice ainda descreve seção 06 como Dual-dialect',
    );
  });
});

describe('CTR-DOCS-UPDATE — CA-7..10: SKILLs', () => {
  it('CA-7: database-engineer SKILL — refs operacionais atualizadas', () => {
    const content = read('.claude/skills/database-engineer/SKILL.md');
    assert.doesNotMatch(content, /db:generate:sqlite/, 'menciona db:generate:sqlite');
    assert.doesNotMatch(
      content,
      /schemas\/sqlite\.ts.*Comando/,
      'cita schemas/sqlite.ts em contexto operacional ("Comando:")',
    );
    assert.doesNotMatch(
      content,
      /\| \*\*Dual-dialect/,
      'tabela "Decisões adotadas" ainda lista Dual-dialect como vigente',
    );
  });

  it('CA-9: tdd-strategist + tdd-tutor — sem refs a tests SQLite deletados', () => {
    const strategist = read('.claude/skills/tdd-strategist/SKILL.md');
    const tutor = read('.claude/skills/tdd-tutor/SKILL.md');

    for (const [name, content] of [
      ['tdd-strategist', strategist],
      ['tdd-tutor', tutor],
    ] as const) {
      assert.doesNotMatch(
        content,
        /contracts\.cli\.sqlite\.test\.ts/,
        `${name}: ainda referencia contracts.cli.sqlite.test.ts (deletado em #5)`,
      );
      assert.doesNotMatch(
        content,
        /drizzle-sqlite\.test\.ts/,
        `${name}: ainda referencia drizzle-sqlite.test.ts (deletado em #5)`,
      );
    }
  });

  it('CA-10: database-tutor + ports-and-adapters + clean-code-theorist — refs operacionais atualizadas', () => {
    const tutor = read('.claude/skills/database-tutor/SKILL.md');
    const ports = read('.claude/skills/ports-and-adapters/SKILL.md');
    const theorist = read('.claude/skills/clean-code-theorist/SKILL.md');

    assert.doesNotMatch(
      tutor,
      /SQLite \(dev\/CI\) \+ MySQL \(prod\) com schemas espelhados/,
      'database-tutor ainda descreve dual-dialect como vigente',
    );

    assert.doesNotMatch(
      ports,
      /\*\*Persistência dual-dialect\*\*/,
      'ports-and-adapters ainda lista Persistência dual-dialect como adotado',
    );

    assert.doesNotMatch(
      theorist,
      /Mappers SQLite e MySQL \*\*propositalmente duplicados\*\*/,
      'clean-code-theorist apresenta duplicação SQLite+MySQL no presente — fato deixou de ser verdade após #5',
    );
  });
});

describe('CTR-DOCS-UPDATE — CA-11: sanidade', () => {
  it('CA-11: docs-update.test.ts compila e existe (sanidade pro W3)', () => {
    assert.ok(true);
  });
});
