import process from 'node:process';
import { relative, resolve, sep } from 'node:path';

import {
  formatHarnessFact,
  harnessDocs,
  scanHarnessFiles,
} from '#tests/support/harness-fact-git.ts';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

const toProjectPath = (arg: string): string =>
  relative(PROJECT_ROOT, resolve(process.cwd(), arg)).split(sep).join('/');

const args = process.argv.slice(2);
const files = args.length === 0 ? harnessDocs(PROJECT_ROOT) : args.map(toProjectPath);
const facts = scanHarnessFiles(PROJECT_ROOT, files);
for (const fact of facts) process.stdout.write(`${formatHarnessFact(fact)}\n`);
process.exit(facts.length > 0 ? 1 : 0);
