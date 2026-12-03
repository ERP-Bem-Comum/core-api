import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import type { CnabTranslateError } from '#src/modules/financial/application/ports/cnab-remittance-translator.ts';
import type {
  PayeePaymentTarget,
  PayoutCandidate,
  PayoutReadiness,
} from '#src/modules/financial/domain/payout/types.ts';
import { checkPayoutReadiness } from '#src/modules/financial/domain/payout/payout-readiness.ts';

const BARCODE = '23791234500000150000123456789012345678901234';

const target = (over: Partial<PayeePaymentTarget> = {}): PayeePaymentTarget => ({
  bank: '237',
  agency: '1234',
  accountNumber: '567890',
  checkDigit: '0',
  pixKey: null,
  document: '11222333000181',
  ...over,
});

const candidate = (over: Partial<PayoutCandidate>): PayoutCandidate => ({
  paymentMethod: 'TED',
  paymentDetail: null,
  payee: target(),
  ...over,
});

const readinessOf = (over: Partial<PayoutCandidate>): PayoutReadiness =>
  checkPayoutReadiness(candidate(over));

/**
 * O que o pré-voo faz com o título que o emissor recusaria.
 *
 * `preflight`   — barra o título antes do NSA. `probe` demonstra, executando.
 * `file-scope`  — a recusa não é do TÍTULO, é do arquivo ou do cedente. O pré-voo é por título e não
 *                 tem onde vê-la; anteciparia perguntando outra coisa, em outro lugar.
 * `schema`      — a guarda existe no emissor, mas o estado NÃO é alcançável por dado: a coluna que o
 *                 alimenta é `NOT NULL` e a borda recusa vazio. É defesa em profundidade, não dívida.
 *                 Exige a citação da coluna, porque a afirmação tem prazo — ela deixa de valer no dia
 *                 em que alguém afrouxar o schema.
 * `gap`         — o emissor recusa e o pré-voo aprova, com dado ALCANÇÁVEL. Declarado, com issue: é
 *                 dívida conhecida, não omissão. Entrada nova aqui exige issue ABERTA.
 */
type Coverage =
  | Readonly<{ kind: 'preflight'; probe: () => void }>
  | Readonly<{ kind: 'file-scope'; why: string }>
  | Readonly<{ kind: 'schema'; why: string }>
  | Readonly<{ kind: 'gap'; why: string; issue: string }>;

const blocks = (readiness: PayoutReadiness, hint: string): void => {
  assert.notEqual(
    readiness.status,
    'ready',
    `o pré-voo aprovou o que o emissor recusa (${hint}) — a recusa chegaria com o NSA já queimado`,
  );
};

const COVERAGE: Record<CnabTranslateError, Coverage> = {
  'cnab-pix-key-unrepresentable': {
    kind: 'preflight',
    probe: () => {
      blocks(
        readinessOf({
          paymentMethod: 'PIX',
          payee: target({ pixKey: { keyType: 'email', key: 'k'.repeat(100) } }),
        }),
        'chave Pix acima de 99 posições (G101)',
      );
    },
  },
  'cnab-pix-key-type-unsupported': {
    kind: 'preflight',
    probe: () => {
      blocks(
        readinessOf({
          paymentMethod: 'PIX',
          payee: target({ pixKey: { keyType: 'iban', key: 'BR1234567890' } }),
        }),
        'tipo de chave fora do domínio G100',
      );
    },
  },
  'cnab-inscription-alphanumeric-unsupported': {
    kind: 'preflight',
    probe: () => {
      blocks(
        readinessOf({ payee: target({ document: '12ABC34501DE35' }) }),
        'CNPJ alfanumérico num campo que o layout declara Num (ADR-0044)',
      );
    },
  },
  'cnab-launch-form-unsupported': {
    kind: 'preflight',
    probe: () => {
      assert.equal(
        readinessOf({ paymentMethod: 'GuiaRecolhimento', paymentDetail: BARCODE }).status,
        'no-issuer',
        'a rota sem emissor deveria sair como `no-issuer`, e não aprovada',
      );
    },
  },

  'cnab-convenio-missing': {
    kind: 'file-scope',
    why: 'convênio é do cedente e vive na configuração da conta, não no título (#804)',
  },
  'cnab-convenio-overflow': {
    kind: 'file-scope',
    why: 'mesma origem do anterior — acima de 6 posições o banco trunca e processa sob outro contrato',
  },
  'cnab-file-name-failed': {
    kind: 'file-scope',
    why: 'o nome do arquivo é derivado do NSA e da data, e nenhum dos dois existe antes da geração',
  },
  'cnab-malformed-file': {
    kind: 'file-scope',
    why: 'veredito do `remittance-inspector` sobre o arquivo MONTADO — por definição, não há arquivo no pré-voo',
  },
  'cnab-translation-failed': {
    kind: 'file-scope',
    why: 'desfecho genérico do montador; não nomeia campo, então não há o que antecipar por título',
  },
  'cnab-pix-requires-exclusive-file': {
    kind: 'file-scope',
    why: 'regra de SELEÇÃO (Pix sai em remessa exclusiva); uma régua por título não enxerga os vizinhos',
  },

  'cnab-billet-party-unidentified': {
    kind: 'schema',
    why: '`name` é NOT NULL em todas as tabelas de parceiro e a borda recusa vazio (`.min(1)`)',
  },
};

describe('#948 CA3 — toda recusa do emissor tem resposta do pré-voo', () => {
  it('as variantes classificadas como cobertas realmente bloqueiam o título', () => {
    for (const [error, coverage] of Object.entries(COVERAGE)) {
      if (coverage.kind !== 'preflight') continue;
      assert.doesNotThrow(() => {
        coverage.probe();
      }, `${error}: a sonda do pré-voo falhou`);
    }
  });

  it('toda dívida declarada aponta uma issue', () => {
    for (const [error, coverage] of Object.entries(COVERAGE)) {
      if (coverage.kind !== 'gap') continue;
      assert.match(
        coverage.issue,
        /^https:\/\/github\.com\/ERP-Bem-Comum\/core-api\/issues\/\d+$/,
        `${error}: dívida declarada sem issue rastreável`,
      );
    }
  });

  it('toda defesa declarada como inalcançável cita o que a sustenta', () => {
    for (const [error, coverage] of Object.entries(COVERAGE)) {
      if (coverage.kind !== 'schema') continue;
      assert.match(
        coverage.why,
        /NOT NULL|min\(1\)/,
        `${error}: alegou inalcançável sem citar coluna ou validação`,
      );
    }
  });

  it('a rede não fica sem sondas executáveis', () => {
    const probed = Object.values(COVERAGE).filter((c) => c.kind === 'preflight');
    assert.ok(probed.length >= 4, `só ${probed.length} variantes executam o pré-voo`);
  });
});
