import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isErr, isOk } from '#src/shared/index.ts';
import {
  batchProfileFor,
  clearingHouseFor,
  tedPurposeFor,
  complementPurposeFor,
  fileGroupFor,
  pixIdentificationFor,
  LAUNCH_PIX_TRANSFER,
  type ProfiledPayment,
} from '#src/modules/financial/adapters/cnab/batch-profile.ts';

const CEDENTE_BANK = '237';

const transferTo = (payeeBankCode: string): ProfiledPayment => ({
  route: 'transfer',
  payeeBankCode,
});

const transfer = transferTo('341');

const billetOf = (bank: string): ProfiledPayment => ({
  route: 'billet',
  barcode: `${bank}91234500000150000123456789012345678901234`.slice(0, 44),
});

const profile = (payment: ProfiledPayment) => {
  const r = batchProfileFor(payment, CEDENTE_BANK);
  assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
  return r.value;
};

describe('Perfil de lote — o envelope muda com a rota, não só a forma', () => {
  it('transferência e boleto não compartilham a versão do layout do lote', () => {
    assert.notEqual(
      profile(transfer).batchLayoutVersion,
      profile(billetOf('341')).batchLayoutVersion,
    );
  });

  it('o indicativo de forma de pagamento existe na transferência e não no boleto', () => {
    assert.equal(profile(transfer).paymentIndicator?.length, 2);
    assert.equal(profile(billetOf('341')).paymentIndicator, null);
  });

  it('a transferência para outra instituição declara forma de TED', () => {
    assert.equal(profile(transfer).launchForm, '41');
  });
});

describe('Perfil de lote — a forma da transferência sai do banco do favorecido (#751)', () => {
  it('favorecido no mesmo banco do cedente recebe crédito em conta, sem câmara', () => {
    const p = profile(transferTo(CEDENTE_BANK));

    assert.equal(p.launchForm, '01');
    assert.equal(clearingHouseFor(p.launchForm), '000');
  });

  it('favorecido em outra instituição mantém a transferência interbancária, com a câmara dela', () => {
    for (const bank of ['341', '001', '033']) {
      const p = profile(transferTo(bank));

      assert.equal(p.launchForm, '41', bank);
      assert.equal(clearingHouseFor(p.launchForm), '018', bank);
      assert.notEqual(clearingHouseFor(p.launchForm), '000', bank);
    }
  });

  it('compara os códigos já normalizados em três posições', () => {
    assert.equal(profile(transferTo('1')).launchForm, profile(transferTo('001')).launchForm);

    const r = batchProfileFor(transferTo('001'), '1');
    assert.ok(isOk(r), `esperava ok, veio ${isErr(r) ? r.error : '?'}`);
    assert.equal(r.value.launchForm, '01');
  });

  it('recusa favorecido sem banco legível, em vez de assumir uma das duas formas', () => {
    for (const bank of ['', '   ', 'ABC', '1234', 'Bradesco']) {
      const r = batchProfileFor(transferTo(bank), CEDENTE_BANK);
      assert.ok(isErr(r), `esperava erro para '${bank}'`);
      assert.equal(r.error, 'remittance-payee-bank-unreadable');
    }
  });
});

describe('Câmara centralizadora — função da forma, não escolha de quem monta (#751)', () => {
  it('as formas de TED transitam pela câmara de TED', () => {
    for (const tedForm of ['03', '41', '43']) assert.equal(clearingHouseFor(tedForm), '018');
    for (const other of ['01', '05', '30', '31']) assert.equal(clearingHouseFor(other), '000');
  });

  it('a forma de PIX transita pelo SPI, e as vizinhas não mudam por causa dela', () => {
    assert.equal(clearingHouseFor('45'), '009');
    assert.equal(clearingHouseFor('41'), '018');
    assert.equal(clearingHouseFor('01'), '000');
  });

  it('forma desconhecida sai com zeros, não com a câmara da forma vizinha', () => {
    assert.equal(clearingHouseFor('99'), '000');
  });

  const G029_DOMAIN = [
    '01',
    '02',
    '03',
    '04',
    '05',
    '10',
    '11',
    '16',
    '17',
    '18',
    '19',
    '20',
    '21',
    '22',
    '23',
    '24',
    '25',
    '26',
    '27',
    '30',
    '31',
    '40',
    '41',
    '43',
    '44',
    '45',
    '47',
    '50',
    '70',
    '71',
    '72',
    '73',
    '99',
  ] as const;

  const CLEARING_BY_FORM: ReadonlyMap<string, string> = new Map([
    ['03', '018'],
    ['41', '018'],
    ['43', '018'],
    ['45', '009'],
  ]);

  it('exatamente as formas de TED e a de PIX têm câmara — as outras 29 são zeros', () => {
    for (const form of G029_DOMAIN) {
      const expected = CLEARING_BY_FORM.get(form) ?? '000';
      assert.equal(clearingHouseFor(form), expected, `forma ${form}`);
    }
  });

  it('devolve sempre um código do domínio de P001, para qualquer entrada', () => {
    const P001_DOMAIN: ReadonlySet<string> = new Set(['018', '009', '000']);

    for (const form of [...G029_DOMAIN, '', '  ', '4', '045', 'XX', '999', '45 ']) {
      const clearing = clearingHouseFor(form);
      assert.ok(
        P001_DOMAIN.has(clearing),
        `forma '${form}' devolveu '${clearing}', fora do domínio de P001`,
      );
    }
  });
});

describe('Finalidade da TED — função da forma, como a câmara (#813)', () => {
  it('as formas de TED levam a finalidade, e só elas', () => {
    for (const tedForm of ['03', '41', '43']) assert.equal(tedPurposeFor(tedForm), '00005');
    for (const other of ['01', '05', '30', '31', '45']) assert.equal(tedPurposeFor(other), null);
  });

  it('crédito em conta não declara finalidade — CA2 pendente do validador', () => {
    assert.equal(tedPurposeFor('01'), null);
  });

  it('forma desconhecida sai sem finalidade, não com a da forma vizinha', () => {
    assert.equal(tedPurposeFor('99'), null);
  });

  it('produz os cinco caracteres literais, não um número a formatar depois', () => {
    assert.equal(tedPurposeFor('41'), '00005');
    assert.notEqual(tedPurposeFor('41'), '5');
    assert.equal(tedPurposeFor('41')?.length, 5);
  });
});

describe('P013 (225-226) — tipo da conta do favorecido, irmão da finalidade (inquiry-0033)', () => {
  it('as formas de TED levam o tipo de conta, e só elas', () => {
    for (const tedForm of ['03', '41', '43']) assert.equal(complementPurposeFor(tedForm), 'CC');
    for (const other of ['01', '05', '30', '31', '45'])
      assert.equal(complementPurposeFor(other), null);
  });

  it('a constante é a premissa vigente: conta corrente', () => {
    assert.equal(complementPurposeFor('41'), 'CC');
    assert.notEqual(complementPurposeFor('41'), 'PP');
  });

  it('forma desconhecida sai sem o campo, não com o da forma vizinha', () => {
    assert.equal(complementPurposeFor('99'), null);
  });

  it('produz exatamente dois caracteres', () => {
    assert.equal(complementPurposeFor('41')?.length, 2);
  });

  it('câmara, finalidade e tipo de conta andam juntos — os três ou nenhum', () => {
    for (const form of ['01', '03', '05', '30', '31', '41', '43', '45', '99']) {
      const temFinalidade = tedPurposeFor(form) !== null;
      assert.equal(complementPurposeFor(form) !== null, temFinalidade);
    }
  });
});

describe('Perfil de lote — a forma do boleto sai do código de barras', () => {
  it('título do próprio banco e de outro banco recebem formas distintas', () => {
    const own = profile(billetOf(CEDENTE_BANK)).launchForm;
    const other = profile(billetOf('341')).launchForm;

    assert.notEqual(own, other);
  });

  it('a mesma forma sai para qualquer outro banco emissor', () => {
    assert.equal(profile(billetOf('341')).launchForm, profile(billetOf('001')).launchForm);
  });

  it('recusa código de barras que não permite ler o banco emissor', () => {
    for (const barcode of ['', '23', 'ABC91234500000150000123456789012345678901234']) {
      assert.ok(isErr(batchProfileFor({ route: 'billet', barcode }, CEDENTE_BANK)), barcode);
    }
  });
});

describe('Perfil de lote — a rota que não tem emissor', () => {
  it('recusa nomeando o motivo, em vez de cair no perfil de transferência', () => {
    for (const route of ['tax-guide'] as const) {
      const r = batchProfileFor({ route }, CEDENTE_BANK);
      assert.ok(isErr(r), `esperava erro para ${route}`);
      assert.equal(r.error, 'remittance-launch-form-unsupported');
    }
  });
});

describe('Perfil de lote — Pix por chave', () => {
  it('deriva a forma `45` sem bifurcação — o SPI é o mesmo trilho para todo recebedor', () => {
    const r = batchProfileFor({ route: 'pix' }, CEDENTE_BANK);
    assert.ok(isOk(r), 'o Pix passou a ter emissor na #838');
    assert.equal(r.value.launchForm, LAUNCH_PIX_TRANSFER);
    assert.equal(r.value.serviceType, '20');
  });

  it('usa a versão de layout dos PAGAMENTOS (`045`), não uma própria', () => {
    const pix = batchProfileFor({ route: 'pix' }, CEDENTE_BANK);
    const ted = batchProfileFor({ route: 'transfer', payeeBankCode: '341' }, CEDENTE_BANK);
    assert.ok(isOk(pix) && isOk(ted));
    assert.equal(pix.value.batchLayoutVersion, ted.value.batchLayoutVersion);
  });

  it('transita pela câmara do SPI, e não pela de TED nem por zeros', () => {
    assert.equal(clearingHouseFor(LAUNCH_PIX_TRANSFER), '009');
  });

  it('não leva finalidade de TED nem finalidade complementar', () => {
    assert.equal(tedPurposeFor(LAUNCH_PIX_TRANSFER), null);
    assert.equal(complementPurposeFor(LAUNCH_PIX_TRANSFER), null);
  });
});

describe('Perfil de lote — a forma que exige arquivo próprio', () => {
  it('põe o Pix num grupo só dele', () => {
    assert.notEqual(fileGroupFor(LAUNCH_PIX_TRANSFER), fileGroupFor('41'));
  });

  it('mantém no MESMO grupo as formas que o golden de TED traz num arquivo só', () => {
    const [creditForm, tedForm, billetOtherForm] = ['01', '41', '31'];
    const groups = new Set([creditForm, tedForm, billetOtherForm].map(fileGroupFor));
    assert.equal(groups.size, 1);
  });

  it('põe forma desconhecida no grupo comum, nunca num arquivo próprio', () => {
    for (const unknownForm of ['00', '99', '03', '43']) {
      assert.equal(fileGroupFor(unknownForm), fileGroupFor('41'), unknownForm);
    }
  });
});

describe('Perfil de lote — identificação de Pix no header de arquivo', () => {
  it('declara a literal PIX no arquivo de Pix', () => {
    assert.equal(pixIdentificationFor(fileGroupFor(LAUNCH_PIX_TRANSFER)), 'PIX');
  });

  it('devolve null — e não string vazia — fora do arquivo de Pix', () => {
    for (const form of ['01', '41', '31', '30', '99']) {
      assert.equal(pixIdentificationFor(fileGroupFor(form)), null, form);
    }
  });

  it('só declara PIX para o grupo que a partição separa', () => {
    const pixGroup = fileGroupFor(LAUNCH_PIX_TRANSFER);
    const otherGroup = fileGroupFor('41');

    assert.notEqual(pixIdentificationFor(pixGroup), null);
    assert.equal(pixIdentificationFor(otherGroup), null);
  });
});
