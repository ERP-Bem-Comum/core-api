import { writeFileSync } from 'node:fs';
import process from 'node:process';
import { join, relative, resolve, sep } from 'node:path';

import { formatFinding, scanPaths, stripPaths } from '#tests/support/comment-scan.ts';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

const MAX_FIX_PASSES = 5;

const toProjectPath = (arg: string): string =>
  relative(PROJECT_ROOT, resolve(process.cwd(), arg)).split(sep).join('/');

const fixUntilStable = (paths: readonly string[]): number => {
  const changed = new Set<string>();
  for (let pass = 0; pass < MAX_FIX_PASSES; pass += 1) {
    const { stripped } = stripPaths(PROJECT_ROOT, paths);
    if (stripped.size === 0) break;
    for (const [file, text] of stripped) {
      writeFileSync(join(PROJECT_ROOT, file), text);
      changed.add(file);
    }
  }
  return changed.size;
};

const args = process.argv.slice(2);
const fix = args.includes('--fix');
const files = args.filter((a) => a !== '--fix');
if (files.length === 0) {
  process.stderr.write(
    'uso: node --enable-source-maps scripts/ci/check-comments.ts [--fix] <arquivo.ts...>\n',
  );
  process.exit(2);
}

const paths = files.map(toProjectPath);
if (fix) process.stdout.write(`--fix: ${String(fixUntilStable(paths))} arquivo(s) alterado(s)\n`);
const { findings, unparsed } = scanPaths(PROJECT_ROOT, paths);
for (const file of unparsed) {
  process.stdout.write(`${file}:0: [unparsed] o compilador não entregou este arquivo\n`);
}
for (const finding of findings) process.stdout.write(`${formatFinding(finding)}\n`);
process.exit(findings.length > 0 || unparsed.length > 0 ? 1 : 0);
