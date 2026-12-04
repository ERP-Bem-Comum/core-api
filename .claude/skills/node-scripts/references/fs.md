# Filesystem em script Node: shell para `node:fs/promises` e errno para `Result`

Fonte: `handbook/reference/nodejs/File system.md` (cada função declara os errnos que emite) e `handbook/reference/nodejs/Errors.md`, seção "Class: SystemError".

## Shell para `node:fs/promises`

| Shell | Node |
| --- | --- |
| `cat a` | `await readFile(p, 'utf8')` |
| `echo x > a` | `await writeFile(p, 'x')` — ou escrita atômica, abaixo |
| `echo x >> a` | `await appendFile(p, 'x')` |
| `ls dir` | `await readdir(p)`; diretório enorme: `for await (const d of await opendir(p))` |
| `ls -la dir` | `readdir(p, { withFileTypes: true })` + `stat` |
| `cp a b` | `await copyFile(a, b)`; falhar se existir: `copyFile(a, b, constants.COPYFILE_EXCL)` |
| `cp -r a b` | `await cp(a, b, { recursive: true })` |
| `mv a b` | `await rename(a, b)` no mesmo filesystem; entre filesystems, `cp` + `rm` |
| `rm a` | `await unlink(p)` |
| `rm -rf dir` | `await rm(p, { recursive: true, force: true })` |
| `mkdir -p a/b` | `await mkdir(p, { recursive: true })` |
| `mktemp -d` + `trap … EXIT` | `await using t = await mkdtempDisposable(join(tmpdir(), 'pref-'))` |
| `find . -name '*.ts'` em arquivo versionado | `git ls-files '*.ts'` por `execFileSync` |
| `find` em diretório não versionado | `for await (const f of glob('**/*.ts', { cwd, exclude }))` |
| `chmod +x a` | `await chmod(p, 0o755)` |
| `[ -f a ]` | tentar a operação e tratar `ENOENT`; `stat(p)` quando só o metadado interessa |
| `stat -c %s a` | `(await stat(p)).size` |
| `ln -s alvo nome` | `await symlink(alvo, nome)` |
| `realpath a` | `await realpath(p)` |
| `sha256sum a` | `createHash('sha256').update(await readFile(p)).digest('hex')`; arquivo grande: `pipeline(createReadStream(p), hash)` |
| `gzip a` | `pipeline(createReadStream(p), createGzip(), createWriteStream(p + '.gz'))` |
| `tail -f a` | `fs.watch` + reler a diferença com `stat`; leia "Caveats" de `fs.watch` no `File system.md` |

## Padrões

Escrita atômica (o leitor nunca vê o arquivo pela metade):

```ts
import { randomUUID } from 'node:crypto';
import { rename, writeFile } from 'node:fs/promises';

export const writeAtomic = async (path: string, data: string): Promise<void> => {
  const tmp = `${path}.${randomUUID()}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, path);
};
```

Guarda contra path traversal, para caminho que vem de argumento:

```ts
import { relative, resolve } from 'node:path';
import { err, ok, type Result } from '#src/shared/primitives/result.ts';

export const resolveWithin = (base: string, candidate: string): Result<string, 'path-escapes-base'> => {
  const resolved = resolve(base, candidate);
  const rel = relative(base, resolved);
  return rel === '' || rel.startsWith('..') ? err('path-escapes-base') : ok(resolved);
};
```

## Errno para `Result`

O erro de `node:fs` é um `Error` com `code` (string, como `'ENOENT'`), `path` e `syscall`. Narrowing:

```ts
type ErrnoError = Error & Readonly<{ code: string; path?: string; syscall?: string }>;

export const isErrnoError = (e: unknown): e is ErrnoError =>
  e instanceof Error && 'code' in e && typeof e.code === 'string';
```

Wrapper que devolve código, não mensagem (a mensagem PT-BR é do chamador):

```ts
import { readFile } from 'node:fs/promises';
import { err, ok, type Result } from '#src/shared/primitives/result.ts';

export type ReadFileError = 'not-found' | 'permission-denied' | 'is-directory' | 'io-failed';

export const readText = async (path: string): Promise<Result<string, ReadFileError>> => {
  try {
    return ok(await readFile(path, 'utf8'));
  } catch (e: unknown) {
    if (!isErrnoError(e)) return err('io-failed');
    switch (e.code) {
      case 'ENOENT':
        return err('not-found');
      case 'EACCES':
      case 'EPERM':
        return err('permission-denied');
      case 'EISDIR':
        return err('is-directory');
      default:
        return err('io-failed');
    }
  }
};
```

| Code | Significado | Causa típica |
| --- | --- | --- |
| `ENOENT` | não existe | caminho errado, symlink quebrado |
| `EEXIST` | já existe | `mkdir` sem `recursive`, `writeFile` com `flag: 'wx'` |
| `EACCES` / `EPERM` | sem permissão | modo do arquivo, operação privilegiada |
| `EISDIR` / `ENOTDIR` | tipo errado | ler diretório; segmento intermediário é arquivo |
| `ENOTEMPTY` | diretório não vazio | `rmdir` sem `recursive` |
| `EXDEV` | entre filesystems | `rename` entre montagens: use `cp` + `rm` |
| `EBUSY` | em uso | arquivo travado por outro processo |
| `EMFILE` | descritores esgotados | `FileHandle` não fechado |
| `ENOSPC` / `EROFS` | sem espaço / só leitura | disco cheio, montagem somente leitura |
| `EAGAIN` | tente de novo | operação não bloqueante; retry curto |

Errno inesperado, que indica bug no script e não no input, pode subir como exceção até `main`. Errno previsível (`ENOENT`, `EACCES`) vira variante do `Result`. Nunca engula com `catch {}` vazio.
