---
name: node-scripts
description: >
  Scripts Node em TypeScript do repositório (scripts/): filesystem com node:fs/promises, processo
  externo com execFile/spawn sem shell, erros traduzidos para Result e exit code. Use ao escrever ou
  revisar um script de manutenção, CI ou diagnóstico.
---

# Scripts Node do repositório

Cobre o `.ts` executável que vive em `scripts/` e é chamado por `package.json#scripts`, por CI ou por hook. Não cobre:

- **Código de `src/`.** Se o script vira dependência de caso de uso (ler storage, chamar `git` a partir do domínio), modele um port com [`ports-and-adapters`](../ports-and-adapters/SKILL.md); o adapter usa o que está aqui por dentro.
- **Perl.** Os hooks de `.claude/hooks/`, os smokes de `scripts/e2e/` e o injetor de falhas de `scripts/quality/` são Perl por decisão. Não reescreva Perl em Node (nem o contrário) a pretexto desta skill.
- **Borda HTTP.** A UX do core-api é a API Fastify; esta skill é para automação interna.

Versão do Node, scripts existentes do `package.json` e dependências: invoque a skill `estado-do-repo`. A documentação da API está espelhada em `handbook/reference/nodejs/` (`File system.md`, `Child processes.md`, `Errors.md`, `Path.md`, `Process.md`) — abra a função lá antes de inventar helper.

## Forma de um script

O padrão vivo é o de `scripts/claude/repo-state.ts`, `scripts/handbook/link-scan.ts` e `scripts/ci/release-notes.ts`:

1. **Funções puras exportadas** (parse de argumento, classificação, formatação) e um `main` que faz o efeito.
2. **Guarda de entrada**: `main` só roda quando o arquivo é o executado, para o teste importar as funções sem efeito colateral.
3. **Teste em `tests/scripts/<nome>.test.ts`** sobre as funções puras; o que toca git ou disco usa repositório ou diretório temporário criado no teste (ver a rule `testing.md`, "Gate estrutural pergunta ao git").
4. **Entrada no `package.json#scripts`** como `node --enable-source-maps scripts/<área>/<nome>.ts` quando um humano ou o CI chama o script pelo nome. Sem flag de type stripping: o Node já executa `.ts`.

```ts
import { fileURLToPath } from 'node:url';
import { argv, stderr, stdout } from 'node:process';
import { err, ok, type Result } from '#src/shared/primitives/result.ts';

const EX_USAGE = 64;

export type Flags = Readonly<{ olderThanDays: number; dryRun: boolean }>;

export const parseFlags = (raw: readonly string[]): Result<Flags, string> => {
  let olderThanDays: number | undefined;
  let dryRun = false;
  for (let i = 0; i < raw.length; i += 1) {
    const arg = raw[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--older-than') {
      const match = /^(\d+)d$/.exec(raw[i + 1] ?? '');
      if (match === null) return err('--older-than espera um valor como 30d');
      olderThanDays = Number(match[1]);
      i += 1;
    } else return err(`flag desconhecida: ${arg ?? ''}`);
  }
  return olderThanDays === undefined ? err('--older-than é obrigatório') : ok({ olderThanDays, dryRun });
};

const main = (): number => {
  const flags = parseFlags(argv.slice(2));
  if (!flags.ok) {
    stderr.write(`Erro de uso: ${flags.error}\n`);
    return EX_USAGE;
  }
  stdout.write(`${JSON.stringify(flags.value)}\n`);
  return 0;
};

if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
```

## Regras

- **Imports**: extensão `.ts` no caminho relativo, `#src/*` para código de `src/`, `import type`/`{ type X }` para tipo puro, módulos nativos com o prefixo `node:`.
- **Erro esperado vira `Result`**, com variantes kebab-case; `throw` só para bug do próprio script. `catch (e: unknown)` com narrowing, nunca `any`. Tabelas de errno e de falha de subprocesso: [`references/fs.md`](./references/fs.md) e [`references/child-process.md`](./references/child-process.md).
- **Só `main` decide o exit code.** Função utilitária devolve valor ou `Result`, nunca chama `process.exit`. Use `0` para sucesso e `1` para falha; quando o chamador precisa distinguir, use a constante nomeada de sysexits.h (`EX_USAGE` = `64`, como em `scripts/ci/test-integration.ts`), não um número solto.
- **Stdout é dado, stderr é log.** O que outro processo consome vai para `stdout.write`; progresso e erro para `stderr`. Mensagem ao humano em PT-BR (ver idioma no `CLAUDE.md`).
- **Caminho com `node:path`** (`join`, `resolve`, `relative`), nunca concatenação com barra. A raiz do repositório vem de `import.meta.dirname` ou de `git rev-parse --show-toplevel`, não do `cwd`.
- **Pergunte ao git o que está versionado.** Varredura do repositório parte de `git ls-files`, não de glob no disco: o disco tem `node_modules/`, artefato gitignored e arquivo de outro agente.

### Filesystem

- `node:fs/promises` é o default; `readFileSync` é aceitável em script linear e curto. Não misture os dois no mesmo fluxo sem motivo.
- Tente a operação e trate `ENOENT`; `existsSync` seguido de leitura é TOCTOU.
- Escrita que substitui arquivo existente vai para um temporário no mesmo diretório e depois `rename` (atômico só no mesmo filesystem; entre filesystems dá `EXDEV`).
- Diretório temporário com `mkdtempDisposable` e `await using`, que limpa ao sair do escopo.
- Remoção recursiva com `rm(p, { recursive: true, force: true })`, nunca chamando `rm` externo.

Mapa de comando de shell para `fs` e tabela de errno: [`references/fs.md`](./references/fs.md).

### Processo externo

- **`execFile`/`execFileSync`/`spawn`/`spawnSync` com argumentos em array.** `exec` e `shell: true` passam a string por um shell e reabrem injeção de comando; não use. Pipe, redirecionamento e glob se fazem em Node.
- **Síncrono é o padrão dos scripts lineares** do repositório (`execFileSync('git', [...], { encoding: 'utf8' })`). Use a versão assíncrona quando precisar de paralelismo, streaming ou cancelamento por `AbortSignal`.
- **`maxBuffer` explícito** quando a saída pode crescer (o default corta a saída e falha); saída grande ou longa vai por `spawn` com stream.
- **Trate sinal além de exit code**: processo morto por sinal tem `status`/`exitCode` `null`.
- **Ambiente do filho é `{ ...process.env, X: 'y' }`**; passar só `{ X: 'y' }` apaga o `PATH`.
- **Credencial fora de `argv`** (aparece em `ps`): variável de ambiente, stdin ou arquivo de opções. Segredo vem do ambiente, nunca de literal no script.
- **`pnpm`, nunca `npm`**, também ao invocar o gerenciador por `execFile`.
- HTTP é `fetch` nativo, JSON é `JSON.parse`: não chame `curl` nem `jq`.

Escolha de API, tradução de construções de shell, classificação de erro e exit code do filho: [`references/child-process.md`](./references/child-process.md).

## Anti-padrões

| Errado | Certo |
| --- | --- |
| ``execSync(`git log ${range}`)`` | `execFileSync('git', ['log', range], { encoding: 'utf8' })` |
| `spawn(cmd, args, { shell: true })` | `spawn(cmd, args)` |
| `catch (e: any) { if (e.code === 'ENOENT') … }` | `catch (e: unknown)` + narrowing para `{ code: string }` |
| `process.exit(1)` dentro de função utilitária | devolver `Result`; `main` decide |
| `console.log` do dado consumível | `process.stdout.write` |
| varrer `**/*.md` com glob no disco | `git ls-files '<padrão>'` |
| `.sh` novo para automação em TypeScript | script `.ts` testado em `tests/scripts/` |

## Antes de declarar pronto

- [ ] Funções puras exportadas e testadas em `tests/scripts/`; `main` protegido pela guarda de entrada.
- [ ] Nenhum `exec`/`shell: true`; credencial fora de `argv`.
- [ ] Erro esperado em `Result`; exit code decidido só em `main`.
- [ ] Gate de qualidade do `CLAUDE.md` verde (o `.ts` também passa pela rule `comments.md`).
