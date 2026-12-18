import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { isOk } from '#src/shared/index.ts';
import { checkPayoutReadiness } from '#src/modules/financial/domain/payout/payout-readiness.ts';
import { decomposePayeeAccount } from '#src/modules/financial/domain/payout/payee-account.ts';
import { hasRemittanceIssuer } from '#src/modules/financial/domain/payout/van-routes.ts';
import type {
  PayeePaymentTarget,
  PayoutCandidate,
  PayoutGap,
  PayoutReadiness,
  VanRoute,
} from '#src/modules/financial/domain/payout/types.ts';
import type { PaymentMethod } from '#src/modules/financial/domain/document/types.ts';

const EMPTY_TARGET: PayeePaymentTarget = {
  bank: null,
  agency: null,
  accountNumber: null,
  checkDigit: null,
  pixKey: null,
  document: null,
};

const PAYEE_DOCUMENT = '11222333000181';

const ALPHANUMERIC_DOCUMENT = '12ABC34501DE35';

const target = (patch: Partial<PayeePaymentTarget>): PayeePaymentTarget => ({
  ...EMPTY_TARGET,
  ...patch,
});

const billetPayee = (): PayeePaymentTarget => target({ document: PAYEE_DOCUMENT });

const fullAccount = (): PayeePaymentTarget =>
  target({ bank: '237', agency: '1234-3', accountNumber: '123456', checkDigit: '0' });

const unverifiableBank = (): PayeePaymentTarget => target({ ...fullAccount(), bank: '001' });

const candidate = (patch: Partial<PayoutCandidate>): PayoutCandidate => ({
  paymentMethod: 'TED',
  paymentDetail: null,
  payee: EMPTY_TARGET,
  ...patch,
});

const gapsOf = (r: PayoutReadiness): readonly PayoutGap[] =>
  r.status === 'incomplete' ? r.gaps : [];

const fieldsOf = (r: PayoutReadiness): readonly string[] => gapsOf(r).map((g) => g.field);

const reasonFor = (r: PayoutReadiness, field: string): string | undefined =>
  gapsOf(r).find((g) => g.field === field)?.reason;

const whenDataIsGood = (route: VanRoute): 'ready' | 'no-issuer' =>
  hasRemittanceIssuer(route) ? 'ready' : 'no-issuer';

describe('checkPayoutReadiness — a forma de pagamento decide o que o arquivo exige', () => {
  it('roteia cada forma para a rota da VAN correspondente', () => {
    const routes: readonly (readonly [PaymentMethod, string])[] = [
      ['PIX', 'pix'],
      ['TED', 'transfer'],
      ['TransferenciaBancaria', 'transfer'],
      ['Boleto', 'billet'],
      ['GuiaRecolhimento', 'tax-guide'],
    ];
    for (const [paymentMethod, route] of routes) {
      const r = checkPayoutReadiness(candidate({ paymentMethod }));
      assert.notEqual(r.status, 'out-of-van', `${paymentMethod} deveria estar na VAN`);
      assert.equal(r.status === 'out-of-van' ? null : r.route, route, paymentMethod);
    }
  });

  it('marca as formas fora da VAN sem apontar campo faltante', () => {
    for (const paymentMethod of ['CartaoCorporativo', 'Cambio', 'Outro'] as const) {
      const r = checkPayoutReadiness(candidate({ paymentMethod, payee: fullAccount() }));
      assert.equal(r.status, 'out-of-van', paymentMethod);
      assert.equal(r.status === 'out-of-van' ? r.paymentMethod : null, paymentMethod);
    }
  });
});

const pixPayee = (): PayeePaymentTarget =>
  target({ ...fullAccount(), pixKey: { keyType: 'email', key: 'a@b.com' } });

describe('checkPayoutReadiness — PIX exige a chave, e só ela (#945)', () => {
  it('aceita PIX com chave e conta completa', () => {
    const r = checkPayoutReadiness(candidate({ paymentMethod: 'PIX', payee: pixPayee() }));
    assert.equal(r.status, whenDataIsGood('pix'));
  });

  it('aceita todo tipo de chave que o emissor sabe traduzir', () => {
    const keys = [
      ['phone', '(85) 99999-8888'],
      ['email', 'x'],
      ['cpf', 'x'],
      ['cnpj', 'x'],
      ['random-key', 'x'],
    ] as const;
    for (const [keyType, key] of keys) {
      const r = checkPayoutReadiness(
        candidate({
          paymentMethod: 'PIX',
          payee: target({ ...fullAccount(), pixKey: { keyType, key } }),
        }),
      );
      assert.equal(r.status, whenDataIsGood('pix'), keyType);
    }
  });

  it('recusa como malformada a chave de telefone que não é celular válido, antes de queimar o NSA', () => {
    for (const key of ['8533334444', 'x', '(85) 9999-888', '(20) 99999-8888']) {
      const r = checkPayoutReadiness(
        candidate({
          paymentMethod: 'PIX',
          payee: target({ ...fullAccount(), pixKey: { keyType: 'phone', key } }),
        }),
      );
      assert.equal(r.status, 'incomplete', key);
      assert.equal(reasonFor(r, 'pix-key'), 'malformed', key);
    }
  });

  it('recusa como malformada a chave com caractere fora do ASCII imprimível', () => {
    for (const key of ['joão@exemplo.com', 'chave\taleatoria']) {
      const r = checkPayoutReadiness(
        candidate({
          paymentMethod: 'PIX',
          payee: target({ ...fullAccount(), pixKey: { keyType: 'email', key } }),
        }),
      );
      assert.equal(r.status, 'incomplete', key);
      assert.equal(reasonFor(r, 'pix-key'), 'malformed', key);
    }
  });

  it('recusa o tipo de chave que o G100 não prevê, em vez de deixar o emissor queimar o NSA', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({
          ...fullAccount(),
          pixKey: { keyType: 'algo-que-o-G100-nao-tem', key: 'x' },
        }),
      }),
    );

    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['pix-key']);
    assert.equal(reasonFor(r, 'pix-key'), 'unmappable');
  });

  it('trata tipo de chave vazio como não suportado', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({ ...fullAccount(), pixKey: { keyType: '', key: 'x' } }),
      }),
    );

    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'pix-key'), 'unmappable');
  });

  it('recusa a chave que não cabe nas 99 posições do G101', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({ ...fullAccount(), pixKey: { keyType: 'email', key: 'k'.repeat(100) } }),
      }),
    );

    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['pix-key']);
    assert.equal(reasonFor(r, 'pix-key'), 'malformed');
  });

  it('aceita a chave de exatamente 99 posições — o limite é inclusivo', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({ ...fullAccount(), pixKey: { keyType: 'email', key: 'k'.repeat(99) } }),
      }),
    );

    assert.equal(r.status, whenDataIsGood('pix'));
  });

  it('acumula as duas condições da chave', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({
          ...fullAccount(),
          pixKey: { keyType: 'nao-existe', key: 'k'.repeat(100) },
        }),
      }),
    );

    assert.equal(r.status, 'incomplete');
    assert.deepEqual(
      gapsOf(r)
        .map((g) => g.reason)
        .sort(),
      ['malformed', 'unmappable'],
    );
  });

  it('não acumula condições da chave quando a chave nem existe', () => {
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'PIX', payee: target({ ...fullAccount(), pixKey: null }) }),
    );

    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['pix-key']);
    assert.equal(reasonFor(r, 'pix-key'), 'missing');
  });

  it('trata chave em branco como ausente', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({ ...fullAccount(), pixKey: { keyType: 'email', key: '  ' } }),
      }),
    );
    assert.equal(r.status, 'incomplete');
  });

  it('recusa PIX sem chave apontando o campo', () => {
    const r = checkPayoutReadiness(candidate({ paymentMethod: 'PIX', payee: fullAccount() }));
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['pix-key']);
    assert.equal(reasonFor(r, 'pix-key'), 'missing');
  });

  it('não aceita conta bancária no lugar da chave PIX', () => {
    const r = checkPayoutReadiness(candidate({ paymentMethod: 'PIX', payee: fullAccount() }));
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['pix-key']);
  });

  it('aponta só a chave quando o favorecido não tem cadastro algum', () => {
    const r = checkPayoutReadiness(candidate({ paymentMethod: 'PIX' }));
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['pix-key']);
  });

  it('aceita PIX com chave e SEM dado bancário algum', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({ pixKey: { keyType: 'email', key: 'a@b.com' } }),
      }),
    );
    assert.equal(r.status, whenDataIsGood('pix'));
  });

  it('não bloqueia por DV divergente — o dígito não vai no arquivo desta rota', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({
          ...fullAccount(),
          checkDigit: '9',
          pixKey: { keyType: 'random-key', key: 'a-b-c' },
        }),
      }),
    );
    assert.equal(r.status, whenDataIsGood('pix'));
  });
});

const BARCODE = '23791234500000150000123456789012345678901234';
const DIGITABLE_LINE = '23791234546789012345767890123457512340000015000';

describe('checkPayoutReadiness — inscrição alfanumérica não vira outra em silêncio (#863)', () => {
  for (const [paymentMethod, route] of [
    ['PIX', 'pix'],
    ['TED', 'transfer'],
    ['Boleto', 'billet'],
  ] as const) {
    it(`recusa inscrição alfanumérica na rota ${route}`, () => {
      const r = checkPayoutReadiness(
        candidate({
          paymentMethod,
          paymentDetail: DIGITABLE_LINE,
          payee: target({
            ...fullAccount(),
            document: ALPHANUMERIC_DOCUMENT,
            pixKey: { keyType: 'email', key: 'a@b.com' },
          }),
        }),
      );

      assert.equal(r.status, 'incomplete', paymentMethod);
      assert.ok(fieldsOf(r).includes('payee-document'), paymentMethod);
      assert.equal(reasonFor(r, 'payee-document'), 'unmappable', paymentMethod);
    });
  }

  it('aceita inscrição numérica COM máscara — tirar pontuação continua sendo tradução legítima', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'TED',
        payee: target({ ...fullAccount(), document: '12.345.678/0001-99' }),
      }),
    );

    assert.equal(r.status, whenDataIsGood('transfer'));
  });

  it('não se transforma em validador de CPF/CNPJ', () => {
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'TED', payee: target({ ...fullAccount(), document: '123' }) }),
    );

    assert.equal(r.status, whenDataIsGood('transfer'));
  });

  it('inscrição ausente continua sendo `missing`, e não `unmappable`', () => {
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'Boleto', paymentDetail: DIGITABLE_LINE }),
    );

    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-document'), 'missing');
  });

  it('documento sem nenhum alfanumérico é `missing`, não `unmappable`', () => {
    for (const document of ['---', '.', './-']) {
      const r = checkPayoutReadiness(
        candidate({ paymentMethod: 'TED', payee: target({ ...fullAccount(), document }) }),
      );

      assert.equal(r.status, 'incomplete', document);
      assert.equal(reasonFor(r, 'payee-document'), 'missing', document);
    }
  });

  it('boleto não duplica a lacuna de inscrição', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'Boleto',
        paymentDetail: DIGITABLE_LINE,
        payee: target({ ...fullAccount(), document: '---' }),
      }),
    );

    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['payee-document']);
  });

  it('acumula com a pendência da própria rota', () => {
    const r = checkPayoutReadiness(
      candidate({
        paymentMethod: 'PIX',
        payee: target({
          ...fullAccount(),
          document: ALPHANUMERIC_DOCUMENT,
          pixKey: { keyType: 'email', key: 'k'.repeat(100) },
        }),
      }),
    );

    assert.equal(r.status, 'incomplete');
    assert.deepEqual([...fieldsOf(r)].sort(), ['payee-document', 'pix-key']);
  });
});

const TAX_GUIDE_LINE = '836500000010500012345673890123456786901234567898';

describe('checkPayoutReadiness — boleto e guia dependem do código de barras, não do favorecido', () => {
  for (const [paymentMethod, route] of [
    ['Boleto', 'billet'],
    ['GuiaRecolhimento', 'tax-guide'],
  ] as const) {
    const forRoute = (t: PayeePaymentTarget): PayeePaymentTarget =>
      route === 'billet' ? target({ ...t, document: PAYEE_DOCUMENT }) : t;

    it(`aceita o código de barras de ${paymentMethod} com favorecido sem banco`, () => {
      const r = checkPayoutReadiness(
        candidate({ paymentMethod, paymentDetail: BARCODE, payee: forRoute(EMPTY_TARGET) }),
      );
      assert.equal(r.status, whenDataIsGood(route));
    });

    it(`recusa ${paymentMethod} sem código de barras`, () => {
      const r = checkPayoutReadiness(candidate({ paymentMethod, payee: forRoute(fullAccount()) }));
      assert.equal(r.status, 'incomplete');
      assert.deepEqual(fieldsOf(r), ['payment-detail']);
    });
  }

  it('recusa Boleto cujo favorecido não tem inscrição, mesmo com o código de barras certo', () => {
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'Boleto', paymentDetail: BARCODE, payee: EMPTY_TARGET }),
    );
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['payee-document']);
  });

  it('trata código de barras em branco como ausente', () => {
    const r = checkPayoutReadiness(candidate({ paymentMethod: 'Boleto', paymentDetail: '   ' }));
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payment-detail'), 'missing');
  });

  it('ignora pontuação no código de barras', () => {
    const dotted = '23791.23450 00001.500001 23456.789012 3 45678901234';
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'Boleto', paymentDetail: dotted, payee: billetPayee() }),
    );
    assert.equal(r.status, 'ready');
  });

  it('aprova a linha digitável de cobrança, que a régua converte para código de barras', () => {
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'Boleto', paymentDetail: DIGITABLE_LINE, payee: billetPayee() }),
    );
    assert.equal(r.status, 'ready');
  });

  it('converte a linha digitável de arrecadação sem acusar o operador', () => {
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'GuiaRecolhimento', paymentDetail: TAX_GUIDE_LINE }),
    );
    assert.equal(r.status, whenDataIsGood('tax-guide'));
  });

  it('marca DV de campo que não fecha como check-digit-mismatch, não como malformado', () => {
    const wrongDigit = DIGITABLE_LINE[9] === '9' ? '8' : '9';
    const corrupted = DIGITABLE_LINE.slice(0, 9) + wrongDigit + DIGITABLE_LINE.slice(10);
    const r = checkPayoutReadiness(
      candidate({ paymentMethod: 'Boleto', paymentDetail: corrupted }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payment-detail'), 'check-digit-mismatch');
  });

  it('marca comprimento arbitrário como malformado', () => {
    for (const detail of ['34191790010', '123', '9'.repeat(50)]) {
      const r = checkPayoutReadiness(candidate({ paymentMethod: 'Boleto', paymentDetail: detail }));
      assert.equal(reasonFor(r, 'payment-detail'), 'malformed', detail);
    }
  });
});

describe('checkPayoutReadiness — TED/transferência é a única rota que exige conta estruturada', () => {
  it('aprova a conta completa', () => {
    const r = checkPayoutReadiness(candidate({ payee: fullAccount() }));
    assert.equal(r.status, 'ready');
  });

  it('lista todos os campos quando o favorecido não tem destino cadastrado', () => {
    const r = checkPayoutReadiness(candidate({ payee: null }));
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), [
      'payee-bank-code',
      'payee-agency',
      'payee-account-number',
      'payee-account-digit',
    ]);
    for (const gap of gapsOf(r)) assert.equal(gap.reason, 'missing');
  });

  it('recusa banco em texto livre como inconvertível, não como ausente', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), bank: 'Bradesco S.A.' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['payee-bank-code']);
    assert.equal(reasonFor(r, 'payee-bank-code'), 'unmappable');
  });

  it('aceita código de banco curto e o alinha em 3 dígitos', () => {
    const r = checkPayoutReadiness(candidate({ payee: target({ ...fullAccount(), bank: '1' }) }));
    assert.equal(r.status, 'ready');
  });
});

describe('checkPayoutReadiness — decomposição da agência (CA4)', () => {
  it('separa agência e DV quando o separador está presente', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), agency: '1234-3' }) }),
    );
    assert.equal(r.status, 'ready');
  });

  it('aprova agência sem DV — o layout declara o dígito opcional', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), agency: '12345' }) }),
    );
    assert.equal(r.status, 'ready');
  });

  it('não fabrica DV a partir do último dígito da agência', () => {
    const r = decomposePayeeAccount(target({ ...fullAccount(), agency: '12345' }));
    assert.ok(isOk(r));
    assert.equal(r.value.agency, '12345');
    assert.equal(r.value.agencyDigit, '');
  });

  it('recusa agência que não cabe nas 5 posições do segmento A', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), agency: '123456-7' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-agency'), 'malformed');
  });

  it('recusa agência com caractere não numérico', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), agency: 'AG 1234' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-agency'), 'malformed');
  });
});

describe('checkPayoutReadiness — DV da agência embutido ou divergente (regressão 08/09/2026)', () => {
  it('recusa a agência com o DV colado no número, antes de o arquivo chegar ao banco', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), agency: '12343' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-agency'), 'malformed');
  });

  it('recusa o DV declarado que não fecha o módulo 11, e por motivo PRÓPRIO', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), agency: '1234-5' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-agency'), 'check-digit-mismatch');
  });

  it('NÃO recusa a mesma agência num banco fora do acervo', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...unverifiableBank(), agency: '12343' }) }),
    );
    assert.equal(r.status, 'ready');
  });

  it('NÃO transforma DV ausente em lacuna — G009 declara o campo opcional', () => {
    for (const agency of ['1234', '0920', '12345', '1236', '1007']) {
      const r = checkPayoutReadiness(candidate({ payee: target({ ...fullAccount(), agency }) }));
      assert.equal(r.status, 'ready', agency);
    }
  });

  it('a guarda de largura vive no caminho de PRODUÇÃO, não só na chamada direta', () => {
    const r = decomposePayeeAccount(target({ ...fullAccount(), agency: '1236' }));
    assert.ok(isOk(r));
    assert.equal(r.value.agency, '01236');
    assert.equal(r.value.agencyDigit, '');
  });
});

describe('checkPayoutReadiness — decomposição da conta (CA4)', () => {
  it('aceita o DV embutido na conta, dispensando o campo separado', () => {
    const r = checkPayoutReadiness(
      candidate({
        payee: target({ ...fullAccount(), accountNumber: '123456-0', checkDigit: null }),
      }),
    );
    assert.equal(r.status, 'ready');
  });

  it('aponta o DV da conta quando não há nem embutido nem campo próprio', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), checkDigit: null }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['payee-account-digit']);
  });

  it('aceita DV alfabético X — módulo 11 produz resto 10', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...unverifiableBank(), checkDigit: 'X' }) }),
    );
    assert.equal(r.status, 'ready');
  });

  it('recusa conta que não cabe nas 12 posições do segmento A', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), accountNumber: '1234567890123' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-account-number'), 'malformed');
  });

  it('aceita DV de duas posições e usa a primeira, como o layout manda', () => {
    const r = decomposePayeeAccount(target({ ...unverifiableBank(), checkDigit: '36' }));
    assert.ok(isOk(r));
    assert.equal(r.value.accountDigit, '3');
  });

  it('aceita DV de duas posições embutido na conta — o exemplo 45981-36 do layout', () => {
    const r = decomposePayeeAccount(
      target({ ...unverifiableBank(), accountNumber: '45981-36', checkDigit: null }),
    );
    assert.ok(isOk(r));
    assert.equal(r.value.accountNumber, '000000045981');
    assert.equal(r.value.accountDigit, '3');
  });

  it('recusa DV da conta com mais de duas posições', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), checkDigit: '789' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-account-digit'), 'malformed');
  });

  it('acumula os defeitos em vez de parar no primeiro', () => {
    const r = checkPayoutReadiness(
      candidate({
        payee: target({ bank: 'Itaú', agency: '12345', accountNumber: null, checkDigit: null }),
      }),
    );
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), [
      'payee-bank-code',
      'payee-account-number',
      'payee-account-digit',
    ]);
  });
});

describe('checkPayoutReadiness — dígito verificador por cálculo (#734)', () => {
  it('bloqueia o título quando o dígito não é o que o banco calcula', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), checkDigit: '1' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['payee-account-digit']);
    assert.equal(reasonFor(r, 'payee-account-digit'), 'check-digit-mismatch');
  });

  it('pega o DV da agência copiado no campo da conta — o defeito medido em produção', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), agency: '1234-5', checkDigit: '5' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-account-digit'), 'check-digit-mismatch');
  });

  it('não confunde dígito errado com dígito malformado', () => {
    const errado = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), checkDigit: '1' }) }),
    );
    const malformado = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), checkDigit: '#' }) }),
    );
    assert.equal(reasonFor(errado, 'payee-account-digit'), 'check-digit-mismatch');
    assert.equal(reasonFor(malformado, 'payee-account-digit'), 'malformed');
  });

  it('confere também o DV EMBUTIDO — precedência diz de onde ele vem, não que esteja certo', () => {
    const r = checkPayoutReadiness(
      candidate({
        payee: target({ ...fullAccount(), accountNumber: '123456-1', checkDigit: null }),
      }),
    );
    assert.equal(r.status, 'incomplete');
    assert.equal(reasonFor(r, 'payee-account-digit'), 'check-digit-mismatch');
  });

  it('aceita as duas respostas certas quando o resto é 1', () => {
    for (const digito of ['0', 'P']) {
      const r = checkPayoutReadiness(
        candidate({
          payee: target({ ...fullAccount(), accountNumber: '100008', checkDigit: digito }),
        }),
      );
      assert.equal(r.status, 'ready', `esperava aprovar o DV ${digito}`);
    }
  });

  it('não trata o P do Bradesco como campo malformado', () => {
    const r = decomposePayeeAccount(
      target({ ...fullAccount(), accountNumber: '100008', checkDigit: 'P' }),
    );
    assert.ok(isOk(r));
    assert.equal(r.value.accountDigit, 'P');
  });

  it('não recusa conta de banco cujo algoritmo não conhecemos', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...unverifiableBank(), checkDigit: '1' }) }),
    );
    assert.equal(r.status, 'ready');
  });

  it('banco ilegível não gera lacuna extra de dígito', () => {
    const r = checkPayoutReadiness(
      candidate({ payee: target({ ...fullAccount(), bank: 'Bradesco S.A.' }) }),
    );
    assert.equal(r.status, 'incomplete');
    assert.deepEqual(fieldsOf(r), ['payee-bank-code']);
  });
});
