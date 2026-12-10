import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { access, readFile } from 'node:fs/promises';

const rootUrl = new URL('../../../../', import.meta.url);
const READER_REL = 'src/modules/financial/public-api/realized-provisioned-projection.ts';

const exists = async (rel: string): Promise<boolean> => {
  try {
    await access(new URL(rel, rootUrl));
    return true;
  } catch {
    return false;
  }
};

const readSource = async (rel: string): Promise<string> => readFile(new URL(rel, rootUrl), 'utf8');

const FORBIDDEN_IMPORTS = [
  'contracts/domain/',
  'contracts/application/',
  'partners/domain/',
  'partners/application/',
  'budget-plans/domain/',
  'budget-plans/application/',
  'programs/domain/',
  'programs/application/',
  'auth/domain/',
  'auth/application/',
];

const FORBIDDEN_TABLES = ['bgp_', 'ctr_', 'par_', 'auth_', 'prg_'];

describe('FIN-REALIZED-PROVISIONED-READ · fronteira (estrutural, sem import)', () => {
  it('(a) o seam public-api/realized-provisioned-projection.ts existe (RED até o W1 criá-lo)', async () => {
    assert.equal(
      await exists(READER_REL),
      true,
      `${READER_REL} ausente — o reader realizado/provisionado ainda não existe`,
    );
  });

  it('(b) ADR-0006: o reader não importa domain/ nem application/ de outro módulo', async () => {
    if (!(await exists(READER_REL))) {
      assert.fail(`${READER_REL} ausente — não há source para auditar (RED do item (a))`);
    }
    const src = await readSource(READER_REL);
    for (const needle of FORBIDDEN_IMPORTS) {
      assert.ok(
        !src.includes(needle),
        `${READER_REL} importa de ${needle} — viola ADR-0006 (cross-módulo só via public-api/)`,
      );
    }
  });

  it('(c) ADR-0014: o reader só referencia tabelas fin_* (refs de plano/categoria ficam opacos)', async () => {
    if (!(await exists(READER_REL))) {
      assert.fail(`${READER_REL} ausente — não há source para auditar (RED do item (a))`);
    }
    const src = await readSource(READER_REL);
    for (const needle of FORBIDDEN_TABLES) {
      assert.ok(
        !src.includes(needle),
        `${READER_REL} referencia tabela ${needle}* — viola ADR-0014 (isolamento por prefixo fin_*)`,
      );
    }
  });
});
