# Processo externo em script Node: `node:child_process` sem shell

Fonte: `handbook/reference/nodejs/Child processes.md` — em especial o aviso de `exec` ("Never pass unsanitized user input to this function"), a seção "`maxBuffer` and Unicode" e os eventos de `ChildProcess`.

## Qual API

| API | Quando |
| --- | --- |
| `execFileSync` | script linear: binário + args, captura a saída, espera terminar. É o padrão dos scripts de `scripts/ci/` |
| `spawnSync` | idem, quando interessa `status`/`signal` sem exceção, ou `stdio: 'inherit'` para o humano ver o progresso (como `scripts/ci/test-integration.ts` faz com `docker`) |
| `execFile` (promisificado) | várias chamadas em paralelo, ou cancelamento por `AbortSignal` |
| `spawn` | saída grande ou contínua consumida por stream; pipe entre processos |
| `fork` | subprocesso Node com canal IPC |
| `exec`, `execSync`, `shell: true` | não use: a string passa por `/bin/sh` e input externo vira injeção de comando |

## Construções de shell

| Shell | Node |
| --- | --- |
| `out=$(cmd a b)` | `execFileSync('cmd', ['a', 'b'], { encoding: 'utf8' }).trim()` |
| `cmd "$VAR"` | `execFileSync('cmd', [value])` — o array preserva espaço e metacaractere |
| `cmd > /dev/null 2>&1` | `stdio: 'ignore'` |
| `cmd 2>/dev/null` | `stdio: ['ignore', 'pipe', 'ignore']` |
| `cmd > arquivo` | `spawn` + `pipeline(child.stdout, createWriteStream(p))` |
| `cmd < arquivo` / here-doc | opção `input` das versões síncronas, ou `child.stdin.end(texto)` |
| `cmd1 \| cmd2` | `pipeline(c1.stdout, c2.stdin)`; melhor ainda: processar a saída de `cmd1` em TypeScript |
| `FOO=bar cmd` | `{ env: { ...process.env, FOO: 'bar' } }` |
| `(cd dir && cmd)` | `{ cwd: dir }` |
| `set -e` | cada chamada devolve `Result` e o chamador para no primeiro erro |
| `cmd1 & cmd2 & wait` | `Promise.all` sobre `execFile` promisificado |
| `until cmd; do sleep 1; done` | laço com prazo total e `setTimeout` de `node:timers/promises` |
| `trap cleanup EXIT` | `try/finally`, ou `await using` com recurso descartável |
| `kill -TERM $pid`, depois `-KILL` | `child.kill('SIGTERM')`, espera de carência, `child.kill('SIGKILL')` se ainda vivo |

## Falha de subprocesso para `Result`

Três modos de falha, e o tratamento precisa distinguir:

| Modo | Sintoma |
| --- | --- |
| não iniciou | `code` string: `'ENOENT'` (binário fora do `PATH`), `'EACCES'` |
| saiu com erro | `code`/`status` número diferente de zero, `signal` nulo |
| morto por sinal | `status` nulo e `signal` preenchido (timeout com `killed` verdadeiro, OOM, `kill`) |

E dois específicos da família `exec*`: `'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'` (saída estourou `maxBuffer`; o `stdout` vem cortado) e `'ABORT_ERR'` (cancelado por `AbortSignal`).

```ts
import { execFileSync } from 'node:child_process';
import { err, ok, type Result } from '#src/shared/primitives/result.ts';

export type RunError =
  | Readonly<{ kind: 'binary-not-found'; file: string }>
  | Readonly<{ kind: 'non-zero-exit'; code: number; stderr: string }>
  | Readonly<{ kind: 'killed-by-signal'; signal: string }>
  | Readonly<{ kind: 'buffer-overflow' }>
  | Readonly<{ kind: 'spawn-failed'; message: string }>;

type ExecError = Error & Readonly<{ code?: unknown; status?: unknown; signal?: unknown; stderr?: unknown }>;

const isExecError = (e: unknown): e is ExecError => e instanceof Error;

export const classifyRunError = (e: unknown, file: string): RunError => {
  if (!isExecError(e)) return { kind: 'spawn-failed', message: String(e) };
  if (e.code === 'ENOENT') return { kind: 'binary-not-found', file };
  if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { kind: 'buffer-overflow' };
  if (typeof e.signal === 'string') return { kind: 'killed-by-signal', signal: e.signal };
  if (typeof e.status === 'number') {
    return { kind: 'non-zero-exit', code: e.status, stderr: String(e.stderr ?? '') };
  }
  return { kind: 'spawn-failed', message: e.message };
};

export const run = (file: string, args: readonly string[], cwd: string): Result<string, RunError> => {
  try {
    return ok(execFileSync(file, args, { cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
  } catch (e: unknown) {
    return err(classifyRunError(e, file));
  }
};
```

O chamador faz `switch` exaustivo sobre `kind` (o `exhaustive` de `src/shared/primitives/` trava variante nova esquecida) e escreve a mensagem PT-BR no `stderr`.

## Exit code do script a partir da falha do filho

Convenção Unix, para quando o script repassa a falha:

| Falha do filho | Exit do script |
| --- | --- |
| `non-zero-exit` | `1`, ou o próprio código do filho quando o script é um invólucro transparente |
| `binary-not-found` | `127` |
| sem permissão de execução | `126` |
| timeout imposto pelo script | `124` (convenção do `timeout` do coreutils) |
| `killed-by-signal` | `128` + número do sinal (`SIGINT` → `130`, `SIGTERM` → `143`) |

## Armadilhas

- **`'exit'` e `'close'`**: `'exit'` dispara com o stdio talvez ainda aberto; para ter a saída completa, espere `'close'`.
- **Registre sempre o handler `'error'`** em `spawn`: sem ele, binário ausente vira `uncaughtException`.
- **Escreveu em `stdin`, chame `end()`**, senão o filho espera mais entrada e nunca fecha.
- **Leia o `stdout` desde o início** (`for await` sobre o stream); listener de `'data'` registrado depois de um `await` perde o começo.
- **`SIGPIPE` em pipeline** é normal quando o consumidor fecha cedo; trate como sucesso se a saída parcial bastava.
- **`detached` + `unref()`** deixa o filho viver depois do pai: só quando é isso que se quer.
