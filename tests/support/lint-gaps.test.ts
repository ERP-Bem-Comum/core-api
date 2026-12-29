import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GAP_FIXTURES, expectedLines } from './lint-gaps.fixtures.ts';
import { findGaps } from './lint-gaps.ts';
import type { GapFinding } from './lint-gaps.ts';

const RULES = ['no-class', 'member-ordering', 'naming-convention'] as const;

const scanFixtures = (): readonly GapFinding[] => {
  const dir = mkdtempSync(join(tmpdir(), 'lint-gaps-'));
  try {
    for (const f of GAP_FIXTURES) writeFileSync(join(dir, f.file), `${f.code}\n`);
    const files = GAP_FIXTURES.map((f) => f.file);
    return RULES.flatMap((rule) => findGaps(dir, files, rule));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('LINT-GAPS — as regras do .oxlintrc.json acusam exatamente as linhas marcadas', () => {
  const found = scanFixtures();

  for (const fixture of GAP_FIXTURES) {
    for (const rule of RULES) {
      it(`${fixture.file} · ${rule}`, () => {
        const lines = found
          .filter((f) => f.file === fixture.file && f.rule === rule)
          .map((f) => f.line);
        assert.deepEqual(
          [...new Set(lines)].sort((a, b) => a - b),
          [...expectedLines(fixture.code, rule)],
        );
      });
    }
  }

  it('há caso positivo para cada regra (guarda contra fixture que não testa nada)', () => {
    for (const rule of RULES) {
      const total = GAP_FIXTURES.reduce((n, f) => n + expectedLines(f.code, rule).length, 0);
      assert.ok(total >= 2, `${rule}: só ${String(total)} linha(s) marcada(s)`);
    }
  });
});
