import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  CAPABILITY_ADAPTERS,
  adapterOwning,
  adaptersFor,
} from '#src/deploy/capability-adapters.ts';
import { CATALOGUED_ENVS, envDoc, type EnvDoc } from '#src/deploy/env-catalog.ts';
import { WORKLOADS, type Capability, type Workload } from '#src/deploy/workloads.ts';
import YAML from 'yaml';

const ROOT = resolve(import.meta.dirname, '..', '..');

const ENV_EXAMPLE = '.env.example';
const DOC = 'handbook/infrastructure/14-environment-variables.md';
const CONTRACT = 'handbook/infrastructure/environment-contract.yaml';

type Category = 'required' | 'withDefault' | 'productionOnly' | 'constraintOnly' | 'adapter';

/** A entrada do catálogo. */
const docOf = (name: string): EnvDoc => {
  const found = envDoc(name);
  if (found === undefined) throw new Error(`variável sem entrada no catálogo: ${name}`);
  return found;
};

/** A variável aparece nesta lista do manifesto? */
const inList = (list: readonly string[], name: string): boolean => list.some((e) => e === name);

/**
 * Em que categoria a variável cai, pela lista mais exigente em que aparece.
 *
 */
const categoryOf = (name: string): Category | undefined => {
  if (adapterOwning(name) !== undefined) return 'adapter';
  if (WORKLOADS.some((w) => inList(w.env, name))) return 'required';
  if (WORKLOADS.some((w) => inList(w.envProductionOnly, name))) return 'productionOnly';
  if (WORKLOADS.some((w) => inList(w.envWithDefault, name))) return 'withDefault';
  if (WORKLOADS.some((w) => w.constraints.some((c) => c.envs.some((e) => e === name))))
    return 'constraintOnly';
  return undefined;
};

/** Unidades que citam a variável, com `*` nas que o manifesto declara sem provisionar. */
const unitsOf = (name: string): readonly string[] =>
  WORKLOADS.filter(
    (w) =>
      inList(w.env, name) ||
      inList(w.envWithDefault, name) ||
      inList(w.envProductionOnly, name) ||
      w.constraints.some((c) => inList(c.envs, name)),
  ).map((w) => `${w.name}${w.provisioning === 'declared-only' ? '*' : ''}`);

const byCategory = (cat: Category): readonly string[] =>
  CATALOGUED_ENVS.filter((n) => categoryOf(n) === cat);

/** Quebra a descrição em linhas de comentário de até ~96 colunas. */
const asComment = (text: string, prefix = '# '): string => {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (current.length + w.length + 1 > 96) {
      lines.push(current);
      current = w;
    } else {
      current = current === '' ? w : `${current} ${w}`;
    }
  }
  if (current !== '') lines.push(current);
  return lines.map((l) => `${prefix}${l}`).join('\n');
};

/**
 * As variáveis de adapter, agrupadas por adapter e por capacidade.
 *
 */
const adapterSections = (): readonly string[] => {
  const out: string[] = [];
  const capabilities = [...new Set(CAPABILITY_ADAPTERS.map((a) => a.capability))];
  for (const cap of capabilities) {
    const adapters = adaptersFor(cap);
    const selectable = adapters.filter((a) => a.selectedBy !== undefined);
    const title = `CAPACIDADE \`${cap}\` — ESCOLHA UM ADAPTER`;
    out.push(`# ─── ${title} ${'─'.repeat(Math.max(0, 72 - title.length))}`, '');

    if (selectable.length > 0) {
      const sel = selectable[0]?.selectedBy;
      if (sel !== undefined) {
        out.push(
          asComment(
            `A escolha é \`${sel.env}\`. Só o bloco do adapter escolhido é exigido; os demais são ignorados — o código avalia um ramo só.`,
          ),
          '',
        );
      }
    }

    for (const a of adapters) {
      const how =
        a.selectedBy === undefined
          ? 'adapter sem seletor'
          : `quando ${a.selectedBy.env}=${a.selectedBy.value}`;
      out.push(`# ▸ ${a.name} — ${how}`);
      out.push(`#   validado em: src/${a.validatedBy}`);
      if (a.notComposed !== undefined)
        out.push(asComment(`NÃO COMPOSTO: ${a.notComposed}`, '#   '));
      if (a.env.length + a.envWithDefault.length === 0) {
        out.push('#   (não exige variável nenhuma)', '');
        continue;
      }
      out.push('');
      for (const name of [...a.env, ...a.envWithDefault]) {
        const d = docOf(name);
        const required = a.env.includes(name);
        out.push(asComment(d.description));
        out.push(`# lida em: src/${d.readBy}`);
        if (d.defaultValue !== undefined) out.push(`# default no código: ${d.defaultValue}`);
        const active = a.notComposed === undefined && a.name === adapters[0]?.name;
        out.push(`${active ? '' : '# '}${name}=${d.example}`);
        if (!required) out.push('#   (tem default; declarar é opcional)');
        out.push('');
      }
    }
  }
  return out;
};

const envExampleContent = (): string => {
  const out: string[] = [
    '# ============================================================================',
    '# ARQUIVO GERADO — não editar à mão.',
    '#',
    '# Fonte: src/deploy/env-catalog.ts + src/deploy/workloads.ts',
    '# Regenerar: pnpm run env:generate',
    '# Conferido por: tests/cleanup/env-artifacts-generated.test.ts',
    '#',
    '# Toda variável lida é obrigatória em TODO ambiente (ADR-0068): ausente, o processo não sobe',
    '# e diz qual campo falta. Os valores abaixo são de DESENVOLVIMENTO — nunca credencial nem',
    '# dado real, porque este arquivo é versionado e os repositórios são públicos.',
    '# ============================================================================',
    '',
  ];

  const section = (title: string, names: readonly string[], commentOut: boolean): void => {
    if (names.length === 0) return;
    out.push(`# ─── ${title} ${'─'.repeat(Math.max(0, 72 - title.length))}`, '');
    for (const name of names) {
      const d = docOf(name);
      out.push(asComment(d.description));
      out.push(`# lida em: src/${d.readBy}`);
      if (d.allowedValues !== undefined)
        out.push(`# valores aceitos: ${d.allowedValues.join(' | ')}`);
      if (d.defaultValue !== undefined) out.push(`# default no código: ${d.defaultValue}`);
      if (d.inlinePerProcess !== undefined) {
        out.push(asComment(`NÃO declare aqui — ${d.inlinePerProcess}`));
        out.push(`# ${name}=${d.example}`, '');
        continue;
      }
      out.push(`${commentOut ? '# ' : ''}${name}=${d.example}`, '');
    }
  };

  section('OBRIGATÓRIAS — sem estas o processo NÃO sobe', byCategory('required'), false);
  section(
    'EXIGIDAS POR RELAÇÃO — ver o bloco de relações no fim',
    byCategory('constraintOnly'),
    false,
  );
  section('COM DEFAULT NO CÓDIGO — ausência não derruba o boot', byCategory('withDefault'), false);
  section(
    'OBRIGATÓRIAS SÓ EM PRODUÇÃO — exigidas sob NODE_ENV=production',
    byCategory('productionOnly'),
    true,
  );
  out.push(...adapterSections());

  const constraints = WORKLOADS.flatMap((w) => w.constraints.map((c) => ({ unit: w.name, ...c })));
  if (constraints.length > 0) {
    out.push(
      `# ─── RELAÇÕES ENTRE VARIÁVEIS ${'─'.repeat(45)}`,
      '#',
      '# As listas acima não expressam estas regras:',
      '',
    );
    for (const c of constraints) {
      out.push(`# [${c.rule}] ${c.envs.join(' + ')}`);
      out.push(asComment(`${c.because} (unidade: ${c.unit})`, '#   '));
      out.push('');
    }
  }

  return `${out.join('\n').trimEnd()}\n`;
};

const docContent = (): string => {
  const out: string[] = [
    '[← Voltar para Infraestrutura](./README.md)',
    '',
    '# 🔑 Variáveis de ambiente — catálogo completo',
    '',
    '> **ARQUIVO GERADO** — não editar à mão. Fonte: [`src/deploy/env-catalog.ts`](../../src/deploy/env-catalog.ts)',
    '> + [`src/deploy/workloads.ts`](../../src/deploy/workloads.ts). Regenerar com `pnpm run env:generate`;',
    '> a concordância é cobrada por `tests/cleanup/env-artifacts-generated.test.ts`.',
    '',
    'Toda variável lida é obrigatória em **todo** ambiente ([ADR-0068](../architecture/adr/0068-env-fail-fast-every-environment.md)):',
    'ausente, o processo não sobe e diz qual campo falta. Degradar esconderia erro de configuração de',
    'quem tem a mão nele — as variáveis de homologação e produção são postas à mão na console da AWS.',
    '',
    'Para secrets (rotação, Secrets Manager, menor privilégio), ver [`03-secrets-catalog.md`](./03-secrets-catalog.md).',
    'Este documento responde outra pergunta: **o que cada variável faz e onde ela entra.**',
    '',
    '## Resumo',
    '',
    '| Categoria | Quantas | O que significa |',
    '| :--- | ---: | :--- |',
    `| **Obrigatória** | ${byCategory('required').length} | ausente, o processo não sobe |`,
    `| Exigida por relação | ${byCategory('constraintOnly').length} | nenhuma lista a exige sozinha; a regra está nas relações |`,
    `| Com default no código | ${byCategory('withDefault').length} | tem substituto; ausência não derruba |`,
    `| Só em produção | ${byCategory('productionOnly').length} | exigida sob \`NODE_ENV=production\` |`,
    `| Sem unidade que a declare | ${CATALOGUED_ENVS.filter((n) => categoryOf(n) === undefined).length} | existe código que a lê, fora do caminho de boot |`,
    `| **Total catalogado** | **${CATALOGUED_ENVS.length}** | |`,
    '',
    `Unidades de deploy declaradas: **${WORKLOADS.length}**. O sufixo \`*\` numa unidade significa`,
    '`provisioning: declared-only` — o repositório sabe executá-la e ninguém a provisionou.',
    '',
  ];

  const table = (title: string, names: readonly string[], note: string): void => {
    if (names.length === 0) return;
    out.push(`## ${title}`, '', note, '');
    out.push('| Variável | Exemplo | Lida em | Unidades |', '| :--- | :--- | :--- | :--- |');
    for (const name of names) {
      const d = docOf(name);
      const ex = d.example === '' ? '_(vazio)_' : `\`${d.example}\``;
      const units = unitsOf(name);
      const unitList = units.length === 0 ? '—' : units.join(', ');
      out.push(`| **\`${name}\`** | ${ex} | \`${d.readBy}\` | ${unitList} |`);
    }
    out.push('');
    for (const name of names) {
      const d = docOf(name);
      out.push(`**\`${name}\`** — ${d.description}`);
      if (d.allowedValues !== undefined)
        out.push(`<br>Valores aceitos: ${d.allowedValues.map((v) => `\`${v}\``).join(', ')}.`);
      if (d.defaultValue !== undefined) out.push(`<br>Default no código: \`${d.defaultValue}\`.`);
      if (d.inlinePerProcess !== undefined)
        out.push(`<br>⚠️ Não vai no \`.env\`: ${d.inlinePerProcess}`);
      if (d.notComposed !== undefined)
        out.push(`<br>⚠️ Nenhuma unidade a declara: ${d.notComposed}`);
      out.push('');
    }
  };

  table(
    'Obrigatórias',
    byCategory('required'),
    'Ausente, o processo **não sobe**. É a política de fail-fast do ADR-0068.',
  );
  table(
    'Exigidas por relação',
    byCategory('constraintOnly'),
    'Nenhuma das três listas as exige sozinha — a obrigação está na relação entre elas, descrita na seção "Relações entre variáveis".',
  );
  table(
    'Com default no código',
    byCategory('withDefault'),
    'Têm substituto no código; declarar é opcional, e o valor do exemplo é o que faz sentido em desenvolvimento.',
  );
  table(
    'Obrigatórias só em produção',
    byCategory('productionOnly'),
    'Exigidas apenas sob `NODE_ENV=production`. Em desenvolvimento o boot não cai sem elas.',
  );
  table(
    'Sem unidade que a declare',
    CATALOGUED_ENVS.filter((n) => categoryOf(n) === undefined),
    'Existe código que as lê, e esse código não está no caminho de boot de unidade alguma. Ficam aqui para a lacuna permanecer visível.',
  );

  out.push(
    '## Por adapter de capacidade',
    '',
    'A unidade declara que precisa de uma **capacidade** (`requires: [{ kind: … }]`), nunca de um',
    'fornecedor. Quem a atende é um adapter, e as variáveis são **dele** — exigidas só quando ele é',
    'o escolhido. Entre os adapters de uma mesma capacidade, o código avalia **um ramo só**.',
    '',
    'Declaração em [`src/deploy/capability-adapters.ts`](../../src/deploy/capability-adapters.ts).',
    '',
  );
  for (const cap of [...new Set(CAPABILITY_ADAPTERS.map((a) => a.capability))]) {
    out.push(`### Capacidade \`${cap}\``, '');
    for (const a of adaptersFor(cap)) {
      const how =
        a.selectedBy === undefined
          ? '**sem seletor** — não há variável que o escolha'
          : `selecionado por \`${a.selectedBy.env}=${a.selectedBy.value}\``;
      out.push(`**\`${a.name}\`** — ${how}. Validado em \`${a.validatedBy}\`.`);
      if (a.notComposed !== undefined) out.push(`<br>⚠️ **Não composto:** ${a.notComposed}`);
      out.push('');
      if (a.env.length + a.envWithDefault.length === 0) {
        out.push('Não exige variável nenhuma.', '');
        continue;
      }
      out.push('| Variável | Exigência | Exemplo |', '| :--- | :--- | :--- |');
      for (const name of [...a.env, ...a.envWithDefault]) {
        const d = docOf(name);
        const ex = d.example === '' ? '_(vazio)_' : `\`${d.example}\``;
        const req = a.env.includes(name) ? '**obrigatória, não-vazia**' : 'tem default';
        out.push(`| \`${name}\` | ${req} | ${ex} |`);
      }
      out.push('');
      for (const name of [...a.env, ...a.envWithDefault]) {
        out.push(`**\`${name}\`** — ${docOf(name).description}`, '');
      }
    }
  }

  const constraints = WORKLOADS.flatMap((w) => w.constraints.map((c) => ({ unit: w.name, ...c })));
  if (constraints.length > 0) {
    out.push('## Relações entre variáveis', '', 'O que as listas por categoria não expressam.', '');
    out.push('| Regra | Variáveis | Por quê | Unidade |', '| :--- | :--- | :--- | :--- |');
    for (const c of constraints) {
      out.push(
        `| \`${c.rule}\` | ${c.envs.map((e) => `\`${e}\``).join(' + ')} | ${c.because} | \`${c.unit}\` |`,
      );
    }
    out.push('');
  }

  return `${out.join('\n').trimEnd()}\n`;
};

type ContractRequirement = 'required' | 'required-in-production' | 'optional';

const contractVariable = (
  name: string,
  requirement: ContractRequirement,
): Record<string, unknown> => {
  const d = docOf(name);
  return {
    name,
    requirement,
    ...(d.allowedValues !== undefined ? { allowedValues: [...d.allowedValues] } : {}),
    ...(d.defaultValue !== undefined ? { default: d.defaultValue } : {}),
    example: d.example,
    readBy: `src/${d.readBy}`,
    description: d.description,
    ...(d.inlinePerProcess !== undefined ? { inlinePerProcess: d.inlinePerProcess } : {}),
  };
};

const contractCapability = (capability: Capability): Record<string, unknown> => ({
  kind: capability.kind,
  ...('version' in capability ? { version: capability.version } : {}),
  adapters: adaptersFor(capability.kind).map((a) => ({
    name: a.name,
    selectedBy: a.selectedBy === undefined ? null : `${a.selectedBy.env}=${a.selectedBy.value}`,
    ...(a.notComposed !== undefined ? { notComposed: a.notComposed } : {}),
    variables: [
      ...a.env.map((n) => contractVariable(n, 'required')),
      ...a.envWithDefault.map((n) => contractVariable(n, 'optional')),
    ],
  })),
});

const contractUnit = (w: Workload): Record<string, unknown> => ({
  name: w.name,
  kind: w.kind,
  provisioning: w.provisioning,
  ...(w.retired !== undefined ? { retired: w.retired } : {}),
  command: w.command.join(' '),
  dependsOn: [...w.dependsOn],
  variables: [
    ...w.env.map((n) => contractVariable(n, 'required')),
    ...w.envProductionOnly.map((n) => contractVariable(n, 'required-in-production')),
    ...w.envWithDefault.map((n) => contractVariable(n, 'optional')),
  ],
  constraints: w.constraints.map((c) => ({ rule: c.rule, envs: [...c.envs], because: c.because })),
  capabilities: w.requires.map(contractCapability),
});

const contractContent = (): string => {
  const doc = new YAML.Document({
    version: 1,
    requirements: {
      required: 'ausente ou vazia, o processo não sobe e diz qual variável falta (ADR-0068)',
      'required-in-production': 'exigida sob NODE_ENV=production; fora dela, ausência não derruba',
      optional: 'tem default no código; declarar é opcional',
    },
    units: WORKLOADS.map(contractUnit),
  });
  doc.commentBefore = [
    ' ARQUIVO GERADO — não editar à mão.',
    ' Contrato de ambiente de cada unidade de deploy, para a infraestrutura.',
    ' Fonte: src/deploy/env-catalog.ts + src/deploy/workloads.ts + src/deploy/capability-adapters.ts',
    ' Regenerar: pnpm run env:generate · Conferido por: tests/cleanup/env-artifacts-generated.test.ts',
    ' Os exemplos são de DESENVOLVIMENTO: nunca credencial nem dado real.',
  ].join('\n');
  return doc.toString({ lineWidth: 100 });
};

const ARTIFACTS: readonly { readonly path: string; readonly build: () => string }[] = [
  { path: ENV_EXAMPLE, build: envExampleContent },
  { path: DOC, build: docContent },
  { path: CONTRACT, build: contractContent },
];

const args = process.argv.slice(2);
const check = args.includes('--check');
const outDirFlag = args.indexOf('--out-dir');
const outDir = outDirFlag === -1 ? ROOT : resolve(ROOT, args[outDirFlag + 1] ?? '.');

/**
 * Com `--txt`, o template sai como `env-example.txt` em vez de `.env.example`.
 *
 */
const asTxt = args.includes('--txt');
const pathFor = (p: string): string => (asTxt && p === ENV_EXAMPLE ? 'env-example.txt' : p);

let diverged = 0;
for (const { path, build } of ARTIFACTS) {
  const expected = build();
  const target = join(outDir, pathFor(path));
  if (check) {
    const actual = existsSync(target) ? readFileSync(target, 'utf-8') : '';
    if (actual !== expected) {
      diverged += 1;
      console.error(`DIVERGENTE  ${path}`);
    } else {
      console.log(`ok          ${path}`);
    }
    continue;
  }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, expected, 'utf-8');
  console.log(`escrito     ${path}  (${expected.split('\n').length} linhas)`);
}

if (check && diverged > 0) {
  console.error(
    `\n${diverged} artefato(s) divergente(s). Rode \`pnpm run env:generate\` — estes arquivos são derivados.`,
  );
  process.exitCode = 1;
}
