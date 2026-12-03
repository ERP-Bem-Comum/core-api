import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { PROJECT_ROOT, readSource } from '../support/source-scan.ts';

const TYPE_FNS = [
  'uuidKey',
  'uuidKeyFixed',
  'cnpjKey',
  'cpfKey',
  'sha256HexKey',
  'opaqueKey',
  'permissionKey',
  'fiscalIdentityKey',
];

/**
 * Estado de cada coluna char/varchar depois de aplicar as migrations EM ORDEM.
 *
 * As três formas precisam ser lidas, e a primeira versão deste gate lia só uma. Ela casava
 * `^\s*\`col\` tipo` — a linha de coluna dentro de `CREATE TABLE` — e por isso ficava cega a tudo
 * que nasceu de `ALTER TABLE ... ADD \`col\` …`, porque essa linha começa com `ALTER`. O caso que
 * expôs o buraco foi `bgp_budget_plans.parent_id`: ele TEM `utf8mb4_bin` desde a migration 0003 e
 * o gate o classificava como se não tivesse. Onze colunas ficaram fora do #636 por causa disso.
 */
const ddlStateOf = (mod: string): Map<string, { type: string; bin: boolean }> => {
  const dir = join(PROJECT_ROOT, `src/modules/${mod}/adapters/persistence/migrations/mysql`);
  const cols = new Map<string, { type: string; bin: boolean }>();
  if (!existsSync(dir)) return cols;

  let table = '?';
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    for (const raw of readFileSync(join(dir, f), 'utf8').split('\n')) {
      const line = raw.trim();
      if (line.startsWith('--')) continue;
      const bin = /COLLATE utf8mb4_bin/i.test(line);

      const t = /^(?:CREATE TABLE(?: IF NOT EXISTS)?|ALTER TABLE)\s+`([a-z_0-9]+)`/i.exec(line);
      if (t?.[1] !== undefined) table = t[1];

      const altered =
        /ALTER TABLE\s+`([a-z_0-9]+)`\s+(?:ADD|MODIFY|CHANGE)(?:\s+COLUMN)?\s+`([a-z_0-9]+)`\s+((?:var)?char\(\d+\))/i.exec(
          line,
        );
      if (altered !== null) {
        const [, at = '', ac = '', atype = ''] = altered;
        cols.set(`${at}.${ac}`, { type: atype.toLowerCase(), bin });
        continue;
      }

      const dropped = /ALTER TABLE\s+`([a-z_0-9]+)`\s+DROP COLUMN\s+`([a-z_0-9]+)`/i.exec(line);
      if (dropped !== null) {
        const [, dt = '', dc = ''] = dropped;
        cols.delete(`${dt}.${dc}`);
        continue;
      }

      const created = /^`([a-z_0-9]+)`\s+((?:var)?char\(\d+\))/i.exec(line);
      if (created !== null) {
        const [, cc = '', ctype = ''] = created;
        cols.set(`${table}.${cc}`, { type: ctype.toLowerCase(), bin });
      }
    }
  }
  return cols;
};

/** Só as que o DDL aplicado deixou com `COLLATE utf8mb4_bin`. */
const binColumnsOf = (mod: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const [key, v] of ddlStateOf(mod)) if (v.bin) out.set(key, v.type);
  return out;
};

/**
 * Largura canônica do UUID textual — 36 é o comprimento do UUID com hífens, e não é largura
 * natural de nome nem de descrição. Nenhuma coluna de texto humano deste repositório a usa; ver a
 * medição por largura no docblock do topo.
 *
 * É essa exclusividade que permite cobrar a direção INVERSA à do gate acima sem colidir com o
 * #637: aqui não se pergunta "esta coluna tem bin?", e sim "esta coluna é UUID?". A resposta vem
 * da largura, não do DDL aplicado — então a asserção alcança a coluna que **nunca** teve `bin`,
 * que é exatamente o ponto cego que deixou `ctr_documents.deleted_by` passar pela migration 0019.
 */
const UUID_WIDTH = 36;

/** `deletedBy: char('deleted_by', { length: 36 })` — a declaração crua que este gate proíbe. */
const RAW_UUID_COLUMN = /(?:var)?char\(\s*'([a-z_0-9]+)'\s*,\s*\{\s*length:\s*36\s*\}/g;

/** Fatia o schema por bloco de `mysqlTable`, porque `id` existe em várias tabelas. */
const blocksOf = (mod: string): Map<string, string> => {
  const src = readSource(`src/modules/${mod}/adapters/persistence/schemas/mysql.ts`);
  const marks = [...src.matchAll(/mysqlTable\(\s*\n?\s*'([a-z_0-9]+)'/g)];
  const out = new Map<string, string>();
  marks.forEach((m, i) => {
    const start = m.index ?? 0;
    const end = i + 1 < marks.length ? (marks[i + 1]?.index ?? src.length) : src.length;
    out.set(m[1] ?? '', src.slice(start, end));
  });
  return out;
};

const MODULES = readdirSync(join(PROJECT_ROOT, 'src/modules')).filter((m) =>
  existsSync(join(PROJECT_ROOT, `src/modules/${m}/adapters/persistence/schemas/mysql.ts`)),
);

describe('IDENTIFIER-COLLATION-FROM-TYPE — a collation binária vem do tipo', () => {
  it('nenhuma coluna com utf8mb4_bin é declarada com varchar/char cru', () => {
    const offenders: string[] = [];
    for (const mod of MODULES) {
      const blocks = blocksOf(mod);
      for (const [key] of binColumnsOf(mod)) {
        const [table = '', col = ''] = key.split('.');
        const block = blocks.get(table);
        if (block === undefined) continue;
        const declaredWithType = TYPE_FNS.some((fn) => block.includes(`${fn}('${col}')`));
        const declaredRaw = new RegExp(`\\b(?:var)?char\\('${col}',`).test(block);
        if (!declaredWithType && declaredRaw) offenders.push(`${mod} ${key}`);
      }
    }
    assert.deepEqual(
      offenders,
      [],
      'coluna com utf8mb4_bin declarada como varchar/char cru — a collation voltaria a depender de ' +
        'edição manual da migration, e o esquecimento é silencioso:\n' +
        offenders.join('\n'),
    );
  });

  it('nenhuma coluna de largura 36 é declarada com char/varchar cru — 36 é UUID', () => {
    const offenders: string[] = [];
    for (const mod of MODULES) {
      for (const [table, block] of blocksOf(mod)) {
        for (const m of block.matchAll(RAW_UUID_COLUMN)) {
          if (m[1] !== undefined) offenders.push(`${mod} ${table}.${m[1]}`);
        }
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `coluna de ${UUID_WIDTH} declarada com char/varchar cru. A largura ${UUID_WIDTH} é o UUID ` +
        'textual e nada mais neste repositório, então a coluna É identificador e precisa de ' +
        '`uuidKey`/`uuidKeyFixed` — o tipo cru a faz herdar o default da tabela em silêncio, e o ' +
        'gate acima não a alcança porque ele só olha quem JÁ tem `bin` no DDL:\n' +
        offenders.join('\n'),
    );
  });

  it('toda coluna de largura 36 no DDL aplicado tem COLLATE utf8mb4_bin', () => {
    const offenders: string[] = [];
    for (const mod of MODULES) {
      for (const [key, { type, bin }] of ddlStateOf(mod)) {
        if (type === `char(${UUID_WIDTH})` || type === `varchar(${UUID_WIDTH})`) {
          if (!bin) offenders.push(`${mod} ${key} ${type}`);
        }
      }
    }
    assert.deepEqual(
      offenders,
      [],
      `coluna de ${UUID_WIDTH} sem \`COLLATE utf8mb4_bin\` no DDL aplicado. Ela herda ` +
        '`@@collation_server` no `CREATE TABLE`, então a comparação passa a depender de ' +
        'configuração externa correta — é o modo de falha do #808, onde um MySQL no default do ' +
        'produto (`utf8mb4_0900_ai_ci`) derrubou a migration com errno 1267. E enquanto isso a ' +
        'busca por igualdade casa por CAIXA, porque `_ci` compara `A` igual a `a` num valor que ' +
        'é opaco por definição:\n' +
        offenders.join('\n'),
    );
  });

  it('a varredura enxerga colunas binárias (guarda contra verde por vacuidade)', () => {
    const total = MODULES.reduce((n, m) => n + binColumnsOf(m).size, 0);
    assert.ok(total > 100, `esperado >100 colunas binárias no DDL, achei ${total}`);
  });

  it('a varredura enxerga os blocos de tabela (guarda contra fatiamento quebrado)', () => {
    const total = MODULES.reduce((n, m) => n + blocksOf(m).size, 0);
    assert.ok(total > 40, `esperado >40 tabelas nos schemas, achei ${total}`);
  });
});
