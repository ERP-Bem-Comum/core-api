import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import {
  duplicateErrorOf,
  findDuplicate,
  identitiesOf,
  identityKeyOf,
  identityReservationsOf,
  normalizeAccessKey,
  normalizeFiscalText,
  type DocumentIdentityInput,
} from '#src/modules/financial/domain/document/document-identity.ts';
import * as DocumentId from '#src/modules/financial/domain/shared/document-id.ts';
import { SupplierRef } from '#src/modules/partners/public-api/refs.ts';
import type { DocumentStatus } from '#src/modules/financial/domain/document/types.ts';

const supplier = (raw: string): SupplierRef => {
  const r = SupplierRef.rehydrate(raw);
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

const AUDITAR = supplier('0b6f3c1e-8d2a-4c5b-9e7f-1a2b3c4d5e6f');
const ALESSANDRA = supplier('7c9d2e4f-1a3b-4d5c-8e6f-2b3c4d5e6f7a');

const ACCESS_KEY = '35261200000000000100550010000012451000012459';
const MASKED_ACCESS_KEY = '3526 1200 0000 0000 0100 5500 1000 0012 4510 0001 2459';

const danfe = (overrides: Partial<DocumentIdentityInput> = {}): DocumentIdentityInput => ({
  id: DocumentId.generate(),
  status: 'Open',
  type: 'DANFE',
  supplier: AUDITAR,
  documentNumber: '1245',
  series: '1',
  accessKey: ACCESS_KEY,
  ...overrides,
});

const nfse = (overrides: Partial<DocumentIdentityInput> = {}): DocumentIdentityInput => ({
  id: DocumentId.generate(),
  status: 'Open',
  type: 'NFS-e',
  supplier: ALESSANDRA,
  documentNumber: '14',
  series: '70000',
  accessKey: null,
  ...overrides,
});

describe('normalizeAccessKey', () => {
  it('remove espaços e máscara, deixando só os 44 dígitos', () => {
    assert.equal(normalizeAccessKey(MASKED_ACCESS_KEY), ACCESS_KEY);
    assert.equal(
      normalizeAccessKey('3526.1200-0000/0000 0100 5500 1000 0012 4510 0001 2459'),
      ACCESS_KEY,
    );
  });
});

describe('normalizeFiscalText', () => {
  it('tira os espaços das pontas e passa para caixa alta; ausente vira vazio', () => {
    assert.equal(normalizeFiscalText('  ab-14 '), 'AB-14');
    assert.equal(normalizeFiscalText(null), '');
  });

  it('tira os zeros à esquerda, sem mexer nos do meio e do fim; só zeros vira 0', () => {
    assert.equal(normalizeFiscalText('00123'), '123');
    assert.equal(normalizeFiscalText(' 001020 '), '1020');
    assert.equal(normalizeFiscalText('00a1'), 'A1');
    assert.equal(normalizeFiscalText('000'), '0');
    assert.equal(normalizeFiscalText('0'), '0');
  });
});

describe('identitiesOf', () => {
  it('DANFE com chave tem a chave de acesso e o quarteto, a chave primeiro', () => {
    assert.deepEqual(identitiesOf(danfe()), [
      { kind: 'access-key', accessKey: ACCESS_KEY },
      {
        kind: 'supplier-number',
        supplier: AUDITAR,
        type: 'DANFE',
        documentNumber: '1245',
        series: '1',
      },
    ]);
  });

  it('DANFE com chave mascarada tem as mesmas identidades da chave limpa', () => {
    assert.deepEqual(identitiesOf(danfe({ accessKey: MASKED_ACCESS_KEY })), identitiesOf(danfe()));
  });

  it('DANFE com chave mas sem fornecedor tem só a chave', () => {
    assert.deepEqual(identitiesOf(danfe({ status: 'Draft', supplier: null })), [
      { kind: 'access-key', accessKey: ACCESS_KEY },
    ]);
  });

  it('DANFE sem chave tem só o quarteto', () => {
    assert.deepEqual(
      identitiesOf(danfe({ accessKey: null })).map((i) => i.kind),
      ['supplier-number'],
    );
  });

  it('demais tipos são identificados só por fornecedor + tipo + número + série', () => {
    assert.deepEqual(identitiesOf(nfse()), [
      {
        kind: 'supplier-number',
        supplier: ALESSANDRA,
        type: 'NFS-e',
        documentNumber: '14',
        series: '70000',
      },
    ]);
  });

  it('chave de acesso em tipo que não é DANFE não vira identidade', () => {
    assert.deepEqual(
      identitiesOf(nfse({ accessKey: ACCESS_KEY })).map((i) => i.kind),
      ['supplier-number'],
    );
  });

  it('série ausente e série vazia são a mesma série', () => {
    assert.deepEqual(identitiesOf(nfse({ series: null })), identitiesOf(nfse({ series: '' })));
  });

  it('espaços nas pontas e caixa de número e série não mudam a identidade', () => {
    assert.deepEqual(
      identitiesOf(nfse({ documentNumber: ' ab14 ', series: ' x1 ' })),
      identitiesOf(nfse({ documentNumber: 'AB14', series: 'X1' })),
    );
  });

  it('zeros à esquerda de número e série não mudam a identidade', () => {
    assert.deepEqual(
      identitiesOf(nfse({ documentNumber: '00123', series: '001' })),
      identitiesOf(nfse({ documentNumber: '123', series: '1' })),
    );
  });

  it('rascunho sem fornecedor, tipo ou número e sem chave não tem identidade', () => {
    assert.deepEqual(identitiesOf(nfse({ status: 'Draft', supplier: null })), []);
    assert.deepEqual(identitiesOf(nfse({ status: 'Draft', type: null })), []);
    assert.deepEqual(identitiesOf(nfse({ status: 'Draft', documentNumber: null })), []);
    assert.deepEqual(identitiesOf(nfse({ status: 'Draft', documentNumber: '  ' })), []);
  });

  it('documento em Refused não tem identidade', () => {
    assert.deepEqual(identitiesOf(danfe({ status: 'Refused' })), []);
  });
});

describe('identityKeyOf', () => {
  it('monta a chave canônica de cada tipo de identidade', () => {
    assert.equal(
      identityKeyOf({ kind: 'access-key', accessKey: ACCESS_KEY }),
      `access-key:${ACCESS_KEY}`,
    );
    assert.equal(
      identityKeyOf({
        kind: 'supplier-number',
        supplier: ALESSANDRA,
        type: 'NFS-e',
        documentNumber: '14',
        series: '70000',
      }),
      `supplier-number:${ALESSANDRA}|NFS-e|14|70000`,
    );
  });

  it('separador dentro do número não faz duas identidades diferentes colidirem', () => {
    const keyOf = (documentNumber: string, series: string): string =>
      identityKeyOf({
        kind: 'supplier-number',
        supplier: AUDITAR,
        type: 'Recibo',
        documentNumber,
        series,
      });

    assert.notEqual(keyOf('1|2', ''), keyOf('1', '2|'));
    assert.notEqual(keyOf('1\\', '|2'), keyOf('1\\|', '2'));
  });
});

describe('identityReservationsOf', () => {
  it('uma reserva por identidade, com o tipo e a chave canônica', () => {
    const doc = danfe();

    assert.deepEqual(
      identityReservationsOf(doc),
      identitiesOf(doc).map((identity) => ({ kind: identity.kind, key: identityKeyOf(identity) })),
    );
    assert.equal(identityReservationsOf(doc).length, 2);
  });

  it('documento em Refused não reserva nada', () => {
    assert.deepEqual(identityReservationsOf(danfe({ status: 'Refused' })), []);
  });

  it('rascunho tem identidade, mas não a reserva', () => {
    const draft = danfe({ status: 'Draft' });

    assert.equal(identitiesOf(draft).length, 2);
    assert.deepEqual(identityReservationsOf(draft), []);
  });
});

describe('duplicateErrorOf', () => {
  it('cada tipo de identidade tem o seu erro', () => {
    assert.equal(duplicateErrorOf('access-key'), 'document-duplicate-access-key');
    assert.equal(duplicateErrorOf('supplier-number'), 'document-duplicate-number');
  });
});

describe('findDuplicate — reprodução do defeito de homologação', () => {
  it('DANFE com chave já lançada é duplicata, apontando o documento existente', () => {
    const existing = danfe();
    const candidate = danfe();

    assert.deepEqual(findDuplicate(candidate, [existing]), {
      error: 'document-duplicate-access-key',
      existingId: existing.id,
    });
  });

  it('chave mascarada é reconhecida como a chave já lançada', () => {
    const existing = danfe();

    assert.equal(
      findDuplicate(danfe({ accessKey: MASKED_ACCESS_KEY }), [existing])?.existingId,
      existing.id,
    );
  });

  it('a chave basta: mesma chave com número e fornecedor diferentes ainda é duplicata', () => {
    const existing = danfe();
    const candidate = danfe({ supplier: ALESSANDRA, documentNumber: '9999', series: '7' });

    assert.equal(findDuplicate(candidate, [existing])?.error, 'document-duplicate-access-key');
  });
});

describe('findDuplicate — DANFE com duas identidades', () => {
  it('DANFE sem chave casa com a DANFE já lançada com chave pelo quarteto', () => {
    const existing = danfe();

    assert.deepEqual(findDuplicate(danfe({ status: 'Draft', accessKey: null }), [existing]), {
      error: 'document-duplicate-number',
      existingId: existing.id,
    });
  });

  it('chave digitada errada com o mesmo emitente, número e série ainda é duplicata', () => {
    const existing = danfe();
    const wrongKey = `${ACCESS_KEY.slice(0, 43)}0`;

    assert.equal(
      findDuplicate(danfe({ accessKey: wrongKey }), [existing])?.error,
      'document-duplicate-number',
    );
  });

  it('chave e quarteto casando com documentos diferentes: vale a chave', () => {
    const byNumber = danfe({ accessKey: `${ACCESS_KEY.slice(0, 43)}0` });
    const byKey = danfe({ supplier: ALESSANDRA, documentNumber: '9999' });

    assert.deepEqual(findDuplicate(danfe(), [byNumber, byKey]), {
      error: 'document-duplicate-access-key',
      existingId: byKey.id,
    });
  });
});

describe('findDuplicate — documentos sem chave', () => {
  it('número com caixa e espaços diferentes é o mesmo número', () => {
    const existing = nfse({ documentNumber: 'ab-14', series: 'x' });

    assert.equal(
      findDuplicate(nfse({ documentNumber: ' AB-14', series: 'X ' }), [existing])?.existingId,
      existing.id,
    );
  });

  const cases = [
    { type: 'NFS-e', documentNumber: '14', series: '70000', supplier: ALESSANDRA },
    { type: 'RPA', documentNumber: '300', series: '1', supplier: ALESSANDRA },
    { type: 'Fatura', documentNumber: '4564', series: null, supplier: AUDITAR },
    { type: 'Recibo', documentNumber: '9001', series: 'QA', supplier: AUDITAR },
  ] as const;

  for (const c of cases) {
    it(`${c.type} ${c.documentNumber}/${c.series ?? '—'} do mesmo fornecedor é duplicata`, () => {
      const existing = nfse(c);

      assert.deepEqual(findDuplicate(nfse(c), [existing]), {
        error: 'document-duplicate-number',
        existingId: existing.id,
      });
    });
  }

  it('mudar só a forma de pagamento não torna o documento diferente', () => {
    const existing = { ...nfse(), paymentMethod: 'PIX' as const };
    const candidate = { ...nfse(), paymentMethod: 'TED' as const };

    assert.equal(findDuplicate(candidate, [existing])?.error, 'document-duplicate-number');
  });
});

describe('findDuplicate — casos que NÃO são duplicidade', () => {
  it('o mesmo número e série de outro fornecedor', () => {
    assert.equal(findDuplicate(nfse({ supplier: AUDITAR }), [nfse()]), null);
  });

  it('o mesmo número, mesmo fornecedor, série diferente', () => {
    assert.equal(findDuplicate(nfse({ series: '70001' }), [nfse()]), null);
  });

  it('o mesmo número, mesmo fornecedor, tipo RPA', () => {
    assert.equal(findDuplicate(nfse({ type: 'RPA' }), [nfse()]), null);
  });

  it('DANFE com chave diferente e outro número', () => {
    const otherKey = `${ACCESS_KEY.slice(0, 43)}0`;

    assert.equal(
      findDuplicate(danfe({ accessKey: otherKey, documentNumber: '1246' }), [danfe()]),
      null,
    );
  });

  it('editar um documento existente não acusa duplicidade com ele mesmo', () => {
    const existing = danfe();

    assert.equal(findDuplicate({ ...existing }, [existing]), null);
  });

  it('candidato sem identidade nunca é duplicata', () => {
    assert.equal(findDuplicate(nfse({ status: 'Draft', supplier: null }), [nfse()]), null);
  });

  it('sem documentos existentes não há duplicata', () => {
    assert.equal(findDuplicate(danfe(), []), null);
  });
});

describe('findDuplicate — status do documento já lançado', () => {
  const blocking: readonly DocumentStatus[] = [
    'Open',
    'Approved',
    'Transmitted',
    'Paid',
    'PartiallyReconciled',
    'Reconciled',
  ];

  for (const status of blocking) {
    it(`existente em ${status} bloqueia o novo lançamento`, () => {
      assert.equal(
        findDuplicate(danfe(), [danfe({ status })])?.error,
        'document-duplicate-access-key',
      );
    });
  }

  for (const status of ['Draft', 'Refused'] as const) {
    it(`existente em ${status} não bloqueia o novo lançamento`, () => {
      assert.equal(findDuplicate(danfe(), [danfe({ status })]), null);
    });
  }

  it('um Refused e um Open com a mesma chave: aponta o Open', () => {
    const open = danfe();

    assert.equal(findDuplicate(danfe(), [danfe({ status: 'Refused' }), open])?.existingId, open.id);
  });
});
