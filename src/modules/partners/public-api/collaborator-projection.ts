import { type Result, ok, err } from '#src/shared/primitives/result.ts';
import * as PlainDate from '#src/shared/kernel/plain-date.ts';
import type { PlainDate as PlainDateType } from '#src/shared/kernel/plain-date.ts';
import type { Clock } from '#src/shared/ports/clock.ts';
import type { Collaborator } from '#src/modules/partners/domain/collaborator/types.ts';
import { openPartnersMysql } from '../adapters/persistence/drivers/mysql-driver.ts';
import { createDrizzleCollaboratorReader } from '../adapters/persistence/repos/collaborator-reader.drizzle.ts';
import { completedYears } from './completed-years.ts';
import { generationIdOf } from './generation.ts';

export type CollaboratorTeamProjection = Readonly<{
  id: string;
  name: string;
  program: string | null;
  role: string;
  employmentRelationship: string;
  startOfContract: string;
  registrationStatus: string;
  active: boolean;
  education: string | null;
  experienceInPublicSector: boolean | null;
  genderIdentity: string | null;
  race: string | null;
  /** Idade DERIVADA: anos completos em `today`. `dateOfBirth` morre neste mapper e nao cruza a borda. */
  age: number | null;
  /**
   * Geracao DERIVADA do ANO de nascimento (recorte Pew — #1055). CODIGO, nunca `null`: sem data de
   * nascimento -> `'NA'`. Nem a data nem o ano cruzam a borda, so o codigo (LGPD, igual a `age`).
   */
  generation: string;
  /**
   * Pessoa com Deficiência (spec 131 do web-app): resposta (`SIM`/`NAO`/`PREFIRO_NAO_RESPONDER`, ou
   * `null` = não respondeu) e os tipos marcados, como CÓDIGOS. O texto livre de "Outra" não cruza a
   * borda — o relatório filtra e conta por tipo, não lê o relato.
   */
  pwdAnswer: string | null;
  pwdTypes: readonly string[];
}>;

export type CollaboratorProjectionReader = Readonly<{
  list: () => Promise<Result<readonly CollaboratorTeamProjection[], string>>;
  close: () => Promise<void>;
}>;

/** Anos completos em `today`; `null` sem data de nascimento ou com `Date` inválido. */
const ageAt = (birth: Date | null, today: PlainDateType): number | null => {
  if (birth === null) return null;
  const birthDate = PlainDate.fromDate(birth);
  return birthDate.ok ? completedYears(birthDate.value, today) : null;
};

/**
 * Mapper PURO do agregado para a projecao "Equipe ABC". A data de referencia da idade entra por
 * parametro (vem de `Clock.today()` na composicao) - nunca `Date.now()` aqui.
 */
export const toTeamProjection = (
  c: Collaborator,
  today: PlainDateType,
): CollaboratorTeamProjection => ({
  id: String(c.id),
  name: c.name,
  program: null,
  role: c.role,
  employmentRelationship: c.employmentRelationship,
  startOfContract: c.startOfContract.toISOString().slice(0, 10),
  registrationStatus: c.registrationStatus,
  active: c.status === 'Active',
  education: c.education,
  experienceInPublicSector: c.experienceInThePublicSector,
  genderIdentity: c.genderIdentity,
  race: c.race,
  age: ageAt(c.dateOfBirth, today),
  generation: generationIdOf(c.dateOfBirth),
  pwdAnswer: c.pwd?.answer ?? null,
  pwdTypes: c.pwd?.answer === 'SIM' ? [...c.pwd.types] : [],
});

export const openCollaboratorProjectionReader = async (
  opts: Readonly<{ connectionString: string; clock: Clock }>,
): Promise<Result<CollaboratorProjectionReader, string>> => {
  const handleR = await openPartnersMysql({
    connectionString: opts.connectionString,
    applyMigrations: false,
  });
  if (!handleR.ok) return err(handleR.error);
  const handle = handleR.value;
  const reader = createDrizzleCollaboratorReader(handle);

  return ok({
    list: async () => {
      const listed = await reader.list();
      if (!listed.ok) return err(listed.error);
      const today = opts.clock.today();
      return ok(listed.value.map(({ collaborator }) => toTeamProjection(collaborator, today)));
    },
    close: async () => handle.close(),
  });
};
