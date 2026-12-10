import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT, importSpecifiers, walkFiles } from '../support/source-scan.ts';

const MODULES_ROOT = join(PROJECT_ROOT, 'src', 'modules');

const CROSS_MODULE = /modules\/([a-z-]+)\/(.*)/;

const moduleNames = (): readonly string[] =>
  readdirSync(MODULES_ROOT)
    .filter((e) => statSync(join(MODULES_ROOT, e)).isDirectory())
    .sort();

const tsFilesOf = (moduleName: string): readonly string[] =>
  walkFiles(join(MODULES_ROOT, moduleName), { ext: '.ts' });

type Violation = Readonly<{ file: string; specifier: string }>;

const boundaryViolations = (): readonly Violation[] => {
  const mods = new Set(moduleNames());
  const out: Violation[] = [];
  for (const owner of mods) {
    for (const file of tsFilesOf(owner)) {
      for (const specifier of importSpecifiers(file)) {
        const hit = CROSS_MODULE.exec(specifier);
        if (hit === null) continue;
        const [, other, rest] = hit;
        if (other === undefined || rest === undefined) continue;
        if (other === owner || !mods.has(other)) continue;
        if (rest.startsWith('public-api')) continue;
        out.push({ file, specifier });
      }
    }
  }
  return out;
};

describe('MODULE-BOUNDARY — módulo só consome outro pela public-api (ADR-0006)', () => {
  it('nenhum import cross-módulo alcança domain/, application/, adapters/ ou worker/', () => {
    const violations = boundaryViolations();
    assert.deepEqual(
      violations.map((v) => `${v.file} → ${v.specifier}`),
      [],
      'Import cross-módulo furando a public-api — a promessa de extrair o módulo como serviço ' +
        'deixa de valer no momento em que o interior de um vira dependência do outro (ADR-0006)',
    );
  });

  it('a varredura enxerga os módulos e seus imports (guarda contra verde por vacuidade)', () => {
    const mods = moduleNames();
    assert.ok(mods.length >= 2, `esperado 2+ módulos em src/modules/, encontrado ${mods.length}`);
    const anyCrossModuleImport = mods.some((m) =>
      tsFilesOf(m).some((f) =>
        importSpecifiers(f).some((s) => /modules\/[a-z-]+\/public-api/.test(s)),
      ),
    );
    assert.ok(
      anyCrossModuleImport,
      'nenhum import por public-api encontrado — o parser provavelmente parou de casar',
    );
  });
});
