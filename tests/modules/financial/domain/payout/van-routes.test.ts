import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import { exhaustiveStringUnion } from '#src/shared/primitives/exhaustive.ts';
import { checkPayoutReadiness } from '#src/modules/financial/domain/payout/payout-readiness.ts';
import { hasRemittanceIssuer } from '#src/modules/financial/domain/payout/van-routes.ts';
import type { PayoutCandidate, VanRoute } from '#src/modules/financial/domain/payout/types.ts';
import { batchProfileFor } from '#src/modules/financial/adapters/cnab/batch-profile.ts';
import type { ProfiledPayment } from '#src/modules/financial/adapters/cnab/batch-profile.ts';

const ALL_ROUTES = exhaustiveStringUnion<VanRoute>()([
  'pix',
  'transfer',
  'billet',
  'tax-guide',
] as const);

const CEDENTE_BANK = '237';

const BARCODE = '23791234500000150000123456789012345678901234';

const PAYEE_BANK = '001';

const PAYEE_DOCUMENT = '11222333000181';

const PAYLOADS: Readonly<
  Record<VanRoute, Readonly<{ candidate: PayoutCandidate; profiled: ProfiledPayment }>>
> = {
  pix: {
    candidate: {
      paymentMethod: 'PIX',
      paymentDetail: null,
      payee: {
        bank: PAYEE_BANK,
        agency: '1234-5',
        accountNumber: '123456',
        checkDigit: '0',
        pixKey: { keyType: 'email', key: 'a@b.com' },
        document: PAYEE_DOCUMENT,
      },
    },
    profiled: { route: 'pix' },
  },
  transfer: {
    candidate: {
      paymentMethod: 'TED',
      paymentDetail: null,
      payee: {
        bank: PAYEE_BANK,
        agency: '1234-5',
        accountNumber: '123456',
        checkDigit: '0',
        pixKey: null,
        document: PAYEE_DOCUMENT,
      },
    },
    profiled: { route: 'transfer', payeeBankCode: PAYEE_BANK },
  },
  billet: {
    candidate: {
      paymentMethod: 'Boleto',
      paymentDetail: BARCODE,
      payee: {
        bank: null,
        agency: null,
        accountNumber: null,
        checkDigit: null,
        pixKey: null,
        document: PAYEE_DOCUMENT,
      },
    },
    profiled: { route: 'billet', barcode: BARCODE },
  },
  'tax-guide': {
    candidate: { paymentMethod: 'GuiaRecolhimento', paymentDetail: BARCODE, payee: null },
    profiled: { route: 'tax-guide' },
  },
};

describe('rotas com emissor — a régua do pré-voo e a do emissor são a mesma (#837)', () => {
  for (const route of ALL_ROUTES) {
    it(`${route}: com cadastro completo, o pré-voo aprova exatamente quando o emissor aceita`, () => {
      const { candidate, profiled } = PAYLOADS[route];

      const readiness = checkPayoutReadiness(candidate);
      const profile = batchProfileFor(profiled, CEDENTE_BANK);

      assert.equal(
        readiness.status === 'ready',
        profile.ok,
        `pré-voo (${readiness.status}) e emissor (${profile.ok ? 'ok' : profile.error}) discordam ` +
          `sobre a rota ${route} — é a divergência que a #837 fechou`,
      );
    });

    it(`${route}: a recusa dos dois lados é "rota sem emissor", não outro defeito`, () => {
      const { candidate, profiled } = PAYLOADS[route];

      const readiness = checkPayoutReadiness(candidate);
      const profile = batchProfileFor(profiled, CEDENTE_BANK);
      const expected = hasRemittanceIssuer(route);

      assert.equal(
        profile.ok ? null : profile.error,
        expected ? null : 'remittance-launch-form-unsupported',
        `emissor recusou ${route} pelo motivo errado`,
      );

      assert.equal(
        readiness.status,
        expected ? 'ready' : 'no-issuer',
        `pré-voo classificou ${route} com status que não corresponde à recusa do emissor`,
      );
    });
  }

  it('a fonte particiona as rotas, e a partição é a que os dois lados praticam', () => {
    const withIssuer = ALL_ROUTES.filter((r) => hasRemittanceIssuer(r));
    const withoutIssuer = ALL_ROUTES.filter((r) => !hasRemittanceIssuer(r));

    assert.equal(
      withIssuer.length + withoutIssuer.length,
      ALL_ROUTES.length,
      'toda rota tem de cair de um lado da partição',
    );

    for (const route of withIssuer) {
      assert.ok(
        batchProfileFor(PAYLOADS[route].profiled, CEDENTE_BANK).ok,
        `${route} está na fonte como tendo emissor, mas o emissor a recusa`,
      );
      assert.equal(
        checkPayoutReadiness(PAYLOADS[route].candidate).status,
        'ready',
        `${route} está na fonte como tendo emissor, mas o pré-voo não a aprova`,
      );
    }

    for (const route of withoutIssuer) {
      assert.equal(
        checkPayoutReadiness(PAYLOADS[route].candidate).status,
        'no-issuer',
        `${route} não tem emissor na fonte, mas o pré-voo não diz isso ao operador`,
      );
    }
  });

  it('rota sem emissor E sem dado aponta o dado que falta, não a ausência de emissor', () => {
    const semCodigoDeBarras = checkPayoutReadiness({
      paymentMethod: 'GuiaRecolhimento',
      paymentDetail: null,
      payee: null,
    });

    assert.equal(semCodigoDeBarras.status, 'incomplete');
    assert.deepEqual(
      semCodigoDeBarras.status === 'incomplete' ? semCodigoDeBarras.gaps.map((g) => g.field) : [],
      ['payment-detail'],
      'a lacuna de cadastro tem de sobreviver à ausência de emissor: ela não caduca, a outra sim',
    );
  });

  it('fora da VAN não vira "sem emissor" — um é definitivo, o outro é transitório', () => {
    const cambio = checkPayoutReadiness({
      paymentMethod: 'Cambio',
      paymentDetail: null,
      payee: null,
    });
    assert.equal(cambio.status, 'out-of-van');
  });
});
