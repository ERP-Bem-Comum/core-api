import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const __dirname = import.meta.dirname;
const repoRoot = resolve(__dirname, '..', '..');

const WATCHED_FILES: readonly string[] = [
  'src/modules/contracts/application/use-cases/homologate-amendment.ts',
];

const FORBIDDEN_PATTERN =
  /default\s*:\s*\{\s*const\s+_exhaustive\s*:\s*never[^}]*throw\s+new\s+Error/s;

describe('regression: no throw new Error in exhaustive default', () => {
  for (const rel of WATCHED_FILES) {
    it(`${rel} não contém o padrão proibido`, async () => {
      const abs = resolve(repoRoot, rel);

      const content = await readFile(abs, 'utf8');
      const match = FORBIDDEN_PATTERN.exec(content);

      assert.equal(
        match,
        null,
        `Forma proibida encontrada em ${rel}.\n` +
          `Trecho:\n${match?.[0] ?? '(none)'}\n\n` +
          `Substituir por:\n` +
          `  default: { const _exhaustive: never = x; return _exhaustive; }\n` +
          `Razão: entrevista 0001 Bloco C DO §32 + DON'T §29 + CLAUDE.md raiz Anti-padrão #7.`,
      );
    });
  }
});
