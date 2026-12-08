import { mkdirSync, writeFileSync, readFileSync, chmodSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const readIfPresent = (path: string): string | undefined => {
  try {
    return readFileSync(path, 'latin1');
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw cause;
  }
};

type SecretEntry = Readonly<{
  path: string;
  existed: boolean;
  original: string | undefined;
}>;

export type SecretBackup = Readonly<{
  entries: readonly SecretEntry[];
}>;

export const backupAndWriteTestSecrets = (
  baseDir: string,
  testSecrets: Readonly<Record<string, string>>,
): SecretBackup => {
  mkdirSync(baseDir, { recursive: true });
  const entries: SecretEntry[] = [];
  for (const [filename, value] of Object.entries(testSecrets)) {
    const path = join(baseDir, filename);
    const original = readIfPresent(path);
    const existed = original !== undefined;
    entries.push({ path, existed, original });
    writeFileSync(path, value);
    chmodSync(path, 0o644);
  }
  return { entries };
};

export const restoreSecrets = (backup: SecretBackup): void => {
  for (const entry of backup.entries) {
    if (entry.existed && entry.original !== undefined) {
      writeFileSync(entry.path, entry.original, 'latin1');
    } else {
      rmSync(entry.path, { force: true });
    }
  }
};
