import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const readTextOrEmpty = (path: string): string => {
  try {
    return readFileSync(path, 'utf-8');
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw cause;
  }
};

/** Um campo do manual — `G029`, `P001` — e onde a seção de descrição o define. */
export interface FieldEntry {
  readonly code: string;
  readonly name: string;
  readonly page: number;
}

/** Uma ocorrência da tabela G059 — `'AK'` — e a página que a descreve. */
export interface OccurrenceEntry {
  readonly code: string;
  readonly name: string;
  readonly page: number;
}

export interface ManualIndex {
  readonly fields: readonly FieldEntry[];
  readonly occurrences: readonly OccurrenceEntry[];
}

const CODE_ALONE = /^([GP]\d{3})$/;
const CODE_WITH_NAME = /^([GP]\d{3})\s+(\S.*)$/;

const OCCURRENCE = /^(?:G059\s+)?['‘]([A-Z0-9]{2})['’]\s*[=–-]\s*(\S.*)$/;

/** Distingue DEFINIÇÃO de MENÇÃO — e a distinção é o índice inteiro. */
export function parseIndex(pages: readonly string[]): ManualIndex {
  const fields: FieldEntry[] = [];
  const seenField = new Set<string>();

  const linesOf = (text: string): readonly string[] => text.split('\n').map((l) => l.trim());

  pages.forEach((text, i) => {
    const page = i + 1;
    const lines = linesOf(text);

    lines.forEach((line, li) => {
      const withName = CODE_WITH_NAME.exec(line);
      const alone = CODE_ALONE.exec(line);
      const code = withName?.[1] ?? alone?.[1];
      if (code === undefined || seenField.has(code)) return;

      const inline = withName?.[2];
      const next = lines.slice(li + 1).find((l) => l !== '');
      const name = (inline ?? next ?? '').replace(/\s+/g, ' ');

      seenField.add(code);
      fields.push({ code, name, page });
    });
  });

  return { fields, occurrences: parseOccurrences(pages, fields) };
}

/** Ocorrências G059, e SÓ as do G059 — a delimitação por faixa é o ponto desta função. */
export function parseOccurrences(
  pages: readonly string[],
  fields: readonly FieldEntry[],
): readonly OccurrenceEntry[] {
  const g059 = fields.find((f) => f.code === 'G059');
  if (g059 === undefined) return [];

  const after = fields
    .filter((f) => f.page > g059.page)
    .reduce<number>((min, f) => Math.min(min, f.page), pages.length + 1);

  const out: OccurrenceEntry[] = [];
  const seen = new Set<string>();

  for (let page = g059.page; page < after; page += 1) {
    for (const line of (pages[page - 1] ?? '').split('\n').map((l) => l.trim())) {
      const m = OCCURRENCE.exec(line);
      const code = m?.[1];
      if (code === undefined || seen.has(code)) continue;
      seen.add(code);
      out.push({ code, name: (m?.[2] ?? '').replace(/\s+/g, ' '), page });
    }
  }

  return out;
}

export function renderIndex(index: ManualIndex, source: string): string {
  const fieldRows = [...index.fields]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((f) => `| \`${f.code}\` | ${f.name} | ${String(f.page)} |`)
    .join('\n');

  const occurrenceRows = [...index.occurrences]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((o) => `| \`${o.code}\` | ${o.name} | ${String(o.page)} |`)
    .join('\n');

  return `# 00 — Índice do manual: campo → página

> **Derivado. Não editar à mão.** Regerado por \`pnpm run cnab:index\`.
> Fonte: \`${source}\` — Manual de Procedimentos Multipag Bradesco, Layout CNAB 240 Posições,
> Nº 4008.523.687, **Versão 08**, revisado em julho/2025 (139 páginas).

Este arquivo **não reproduz o manual** — ele diz em que página está cada coisa. O PDF vive em
\`handbook/guidelines/\`, que está no \`.gitignore\` por restrição de redistribuição; este diretório é
commitável e o repositório é público. Ler a norma é abrir o PDF na página indicada.

**A página é a do PDF, que coincide com a impressa no rodapé.** Números de página vindos de outra
edição do manual não conferem com esta: o deslocamento varia por seção (+13 no G009, +17 no G059),
então não existe conversão por fórmula. Se uma citação não bater com a página daqui, ela veio de
outra edição — reancorar, não ajustar.

## Campos (${String(index.fields.length)})

Onde a seção de descrição **define** o campo. Uma tabela de layout que apenas o cita na coluna
"Desc." não entra aqui.

| Cód. | Campo | Pág. |
| :--- | :--- | ---: |
${fieldRows}

## Ocorrências G059 (${String(index.occurrences.length)})

Códigos de crítica devolvidos no retorno (posições 231-240). **É a tabela que o validador do banco
implementa** — quando ela divergir da tabela de layout, ela vence.

| Cód. | Ocorrência | Pág. |
| :--- | :--- | ---: |
${occurrenceRows}
`;
}

/** O PDF é a única fonte primária e vive fora do versionamento. */
const MANUAL = 'handbook/guidelines/bradesco_guideline/jun-19-layout-multipag.pdf';
const OUTPUT = '.claude/skills/cnab240-bradesco/referencias/00-indice-campos.md';

export function extractPages(pdfPath: string): readonly string[] {
  const raw = execFileSync('pdftotext', ['-layout', pdfPath, '-'], {
    encoding: 'utf-8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return raw.split('\f');
}

/**
 * O que fazer quando o PDF não está no disco — que é o caso NORMAL fora da máquina de quem tem a
 * documentação Bradesco: `handbook/guidelines/` está no `.gitignore`, então CI, clone novo e `git
 * archive` não têm a fonte, embora tenham o `00-indice-campos.md` commitado.
 */
export function handleMissingManual(pdfPath: string, check: boolean): number {
  process.stderr.write(
    `Manual não encontrado: ${pdfPath}\n\n` +
      'O PDF vive fora do versionamento (restrição de redistribuição — `.gitignore:44`), então\n' +
      'este ambiente não consegue derivar o índice.\n',
  );

  if (check) {
    process.stderr.write('Em `--check` isso não é falha: o índice commitado segue valendo.\n');
    return 0;
  }

  process.stderr.write(
    'Nada foi regerado. Para indexar, rode na máquina que tem a documentação Bradesco.\n',
  );
  return 1;
}

function main(): void {
  const root = resolve(import.meta.dirname, '..', '..');
  const pdfPath = join(root, MANUAL);
  const outPath = join(root, OUTPUT);
  const check = process.argv.includes('--check');

  if (!existsSync(pdfPath)) {
    process.exit(handleMissingManual(pdfPath, check));
  }

  const next = renderIndex(parseIndex(extractPages(pdfPath)), MANUAL);
  const current = readTextOrEmpty(outPath);

  if (check) {
    if (current !== next) {
      process.stderr.write(
        `Índice do manual desatualizado: ${OUTPUT}\n\n` +
          'Rode `pnpm run cnab:index` e commite o resultado.\n',
      );
      process.exit(1);
    }
    process.stdout.write('OK — índice do manual em dia.\n');
    return;
  }

  if (current === next) {
    process.stdout.write('Nada a fazer — índice já em dia.\n');
    return;
  }

  writeFileSync(outPath, next);
  process.stdout.write(`Regerado: ${OUTPUT}\n`);
}

if (process.argv[1] !== undefined && process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
