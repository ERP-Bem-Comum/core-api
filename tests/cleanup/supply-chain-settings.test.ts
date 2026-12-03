import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readSource } from '../support/source-scan.ts';

/** As quatro settings e o valor exato exigido pelo ADR-0029. */
const REQUIRED_SETTINGS: readonly (readonly [string, string])[] = [
  ['minimumReleaseAge', '1440'],
  ['minimumReleaseAgeStrict', 'true'],
  ['trustPolicy', 'no-downgrade'],
  ['blockExoticSubdeps', 'true'],
];

const workspace = (): string => readSource('pnpm-workspace.yaml');

describe('SUPPLY-CHAIN — as 4 settings de quarentena estão presentes e com o valor certo', () => {
  for (const [key, value] of REQUIRED_SETTINGS) {
    it(`${key}: ${value}`, () => {
      const line = workspace()
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.startsWith(`${key}:`));
      assert.notEqual(
        line,
        undefined,
        `${key} sumiu de pnpm-workspace.yaml — remover qualquer uma das quatro reabre o vetor do ` +
          'incidente do axios (ADR-0011/ADR-0029)',
      );
      assert.equal(
        line,
        `${key}: ${value}`,
        `${key} mudou de valor. Se uma dep recente travar o install, a saída é ` +
          '`minimumReleaseAgeExclude` por pacote — nunca afrouxar a setting.',
      );
    });
  }
});

describe('SUPPLY-CHAIN — a versão do pnpm é a mesma nos três lugares', () => {
  it('packageManager, engines.pnpm e ENV PNPM_VERSION concordam', () => {
    const pkg = JSON.parse(readSource('package.json')) as {
      packageManager?: string;
      engines?: { pnpm?: string };
    };
    const declared = /pnpm@(\d+\.\d+\.\d+)/.exec(pkg.packageManager ?? '')?.[1];
    const dockerfile = /ENV PNPM_VERSION=(\d+\.\d+\.\d+)/.exec(readSource('Dockerfile'))?.[1];
    const major = declared?.split('.')[0];

    assert.ok(declared !== undefined, 'packageManager não declara versão de pnpm');
    assert.equal(
      dockerfile,
      declared,
      `Dockerfile instala pnpm ${String(dockerfile)} e o repo declara ${declared} — a ` +
        'imagem resolveria dependências com um resolvedor diferente do testado',
    );
    assert.match(
      pkg.engines?.pnpm ?? '',
      new RegExp(`>=${String(major)}\\.`),
      `engines.pnpm não cobre o major ${String(major)} declarado em packageManager`,
    );
  });

  it('a tag da imagem ghcr.io/pnpm/pnpm é a mesma do ENV PNPM_VERSION', () => {
    const source = readSource('Dockerfile');
    const env = /ENV PNPM_VERSION=(\d+\.\d+\.\d+)/.exec(source)?.[1];
    const image = /FROM ghcr\.io\/pnpm\/pnpm:(\d+\.\d+\.\d+)@sha256:/.exec(source)?.[1];

    assert.ok(
      image !== undefined,
      'Dockerfile não tem o stage FROM ghcr.io/pnpm/pnpm:<versão>@sha256',
    );
    assert.equal(
      image,
      env,
      `o stage pnpm copia a imagem ${image} e o ENV PNPM_VERSION exige ${String(env)} — ` +
        'o build da imagem falharia no `pnpm --version`, longe do bump',
    );
  });
});
