---
paths:
  - 'tests/**/*.ts'
verify:
  - claim: 'bdd/ e reports/ não guardam teste executável — são documento e forense'
    glob: 'tests/{bdd,reports}/**/*.test.ts'
    expect: []
  - claim: 'a classificação de referência decide por "está no git", nunca por "existe no disco"'
    root: 'scripts/handbook'
    pattern: 'targetExists'
    expect: []
  - claim: 'quem resolve ausência deliberada consulta o .gitignore pelo git'
    root: 'scripts/handbook'
    pattern: 'check-ignore'
    expect: ['scripts/handbook/link-scan.ts']
---

Runner do gate: `bun test`, com os testes escritos em `node:test` (o Bun implementa o módulo). A integração (`test:integration:*`) ainda roda no Node, sem flag de type stripping (`tests/cleanup/node-flags-not-redundant.test.ts` impede a volta de flag redundante). **`--enable-source-maps` fica em todo ponto que invoca o Node**: sem ele, um erro dentro de dependência que publica source map aponta para o `.js` empacotado. O glob de descoberta é um só, `tests/**/*.test.ts`, e `tests/cleanup/test-discovery.test.ts` garante que nada de teste caia fora dele. O lint relaxado de `tests/` está no override de `tests/**/*.ts` do `.oxlintrc.json`; o casing de `tests/` fica fora do gate `tests/cleanup/lint-gaps.test.ts`.

## Quatro naturezas de arquivo, e só uma roda no gate

| Sufixo | Roda em `pnpm test`? | O que é |
| --- | --- | --- |
| `.test.ts` | **sim** | o teste |
| `.suite.ts` · `.contract.ts` | não, por desenho | suíte parametrizada: exporta `(makeImpl) => void`, que o adapter consome dentro do próprio `describe()` |
| `.e2e.pl` | **não** | smoke caixa-preta contra servidor real, em Perl e só HTTP, por `pnpm run test:e2e:*`; vive só em `tests/e2e/` |
| `.md` · `.feature` · `.log` | não | cenário BDD (prosa ou Gherkin) e artefato forense, em `tests/bdd/` e `tests/reports/`; o `.feature` espelha o caminho do código que especifica |

Um e2e escrito esperando que o gate o execute fica sem cobertura e sem aviso; `tests/cleanup/test-discovery.test.ts` exige que todo `.e2e.pl` seja rodado por um orquestrador.

**E2E não conhece a tecnologia.** O smoke fala HTTP e afirma só o que um cliente enxerga; subir banco, migrar e montar env é do orquestrador. A régua de qualidade é a taxa de detecção de falha: `scripts/quality/fault-inject.pl` injeta os defeitos de `tests/quality/faults-e2e.pl` e conta quantos a suíte pega ([`tests/quality/README.md`](../../tests/quality/README.md)).

## Onde o teste novo mora

A pergunta é o que ele testa:

- **um arquivo de `src/modules/`** → espelho em `tests/modules/` (`tests/modules/<m>/<caminho>.test.ts` ↔ `src/modules/<m>/<caminho>.ts`);
- **um arquivo de `src/shared/`** → `tests/shared/`, espelhando quando há caminho de origem (as primitivas são a exceção registrada em [`shared-primitives.md`](./shared-primitives.md));
- **uma propriedade do repositório inteiro** → `tests/cleanup/`;
- **o resto se organiza por natureza** (`infra/`, `scripts/`, `jobs/`, `workers/`, `regression/`, `support/`, …), não por caminho de origem. Forçar espelho onde não há arquivo de origem inventa hierarquia.

## Integração contra MySQL real: contrato de isolamento

Suítes de integração (`*.drizzle*.test.ts`, `*.integration.test.ts`) rodam no mesmo banco, arquivo a arquivo, com `--test-concurrency=1`, e o runner não recria o schema entre arquivos. O que torna cada arquivo independente de ordem:

- **Limpe na entrada, não na saída**, em `before`/`beforeEach`, das tabelas cujo espaço de chave o arquivo escreve. Quem só limpa em `after` fica à mercê da ordem.
- **Limpe por tabela, nunca por PK, quando há UNIQUE natural**: `await db.delete(t)`. A limpeza por PK não pega resíduo inserido com outro id que colide na UNIQUE de negócio (CNPJ, CPF, `code`, `legacy_id`).
- **Exceção: tabela com seed de migration se limpa pelos ids que o arquivo inseriu, nunca inteira** — o seed não volta, porque a migration já está aplicada, e o efeito aparece noutro arquivo, que lê o seed.
- **Não afrouxe o teste para passar.** Colisão de UNIQUE em setup é falha de isolamento. Duplicata intencional (teste de `integrity-violation`) é asserção legítima.
- **Upsert mascara colisão:** `ON DUPLICATE KEY UPDATE` colide na UNIQUE sem erro, vira UPDATE da linha antiga, e a falha só aparece adiante como `findById` devolvendo `null`. Chave composta por contador de processo é cobrada por `tests/cleanup/integration-rerun-safety.test.ts`, cuja allowlist fica vazia.

Duas provas, e uma não substitui a outra:

1. **Ordem invertida** acha dependência entre arquivos:

   ```bash
   sed -n '/^  partners: mysqlSuite(/,/^  ]),/p' scripts/ci/test-integration.ts \
     | grep -oE "'tests/[^']+'" | tr -d "'" \
     | awk '{a[NR]=$0} END{for(i=NR;i>0;i--) print a[i]}' \
     | xargs node --enable-source-maps --test --test-concurrency=1
   ```

2. **Duas vezes seguidas, sem recriar o banco**, acha dependência do arquivo com o próprio resíduo — as duas ordens partem de banco limpo e são cegas a isso.

Arquivo verde sozinho e vermelho na suíte não é flake: o run dentro da suíte mede o código mais o estado que os vizinhos deixam, e é esse o ambiente do CI.

## Gate estrutural pergunta ao git, não ao disco

Teste de `tests/cleanup/` que decide "este caminho existe" pergunta ao git: `git ls-files` para o versionado, `git check-ignore` para a ausência deliberada. `existsSync` responde diferente na máquina de quem escreve e no runner (ex.: `handbook/guidelines/` está no `.gitignore`).

- Padrão de diretório no `.gitignore` (`foo/`) só casa o caminho sem barra quando o diretório existe no disco: consulte as duas formas, `x` e `x/`.
- Uma chamada por varredura: `git check-ignore --stdin` em lote (referência: `ignoredPaths` em `scripts/handbook/link-scan.ts`).
- Reproduza o runner no teste: repositório temporário, padrão de diretório escrito, diretório não criado (`tests/scripts/link-scan.test.ts`).
- Teste que invoca `git` contra repositório de fixture passa `env: gitFixtureEnv()` (`tests/support/git-fixture.ts`): dentro do pre-commit, `GIT_DIR` vence o `cwd` (cobrado por `tests/cleanup/git-fixture-env-isolation.test.ts`).

Próximo teste do ciclo: [`tdd-strategist`](../skills/tdd-strategist/SKILL.md) · arquitetura da suíte: [`test-pyramid-engineer`](../skills/test-pyramid-engineer/SKILL.md).
