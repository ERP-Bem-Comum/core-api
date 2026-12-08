import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  writeErrorStatus,
  toPublicCode,
  toPublicMessage,
} from '#src/modules/financial/adapters/http/error-mapping.ts';

describe('error-mapping — status HTTP por slug (#52)', () => {
  const cases: readonly (readonly [string, number])[] = [
    ['document-not-found', 404],
    ['timeline-document-not-found', 404],
    ['document-version-conflict', 409],
    ['invalid-state-transition', 409],
    ['partner-ref-invalid', 400],
    ['user-ref-invalid', 400],
    ['financial-ref-invalid', 400],
    ['document-id-invalid', 400],
    ['net-value-not-positive', 422],
    ['document-incomplete', 422],
    ['document-repository-failure', 503],
    ['timeline-repository-failure', 503],
    ['outbox-append-failed', 503],
  ];
  for (const [slug, status] of cases) {
    it(`${slug} → ${status}`, () => {
      assert.equal(writeErrorStatus(slug), status);
    });
  }
});

describe('error-mapping — code público (#52)', () => {
  const cases: readonly (readonly [string, string])[] = [
    ['document-not-found', 'not-found'],
    ['timeline-document-not-found', 'not-found'],
    ['document-version-conflict', 'conflict'],
    ['invalid-state-transition', 'conflict'],
    ['partner-ref-invalid', 'bad-request'],
    ['user-ref-invalid', 'bad-request'],
    ['document-id-invalid', 'bad-request'],
    ['net-value-not-positive', 'unprocessable'],
    ['document-incomplete', 'unprocessable'],
    ['document-repository-failure', 'internal'],
    ['timeline-repository-failure', 'internal'],
  ];
  for (const [slug, code] of cases) {
    it(`${slug} → ${code}`, () => {
      assert.equal(toPublicCode(slug), code);
    });
  }
});

describe('error-mapping — mensagem PT-BR nunca vaza o slug (#52)', () => {
  const slugs = [
    'document-version-conflict',
    'document-not-found',
    'invalid-state-transition',
    'document-incomplete',
    'partner-ref-invalid',
    'net-value-not-positive',
  ];
  for (const slug of slugs) {
    it(`${slug} tem mensagem PT-BR ≠ slug`, () => {
      const msg = toPublicMessage(slug);
      assert.ok(msg.length > 0, 'mensagem não pode ser vazia');
      assert.notEqual(msg, slug, 'mensagem não pode ser o slug interno');
    });
  }
});

describe('error-mapping — as lacunas da conta-cedente têm mensagem própria (#856)', () => {
  const slugs = [
    'cedente-agency-missing',
    'cedente-agency-malformed',
    'cedente-agency-digit-malformed',
    'cedente-inscription-missing',
    'cedente-inscription-alphanumeric',
  ];

  for (const slug of slugs) {
    it(`${slug} tem mensagem PT-BR ≠ slug`, () => {
      const msg = toPublicMessage(slug);
      assert.ok(msg.length > 0, 'mensagem não pode ser vazia');
      assert.notEqual(msg, slug, 'mensagem não pode ser o slug interno');
      assert.notEqual(
        msg,
        toPublicMessage('slug-que-nao-existe-no-mapa'),
        'slug sem entrada cai no fallback genérico e não diz o que corrigir',
      );
    });
  }

  it('as mensagens são DISTINTAS entre si', () => {
    const messages = new Set(slugs.map((s) => toPublicMessage(s)));
    assert.equal(messages.size, slugs.length);
  });
});

describe('error-mapping — os dois conflitos de título falam de operações diferentes', () => {
  const PAYMENT = 'payable-payment-conflict';
  const RESCHEDULE = 'payable-reschedule-conflict';

  it('ambos são 409 — conflito de estado, não erro de dado', () => {
    assert.equal(writeErrorStatus(PAYMENT), 409);
    assert.equal(writeErrorStatus(RESCHEDULE), 409);
  });

  it('ambos expõem o mesmo code público — o front distingue pelo fluxo, não pelo code', () => {
    assert.equal(toPublicCode(PAYMENT), toPublicCode(RESCHEDULE));
  });

  it('as mensagens ao operador são DISTINTAS', () => {
    const paymentMsg = toPublicMessage(PAYMENT);
    const rescheduleMsg = toPublicMessage(RESCHEDULE);

    assert.notEqual(
      paymentMsg,
      rescheduleMsg,
      'baixa e reagendamento pedem ações diferentes do operador; uma frase só não diz o que fazer em nenhuma',
    );
  });

  it('nenhuma das duas caiu no fallback genérico do code', () => {
    const genericForConflict = toPublicMessage('slug-que-nao-existe-no-mapa-de-conflito');
    assert.notEqual(toPublicMessage(PAYMENT), genericForConflict);
    assert.notEqual(toPublicMessage(RESCHEDULE), genericForConflict);
  });
});
