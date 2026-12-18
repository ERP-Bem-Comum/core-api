import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { execFileSync, execFileSync as run } from 'node:child_process';

import YAML from 'yaml';

import { CATALOGUED_ENVS, envDoc } from '#src/deploy/env-catalog.ts';
import { WORKLOADS } from '#src/deploy/workloads.ts';

import { PROJECT_ROOT, readSource } from '../support/source-scan.ts';

const GENERATOR = 'scripts/deploy/generate-env-artifacts.ts';

/** Roda o gerador e devolve a saída combinada mais o código de saída. */
const runGenerator = (args: readonly string[]): { readonly out: string; readonly code: number } => {
  try {
    const out = run('node', [GENERATOR, ...args], {
      cwd: PROJECT_ROOT,
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { out, code: 0 };
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string };
    return { out: `${err.stdout ?? ''}${err.stderr ?? ''}`, code: err.status ?? 1 };
  }
};

describe('ENV-ARTIFACTS-GENERATED — o disco concorda com o gerador', () => {
  it('o `.env.example` e a doc no disco são idênticos ao gerado', () => {
    const { out, code } = runGenerator(['--check']);

    assert.equal(
      code,
      0,
      'Artefato derivado divergente do gerador. Estes arquivos NÃO se editam à mão — rode ' +
        `\`pnpm run env:generate\` e comite o resultado:\n${out}`,
    );
  });

  it('o gerador é versionado e roda (guarda contra gate que mede o vazio)', () => {
    const tracked = execFileSync('git', ['ls-files', GENERATOR], {
      cwd: PROJECT_ROOT,
      encoding: 'utf-8',
    }).trim();

    assert.equal(
      tracked,
      GENERATOR,
      `O gerador não está versionado neste caminho. Sem ele o \`--check\` do primeiro caso não ` +
        'tem o que comparar, e o gate passaria por ausência.',
    );
  });

  it('toda variável catalogada chega ao template, salvo as que nenhuma unidade compõe', () => {
    const template = readSource('.env.example');

    const missing = CATALOGUED_ENVS.filter(
      (name) =>
        envDoc(name)?.notComposed === undefined &&
        !new RegExp(`^#?\\s*${name}=`, 'm').test(template),
    ).sort();

    assert.deepEqual(
      missing,
      [],
      'Variável catalogada que não chegou ao `.env.example`. Este caso mede o ARTEFATO, não a ' +
        'definição de categoria — porque foi exatamente a divergência entre as duas que fez ' +
        '`EMAIL_FROM` e irmãos desaparecerem do template na primeira versão do gerador: a ' +
        'varredura do gate contava as `constraints` e a do gerador não. Medir o efeito é imune a ' +
        `isso:\n${missing.join('\n')}`,
    );
  });

  it('o contrato YAML traz cada variável de cada unidade com a exigência e os valores aceitos', () => {
    const contract = YAML.parse(
      readSource('handbook/infrastructure/environment-contract.yaml'),
    ) as {
      units: {
        name: string;
        variables: { name: string; requirement: string; allowedValues?: string[] }[];
      }[];
    };
    const gaps: string[] = [];
    for (const w of WORKLOADS) {
      const unit = contract.units.find((u) => u.name === w.name);
      if (unit === undefined) {
        gaps.push(`${w.name}: unidade ausente`);
        continue;
      }
      const expected = [
        ...w.env.map((name) => ({ name, requirement: 'required' })),
        ...w.envProductionOnly.map((name) => ({ name, requirement: 'required-in-production' })),
        ...w.envWithDefault.map((name) => ({ name, requirement: 'optional' })),
      ];
      for (const { name, requirement } of expected) {
        const found = unit.variables.find((v) => v.name === name);
        if (found?.requirement !== requirement)
          gaps.push(`${w.name}: ${name} deveria ser ${requirement}`);
        const allowed = envDoc(name)?.allowedValues;
        if (
          allowed !== undefined &&
          JSON.stringify(found?.allowedValues) !== JSON.stringify(allowed)
        )
          gaps.push(`${w.name}: ${name} sem os valores aceitos do catálogo`);
      }
    }
    assert.deepEqual(gaps, [], `Contrato de ambiente divergente do manifesto:\n${gaps.join('\n')}`);
  });

  it('o `--check` sabe reprovar (contraprova invertida, em diretório vazio)', () => {
    const { code } = runGenerator(['--check', '--out-dir', '.tmp/env-check-contraprova']);

    assert.equal(
      code,
      1,
      'O `--check` aprovou um diretório que não tem os artefatos. Se ele não reprova o ausente, ' +
        'o primeiro caso é indistinguível de um gate que não mede nada — é a fenda que o ' +
        'ADR-0073 documenta no gate da versão do Node.',
    );
  });
});
