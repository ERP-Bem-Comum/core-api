import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';

import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import type { PlainDate as PlainDateType } from '#src/shared/kernel/plain-date.ts';
import * as CollaboratorId from '#src/modules/partners/domain/collaborator/collaborator-id.ts';
import * as Collaborator from '#src/modules/partners/domain/collaborator/collaborator.ts';
import type { Collaborator as CollaboratorType } from '#src/modules/partners/domain/collaborator/types.ts';
import * as Projection from '#src/modules/partners/public-api/collaborator-projection.ts';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const START = new Date('2025-02-01T00:00:00.000Z');

/** Data de referência do cálculo — injetada, jamais `Date.now()`. */
const today = (iso: string): PlainDateType => {
  const d = PlainDate.from(iso);
  assert.ok(d.ok, `fixture inválida: ${iso}`);
  return d.value;
};

const CURRENT_TEN_KEYS = [
  'id',
  'name',
  'program',
  'role',
  'employmentRelationship',
  'startOfContract',
  'registrationStatus',
  'active',
  'education',
  'experienceInPublicSector',
];

const NEW_KEYS = ['genderIdentity', 'race', 'age', 'generation', 'pwdAnswer', 'pwdTypes'];

/** Colaborador em pré-cadastro: campos pessoais todos null. */
const makeActive = (): CollaboratorType => {
  const r = Collaborator.register({
    id: CollaboratorId.generate(),
    name: 'Maria Silva',
    email: 'maria.silva@bemcomum.org',
    cpf: '111.444.777-35',
    occupationArea: 'PARC',
    role: 'Educadora',
    startOfContract: START,
    employmentRelationship: 'CLT',
    registeredAt: NOW,
  });
  assert.ok(r.ok, `fixture inválida: ${r.ok ? '' : r.error}`);
  return r.value.collaborator;
};

const DEFAULT_BIRTH = new Date('1990-05-10T00:00:00.000Z');

/** Cadastro completo. `dateOfBirth` parametrizável para exercitar o corte do aniversário. */
const makeComplete = (dateOfBirth: Date | null = DEFAULT_BIRTH): CollaboratorType => {
  const r = Collaborator.completeRegistration(
    makeActive(),
    {
      rg: '12.345.678-9',
      dateOfBirth,
      genderIdentity: 'MULHER_CIS',
      genderIdentityDescription: null,
      race: 'PARDO',
      education: 'ENSINO_SUPERIOR',
      foodCategory: 'ONIVORO',
      foodCategoryDescription: null,
      completeAddress: 'Rua das Flores 123',
      telephone: '11999998888',
      emergencyContactName: 'João Silva',
      emergencyContactTelephone: '11988887777',
      allergies: null,
      biography: null,
      experienceInThePublicSector: true,
    },
    NOW,
  );
  assert.ok(r.ok, `fixture inválida: ${r.ok ? '' : r.error}`);
  return r.value.collaborator;
};

describe('partners/public-api — toTeamProjection (REPORTS-TEAM-DEMOGRAPHIC-COLUMNS)', () => {
  it('CA1: projeta genderIdentity e race do colaborador', () => {
    const collaborator = makeComplete();

    const p = Projection.toTeamProjection(collaborator, today('2026-06-01'));

    assert.equal(p.genderIdentity, 'MULHER_CIS');
    assert.equal(p.race, 'PARDO');
  });

  it('#1055: projeta a geração derivada do ano de nascimento (nunca null)', () => {
    const complete = makeComplete();
    const semData = makeActive();

    const p = Projection.toTeamProjection(complete, today('2026-06-01'));
    const semDataP = Projection.toTeamProjection(semData, today('2026-06-01'));

    assert.equal(p.generation, 'MILLENNIAL');
    assert.equal(semDataP.generation, 'NA', 'sem data de nascimento → NA, nunca null');
  });

  it('spec 131: PcD sai como códigos, sem o texto de "Outra"; sem resposta → null e sem tipos', () => {
    const answered: CollaboratorType = {
      ...makeComplete(),
      pwd: { answer: 'SIM', types: ['TEA', 'OUTRA'], otherDescription: 'relato pessoal' },
    };

    const p = Projection.toTeamProjection(answered, today('2026-06-01'));
    const none = Projection.toTeamProjection(makeActive(), today('2026-06-01'));

    assert.equal(p.pwdAnswer, 'SIM');
    assert.deepEqual(p.pwdTypes, ['TEA', 'OUTRA']);
    assert.ok(!JSON.stringify(p).includes('relato pessoal'), 'o relato não cruza a borda');
    assert.equal(none.pwdAnswer, null);
    assert.deepEqual(none.pwdTypes, []);
  });

  it('CA2: aniversário JÁ feito no ano → anos completos', () => {
    const collaborator = makeComplete();

    const p = Projection.toTeamProjection(collaborator, today('2026-06-01'));

    assert.equal(p.age, 36);
  });

  it('CA2: aniversário AINDA NÃO feito no ano → conta a idade menor', () => {
    const collaborator = makeComplete();

    const p = Projection.toTeamProjection(collaborator, today('2026-05-09'));

    assert.equal(p.age, 35, 'na véspera do aniversário ainda tem a idade anterior');
  });

  it('CA2: exatamente no dia do aniversário → já conta o ano', () => {
    const collaborator = makeComplete();

    const p = Projection.toTeamProjection(collaborator, today('2026-05-10'));

    assert.equal(p.age, 36);
  });

  it('CA2: mês anterior ao de nascimento → idade menor', () => {
    const collaborator = makeComplete();

    const p = Projection.toTeamProjection(collaborator, today('2026-04-30'));

    assert.equal(p.age, 35);
  });

  it('CA2: nascido em 29/02 e ano de referência não-bissexto → conta em 01/03', () => {
    const collaborator = makeComplete(new Date('2000-02-29T00:00:00.000Z'));

    const emFevereiro = Projection.toTeamProjection(collaborator, today('2026-02-28'));
    const emMarco = Projection.toTeamProjection(collaborator, today('2026-03-01'));

    assert.equal(emFevereiro.age, 25, '28/02 de ano não-bissexto ainda não completou');
    assert.equal(emMarco.age, 26);
  });

  it('CA2: date_of_birth nulo → age null', () => {
    const collaborator = makeComplete(null);

    const p = Projection.toTeamProjection(collaborator, today('2026-06-01'));

    assert.equal(p.age, null);
  });

  it('date_of_birth inválido (Date NaN) → age null, nunca NaN', () => {
    const fromCorruptRow: CollaboratorType = {
      ...makeComplete(),
      dateOfBirth: new Date('invalid'),
    };
    const p = Projection.toTeamProjection(fromCorruptRow, today('2026-06-01'));
    assert.equal(p.age, null);
  });

  it('CA2: a data de referência é INJETADA — mudar o "hoje" muda a idade', () => {
    const collaborator = makeComplete();

    const em2026 = Projection.toTeamProjection(collaborator, today('2026-06-01'));
    const em2030 = Projection.toTeamProjection(collaborator, today('2030-06-01'));

    assert.equal(em2030.age! - em2026.age!, 4, 'a função é pura: idade varia só com o "hoje"');
  });

  it('CA3: a projeção NÃO expõe dateOfBirth', () => {
    const collaborator = makeComplete();

    const keys = Object.keys(Projection.toTeamProjection(collaborator, today('2026-06-01')));

    assert.equal(keys.includes('dateOfBirth'), false, 'só a idade cruza a public-api');
    assert.equal(keys.includes('birthDate'), false);
  });

  it('CA4: sem race/genderIdentity → null, nunca string vazia', () => {
    const collaborator = makeActive();

    const p = Projection.toTeamProjection(collaborator, today('2026-06-01'));

    assert.equal(p.genderIdentity, null);
    assert.equal(p.race, null);
    assert.equal(p.age, null);
    assert.notEqual(p.genderIdentity, '', 'string vazia é valor inventado');
    assert.notEqual(p.race, '');
  });

  it('CA6: regressão zero — os 10 campos atuais seguem idênticos', () => {
    const collaborator = makeComplete();

    const p = Projection.toTeamProjection(collaborator, today('2026-06-01'));

    assert.equal(p.name, 'Maria Silva');
    assert.equal(p.role, 'Educadora');
    assert.equal(p.employmentRelationship, 'CLT');
    assert.equal(p.startOfContract, '2025-02-01', 'date-only YYYY-MM-DD');
    assert.equal(p.registrationStatus, 'Complete');
    assert.equal(p.active, true);
    assert.equal(p.program, null, 'programa não existe no core-api → null');
    assert.equal(p.education, 'ENSINO_SUPERIOR');
    assert.equal(p.experienceInPublicSector, true);
  });

  it('CA6: a projeção tem EXATAMENTE 14 chaves (10 atuais + 4 novas)', () => {
    const collaborator = makeComplete();

    const keys = [
      ...Object.keys(Projection.toTeamProjection(collaborator, today('2026-06-01'))),
    ].sort();

    assert.deepEqual(keys, [...CURRENT_TEN_KEYS, ...NEW_KEYS].sort());
  });
});
