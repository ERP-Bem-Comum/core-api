import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const URL = 'https://servicodados.ibge.gov.br/api/v1/localidades/municipios?view=nivelado';
const OUT = resolve(import.meta.dirname, '../../.tmp/ibge-municipios.json');

const main = async (): Promise<void> => {
  process.stdout.write(`Baixando ${URL}\n`);
  const res = await fetch(URL);
  if (!res.ok) {
    process.stderr.write(`HTTP ${String(res.status)} ${res.statusText}\n`);
    process.exit(1);
  }
  const text = await res.text();
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, text, 'utf8');

  const count = (text.match(/"municipio-id"/g) ?? []).length;
  process.stdout.write(`OK → ${OUT}\n`);
  process.stdout.write(`bytes=${String(text.length)} municipios≈${String(count)}\n`);
};

main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
