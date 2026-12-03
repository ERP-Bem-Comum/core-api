import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { readSource } from '../support/source-scan.ts';

const RANGE_PREFIX = /^[\^~]/;

type Manifest = Readonly<{
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}>;

const manifest = (): Manifest => JSON.parse(readSource('package.json')) as Manifest;

describe('PRODUCTION-DEPS — o que roda em produção tem versão exata', () => {
  it('nenhuma entrada de dependencies usa ^ ou ~', () => {
    const offenders = Object.entries(manifest().dependencies ?? {})
      .filter(([, version]) => RANGE_PREFIX.test(version))
      .map(([name, version]) => `${name}@${version}`)
      .sort();
    assert.deepEqual(
      offenders,
      [],
      'Dependência de produção com faixa de versão — a resolução escolheria sozinha uma versão ' +
        'não revisada assim que ela passasse da quarentena de 24h (ADR-0011 §3):\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura enxerga o manifesto (guarda contra verde por vacuidade)', () => {
    const total = Object.keys(manifest().dependencies ?? {}).length;
    assert.ok(total > 10, `esperado 10+ dependências de produção, encontrado ${total}`);
  });

  it('devDependencies NÃO é cobrada — a regra é sobre o que vai para a imagem', () => {
    const devRanges = Object.values(manifest().devDependencies ?? {}).filter((v) =>
      RANGE_PREFIX.test(v),
    );
    assert.ok(
      devRanges.length > 0,
      'nenhuma devDependency usa range — se isso foi deliberado, atualize esta asserção e a rule',
    );
  });
});
