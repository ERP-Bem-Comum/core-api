import process from 'node:process';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { eq } from 'drizzle-orm';

import { openAuthMysql } from '#src/modules/auth/adapters/persistence/drivers/mysql-driver.ts';
import { makeArgon2PasswordHasher } from '#src/modules/auth/adapters/crypto/password-hasher.argon2.ts';
import * as PasswordPolicy from '#src/modules/auth/domain/credential/password-policy.ts';
import {
  syncPermissionCatalog,
  ADMIN_ROLE_NAME,
} from '#src/modules/auth/public-api/sync-permissions.ts';
import * as schema from '#src/modules/auth/adapters/persistence/schemas/mysql.ts';
import * as Email from '#src/modules/auth/domain/identity/email.ts';
import * as Cpf from '#src/modules/auth/domain/identity/cpf.ts';
import * as Telephone from '#src/modules/auth/domain/identity/telephone.ts';

/** Normaliza CPF: extrai so digitos, trunca em 11. */
const normalizeCpf = (raw: string): string => raw.replace(/\D/g, '').slice(0, 11);

/** Normaliza telefone: extrai so digitos, trunca em 13. */
const normalizeTelephone = (raw: string): string => raw.replace(/\D/g, '').slice(0, 13);

type EnvConfig = Readonly<{
  databaseUrl: string;
  adminEmail: string;
  adminPassword: string;
  adminName: string;
  adminCpf: string;
  adminPhone: string;
}>;

type EnvError =
  | 'env-missing-AUTH_DATABASE_URL'
  | 'env-missing-ADMIN_EMAIL'
  | 'env-missing-ADMIN_PASSWORD'
  | 'env-missing-ADMIN_NAME'
  | 'env-missing-ADMIN_CPF'
  | 'env-missing-ADMIN_PHONE';

/**
 * Valida e coleta as env vars obrigatorias.
 * Retorna { ok: true, value } ou { ok: false, errors } com TODAS as ausentes de uma vez.
 *
 * Coleta TODOS os erros antes de retornar (fail-all, nao fail-first) para que o operador
 * veja de uma vez quais variaveis estao faltando.
 */
export const readEnvConfig = ():
  | { ok: true; value: EnvConfig }
  | { ok: false; errors: readonly EnvError[] } => {
  const databaseUrl = process.env['AUTH_DATABASE_URL'];
  const adminEmail = process.env['ADMIN_EMAIL'];
  const adminPassword = process.env['ADMIN_PASSWORD'];
  const adminName = process.env['ADMIN_NAME'];
  const adminCpf = process.env['ADMIN_CPF'];
  const adminPhone = process.env['ADMIN_PHONE'];

  const errors: EnvError[] = [
    ...(databaseUrl === undefined ? (['env-missing-AUTH_DATABASE_URL'] as const) : []),
    ...(adminEmail === undefined ? (['env-missing-ADMIN_EMAIL'] as const) : []),
    ...(adminPassword === undefined ? (['env-missing-ADMIN_PASSWORD'] as const) : []),
    ...(adminName === undefined ? (['env-missing-ADMIN_NAME'] as const) : []),
    ...(adminCpf === undefined ? (['env-missing-ADMIN_CPF'] as const) : []),
    ...(adminPhone === undefined ? (['env-missing-ADMIN_PHONE'] as const) : []),
  ];

  if (errors.length > 0) return { ok: false, errors };

  if (
    databaseUrl === undefined ||
    adminEmail === undefined ||
    adminPassword === undefined ||
    adminName === undefined ||
    adminCpf === undefined ||
    adminPhone === undefined
  ) {
    return { ok: false, errors: [] };
  }

  return {
    ok: true,
    value: {
      databaseUrl,
      adminEmail,
      adminPassword,
      adminName,
      adminCpf: normalizeCpf(adminCpf),
      adminPhone: normalizeTelephone(adminPhone),
    },
  };
};

export type ValidatedAdminProfile = Readonly<{
  email: string;
  cpf: string;
  telephone: string;
  name: string;
}>;

export const validateAdminProfile = (
  config: EnvConfig,
): { ok: true; value: ValidatedAdminProfile } | { ok: false; error: string } => {
  const email = Email.parse(config.adminEmail);
  if (!email.ok) return { ok: false, error: `ADMIN_EMAIL invalido: ${email.error}` };
  const cpf = Cpf.parse(config.adminCpf);
  if (!cpf.ok) return { ok: false, error: `ADMIN_CPF invalido: ${cpf.error}` };
  const telephone = Telephone.parse(config.adminPhone);
  if (!telephone.ok) return { ok: false, error: `ADMIN_PHONE invalido: ${telephone.error}` };
  const name = config.adminName.trim();
  if (name.length === 0) return { ok: false, error: 'ADMIN_NAME vazio (name-required)' };

  return {
    ok: true,
    value: { email: email.value, cpf: cpf.value, telephone: telephone.value, name },
  };
};

const main = async (): Promise<void> => {
  const envR = readEnvConfig();
  if (!envR.ok) {
    for (const e of envR.errors) {
      process.stderr.write(`[admin-seed] env ausente: ${e}\n`);
    }
    process.exitCode = 78;
    return;
  }

  const config = envR.value;

  const profileR = validateAdminProfile(config);
  if (!profileR.ok) {
    process.stderr.write(`[admin-seed] ${profileR.error}\n`);
    process.exitCode = 1;
    return;
  }
  const profile = profileR.value;

  process.stdout.write('[admin-seed] conectando ao banco...\n');
  const handleR = await openAuthMysql({
    connectionString: config.databaseUrl,
    applyMigrations: false,
  });

  if (!handleR.ok) {
    process.stderr.write(`[admin-seed] falha ao conectar: ${handleR.error}\n`);
    process.exitCode = 1;
    return;
  }

  const { db, close } = handleR.value;
  const now = new Date();

  try {
    process.stdout.write('[admin-seed] computando hash da senha...\n');
    const passwordR = PasswordPolicy.parse(config.adminPassword);
    if (!passwordR.ok) {
      process.stderr.write(`[admin-seed] senha invalida (politica): ${passwordR.error}\n`);
      process.exitCode = 1;
      return;
    }
    const hasher = makeArgon2PasswordHasher();
    const hashR = await hasher.hash(passwordR.value);
    if (!hashR.ok) {
      process.stderr.write(`[admin-seed] falha ao gerar hash: ${hashR.error}\n`);
      process.exitCode = 1;
      return;
    }
    const passwordHash = hashR.value as unknown as string;

    process.stdout.write(`[admin-seed] sincronizando catálogo em '${ADMIN_ROLE_NAME}'...\n`);
    const syncR = await syncPermissionCatalog(config.databaseUrl);
    if (!syncR.ok) {
      process.stderr.write(`[admin-seed] falha ao sincronizar permissões: ${syncR.error}\n`);
      process.exitCode = 1;
      return;
    }
    const { roleId, permissionsTotal, roleCreated } = syncR.value;
    process.stdout.write(
      `[admin-seed] role ${roleCreated ? 'criada' : 'reutilizada'}: ${roleId} ` +
        `(${permissionsTotal} permissões)\n`,
    );

    process.stdout.write(`[admin-seed] verificando usuario '${profile.email}'...\n`);
    const existingUsers = await db
      .select({ id: schema.authUser.id })
      .from(schema.authUser)
      .where(eq(schema.authUser.email, profile.email))
      .limit(1);

    const existingUserRow = existingUsers[0];

    if (existingUserRow !== undefined) {
      const userId = existingUserRow.id;
      process.stdout.write(
        `[admin-seed] usuario ja existe (id=${userId}) — nenhuma alteracao feita. Idempotente.\n`,
      );

      const existingAssignment = await db
        .select({ userId: schema.authUserRole.userId })
        .from(schema.authUserRole)
        .where(eq(schema.authUserRole.userId, userId))
        .limit(1);

      if (existingAssignment[0] === undefined) {
        await db.insert(schema.authUserRole).values({ userId, roleId, assignedAt: now });
        process.stdout.write(
          `[admin-seed] role '${ADMIN_ROLE_NAME}' atribuida ao usuario existente.\n`,
        );
      } else {
        process.stdout.write(`[admin-seed] atribuicao de role ja existe — sem alteracao.\n`);
      }
    } else {
      const userId = randomUUID();
      await db.transaction(async (tx) => {
        await tx.insert(schema.authUser).values({
          id: userId,
          email: profile.email,
          passwordHash,
          status: 'active',
          name: profile.name,
          cpf: profile.cpf,
          telephone: profile.telephone,
          createdAt: now,
          updatedAt: now,
        });

        const existingAssignment = await tx
          .select({ userId: schema.authUserRole.userId })
          .from(schema.authUserRole)
          .where(eq(schema.authUserRole.userId, userId))
          .limit(1);

        if (existingAssignment[0] === undefined) {
          await tx.insert(schema.authUserRole).values({ userId, roleId, assignedAt: now });
        }
      });

      process.stdout.write(`[admin-seed] usuario admin criado: ${userId}\n`);
      process.stdout.write(`[admin-seed] role '${ADMIN_ROLE_NAME}' atribuida ao usuario.\n`);
    }

    process.stdout.write('[admin-seed] concluido com sucesso.\n');
    process.exitCode = 0;
  } catch (cause) {
    process.stderr.write(`[admin-seed] erro de runtime: ${String(cause)}\n`);
    process.exitCode = 1;
  } finally {
    await close();
  }
};

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
