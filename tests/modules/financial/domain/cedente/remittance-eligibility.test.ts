import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import {
  checkCedenteAgency,
  checkCedenteConvenio,
  checkCedenteInscription,
  checkCedenteRemittanceReadiness,
} from '#src/modules/financial/domain/cedente/remittance-eligibility.ts';

const account = (convenio: string) => ({
  convenio,
  agency: '01234',
  document: '12345678000199',
});

describe('Aptidão da conta-cedente à remessa (#722)', () => {
  it('conta com convênio numérico está apta', () => {
    assert.ok(isOk(checkCedenteRemittanceReadiness(account('000000'))));
  });

  it('convênio ausente é lacuna NOMEADA, não falha genérica', () => {
    const r = checkCedenteRemittanceReadiness(account(''));
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-convenio-missing');
  });

  it('trata espaço em branco como ausente', () => {
    for (const blank of [' ', '   ', '\t']) {
      const r = checkCedenteRemittanceReadiness(account(blank));
      assert.ok(isErr(r), JSON.stringify(blank));
      assert.equal(r.error, 'cedente-convenio-missing');
    }
  });

  it('convênio não-numérico é malformado, distinto de ausente', () => {
    const r = checkCedenteRemittanceReadiness(account('ABC-123'));
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-convenio-malformed');
  });

  it('convênio acima de 6 posições é recusado, em vez de o banco truncar', () => {
    const r = checkCedenteRemittanceReadiness(account('0000001'));
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-convenio-too-long');
  });

  it('aceita convênio no limite de 6 posições', () => {
    assert.ok(isOk(checkCedenteRemittanceReadiness(account('000000'))));
  });

  it('aceita convênio com espaços em volta, sem exigir que o operador os remova', () => {
    assert.ok(isOk(checkCedenteRemittanceReadiness(account('  000000  '))));
  });
});

describe('Aptidão da conta-cedente à remessa — a agência (#856)', () => {
  const withAgency = (agency: string) => ({
    convenio: '000000',
    agency,
    document: '12345678000199',
  });

  it('agência de até 5 dígitos está apta', () => {
    for (const agency of ['1', '1234', '01234', '99999']) {
      assert.ok(isOk(checkCedenteAgency({ agency })), agency);
    }
  });

  it('agência ausente é lacuna NOMEADA', () => {
    for (const blank of ['', ' ', '\t']) {
      const r = checkCedenteAgency({ agency: blank });
      assert.ok(isErr(r), JSON.stringify(blank));
      assert.equal(r.error, 'cedente-agency-missing');
    }
  });

  it('agência com separador é RECUSADA, nunca truncada em silêncio', () => {
    for (const agency of ['01234-5', '0123/4', '1.234']) {
      const r = checkCedenteAgency({ agency });
      assert.ok(isErr(r), agency);
      assert.equal(r.error, 'cedente-agency-malformed', agency);
    }
  });

  it('agência acima de 5 posições é recusada ANTES do NSA, e não no montador', () => {
    const r = checkCedenteAgency({ agency: '123456' });
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-agency-malformed');
  });

  it('aceita os DVs que o manual admite — dígito, X e P, em qualquer caixa', () => {
    for (const digit of ['0', '9', 'X', 'P', 'p', 'x']) {
      assert.ok(isOk(checkCedenteAgency({ agency: '01234', agencyDigit: digit })), digit);
    }
  });

  it('DV ausente é legítimo — a agência pode não ter dígito, e a 058 sai em branco', () => {
    assert.ok(isOk(checkCedenteAgency({ agency: '01234' })));
    assert.ok(isOk(checkCedenteAgency({ agency: '01234', agencyDigit: '' })));
    assert.ok(isOk(checkCedenteAgency({ agency: '01234', agencyDigit: '  ' })));
  });

  it('DV de dois caracteres é RECUSADO, em vez de gravado pela metade', () => {
    const r = checkCedenteAgency({ agency: '01234', agencyDigit: '5X' });
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-agency-digit-malformed');
  });

  it('DV fora do alfabeto do manual é recusado — inclusive o que viraria caractere literal', () => {
    for (const digit of ['-', 'Z', 'ç', '/']) {
      const r = checkCedenteAgency({ agency: '01234', agencyDigit: digit });
      assert.ok(isErr(r), digit);
      assert.equal(r.error, 'cedente-agency-digit-malformed', digit);
    }
  });

  it('o número da agência é cobrado ANTES do dígito', () => {
    const r = checkCedenteAgency({ agency: '', agencyDigit: '5X' });
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-agency-missing');
  });

  it('a readiness completa cobra as duas coisas — convênio bom não absolve agência ruim', () => {
    const r = checkCedenteRemittanceReadiness(withAgency('01234-5'));
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-agency-malformed');
  });

  it('a régua do convênio ignora a agência, e é por isso que ela existe separada', () => {
    assert.ok(isOk(checkCedenteConvenio({ convenio: '000000' })));
  });
});

describe('Aptidão da conta-cedente à remessa — a inscrição (#856 CA3)', () => {
  it('CNPJ e CPF numéricos estão aptos', () => {
    assert.ok(isOk(checkCedenteInscription({ document: '12345678000199' })));
    assert.ok(isOk(checkCedenteInscription({ document: '12345678909' })));
  });

  it('máscara não é defeito — ela é tirada, não recusada', () => {
    assert.ok(isOk(checkCedenteInscription({ document: '12.345.678/0001-99' })));
  });

  it('CNPJ alfanumérico é RECUSADO com slug próprio, nunca truncado em silêncio', () => {
    const r = checkCedenteInscription({ document: '12ABC34501DE35' });
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-inscription-alphanumeric');
  });

  it('inscrição ausente é lacuna distinta — o operador preenche, e é outra ação', () => {
    for (const blank of ['', '   ']) {
      const r = checkCedenteInscription({ document: blank });
      assert.ok(isErr(r), JSON.stringify(blank));
      assert.equal(r.error, 'cedente-inscription-missing');
    }
  });

  it('só-pontuação é AUSENTE, não alfanumérico — a distinção decide para quem o chamado vai', () => {
    for (const punctuation of ['---', '.', './-']) {
      const r = checkCedenteInscription({ document: punctuation });
      assert.ok(isErr(r), punctuation);
      assert.equal(r.error, 'cedente-inscription-missing', punctuation);
    }
  });

  it('a readiness completa cobra a inscrição junto com o resto', () => {
    const r = checkCedenteRemittanceReadiness({
      convenio: '000000',
      agency: '01234',
      document: '12ABC34501DE35',
    });
    assert.ok(isErr(r));
    assert.equal(r.error, 'cedente-inscription-alphanumeric');
  });
});
