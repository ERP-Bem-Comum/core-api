import process from 'node:process';

import { buildApp } from '#src/shared/http/app.ts';
import { readHttpConfig } from '#src/shared/http/config.ts';
import {
  readEmailLinkBaseUrls,
  resolveEmailLinkUrls,
} from '#src/shared/http/email-link-base-urls.ts';
import { readModuleDriverConfigs } from '#src/shared/persistence/module-driver-config.ts';
import {
  installLastResortHandlers,
  processLastResortDeps,
} from '#src/shared/runtime/last-resort.ts';
import {
  authorizationBypassBanner,
  describeAuthorizationModeError,
  readAuthorizationMode,
} from '#src/shared/runtime/authorization-mode-config.ts';
import {
  allowAllAuthorization,
  authHttpPlugin,
  buildAuthHttpDeps,
  rbacAuthorization,
  makeRequireAuth,
  readAuthJwtKeys,
  parseE2eAuthSeed,
  usersHttpPlugin,
  approversHttpPlugin,
  rolesHttpPlugin,
  meHttpPlugin,
} from '#src/modules/auth/public-api/http.ts';
import { buildAuthUserReadPort, type AuthReadPort } from '#src/modules/auth/public-api/read.ts';
import {
  contractsHttpPlugin,
  buildContractsHttpDeps,
} from '#src/modules/contracts/public-api/http.ts';
import {
  collaboratorsHttpPlugin,
  suppliersHttpPlugin,
  suppliersBatchHttpPlugin,
  financiersHttpPlugin,
  partnerGeographyHttpPlugin,
  actHttpPlugin,
  partnersHttpPlugin,
  buildPartnersHttpDeps,
} from '#src/modules/partners/public-api/http.ts';
import {
  programsHttpPlugin,
  buildProgramsHttpDeps,
  readProgramsLogoConfig,
  type ProgramsCompositionConfig,
} from '#src/modules/programs/public-api/http.ts';
import {
  buildProgramsReadPort,
  type ProgramsReadPort,
} from '#src/modules/programs/public-api/index.ts';
import {
  financialHttpPlugin,
  buildFinancialHttpDeps,
  buildVanSandboxPlugin,
  withRbacBypass,
} from '#src/modules/financial/public-api/http.ts';
import {
  budgetPlansHttpPlugin,
  buildBudgetPlansHttpDeps,
} from '#src/modules/budget-plans/public-api/http.ts';
import { reportsHttpPlugin, buildReportsHttpDeps } from '#src/modules/reports/public-api/http.ts';

const main = async (): Promise<void> => {
  const config = readHttpConfig(process.env);

  const drivers = readModuleDriverConfigs(process.env);
  if (!drivers.ok) {
    for (const message of drivers.error) process.stderr.write(`server: ${message}\n`);
    process.exitCode = 78;
    return;
  }
  const modules = drivers.value;

  const authSeed = parseE2eAuthSeed(process.env);
  const sensitiveMax = Number.parseInt(process.env['AUTH_LOGIN_RATE_LIMIT_MAX'] ?? '', 10);
  const sensitiveRateLimit =
    Number.isInteger(sensitiveMax) && sensitiveMax > 0
      ? {
          max: sensitiveMax,
          timeWindow: process.env['AUTH_LOGIN_RATE_LIMIT_WINDOW'] ?? '1 minute',
        }
      : undefined;
  const emailLinkUrls = readEmailLinkBaseUrls(process.env);
  if (!emailLinkUrls.ok) {
    for (const message of emailLinkUrls.error) process.stderr.write(`server: ${message}\n`);
    process.exitCode = 78;
    return;
  }
  const { resetBaseUrl, activationBaseUrl, autocadastroBaseUrl } = resolveEmailLinkUrls(
    emailLinkUrls.value,
  );
  const jwtKeys = await readAuthJwtKeys(process.env);
  if (!jwtKeys.ok) {
    for (const message of jwtKeys.error) process.stderr.write(`server: ${message}\n`);
    process.exitCode = 78;
    return;
  }
  for (const warning of jwtKeys.value.warnings) process.stderr.write(`server: ${warning}\n`);
  const programsLogo = readProgramsLogoConfig(process.env);
  if (!programsLogo.ok) {
    for (const message of programsLogo.error) process.stderr.write(`server: ${message}\n`);
    process.exitCode = 78;
    return;
  }
  const authorizationMode = readAuthorizationMode(process.env);
  if (!authorizationMode.ok) {
    process.stderr.write(`server: ${describeAuthorizationModeError(authorizationMode.error)}\n`);
    process.exitCode = 78;
    return;
  }
  const authorizationBypassed = authorizationMode.value === 'bypass';
  if (authorizationBypassed) {
    process.stderr.write(authorizationBypassBanner(process.env['NODE_ENV'] ?? 'undefined'));
  }
  const authDeps = await buildAuthHttpDeps({
    driver: 'mysql',
    authorization: authorizationBypassed ? allowAllAuthorization : rbacAuthorization,
    connectionString: modules.auth.connectionString,
    ...(authSeed !== undefined ? { seed: authSeed } : {}),
    ...(sensitiveRateLimit !== undefined ? { sensitiveRateLimit } : {}),
    ...(resetBaseUrl !== undefined ? { resetBaseUrl } : {}),
    ...(activationBaseUrl !== undefined ? { activationBaseUrl } : {}),
    ...(jwtKeys.value.keys !== undefined ? { jwtKeys: jwtKeys.value.keys } : {}),
  });

  const programs = modules.programs;
  let programsReadPort: ProgramsReadPort | undefined = undefined;
  {
    const portR = await buildProgramsReadPort({ connectionString: programs.connectionString });
    if (portR.ok) programsReadPort = portR.value;
    else
      process.stderr.write(
        `server: programs read port indisponível (${portR.error}) — bloco program degradado\n`,
      );
  }

  const contracts = modules.contracts;
  const contractsReaderUrl = process.env['CONTRACTS_READER_URL'];
  const contractsDeps = await buildContractsHttpDeps({
    driver: 'mysql',
    writerUrl: contracts.connectionString,
    ...(contractsReaderUrl !== undefined ? { readerUrl: contractsReaderUrl } : {}),
    ...(programsReadPort !== undefined ? { programReadPort: programsReadPort } : {}),
  });

  const partners = modules.partners;
  const partnersReaderUrl = process.env['PARTNERS_READER_URL'];
  let authUserReadPort: AuthReadPort | undefined = undefined;
  {
    const portR = await buildAuthUserReadPort({ connectionString: modules.auth.connectionString });
    if (portR.ok) authUserReadPort = portR.value;
    else
      process.stderr.write(
        `server: auth user read port indisponível (${portR.error}) — histórico sem nome do autor\n`,
      );
  }
  const partnersDeps = await buildPartnersHttpDeps({
    driver: 'mysql',
    writerUrl: partners.connectionString,
    ...(partnersReaderUrl !== undefined ? { readerUrl: partnersReaderUrl } : {}),
    ...(authUserReadPort !== undefined ? { authUserReadPort } : {}),
    ...(autocadastroBaseUrl !== undefined ? { autocadastroBaseUrl } : {}),
  });

  const programsDeps = await buildProgramsHttpDeps({
    driver: 'mysql',
    writerUrl: programs.connectionString,
    logo: programsLogo.value,
  } satisfies ProgramsCompositionConfig);

  const financial = modules.financial;
  const financialDeps = await buildFinancialHttpDeps({
    driver: 'mysql',
    writerUrl: financial.connectionString,
    ...(authorizationBypassed ? { approverAuthorityProxy: withRbacBypass } : {}),
  });

  const budgetPlans = modules.budgetPlans;
  const budgetPlansDeps = await buildBudgetPlansHttpDeps({
    driver: 'mysql',
    connectionString: budgetPlans.connectionString,
  });

  const reportsDeps = await buildReportsHttpDeps(modules.reports);

  const requireAuth = makeRequireAuth(authDeps.verifyAccessToken);

  const vanSandbox = buildVanSandboxPlugin(process.env);

  const app = await buildApp({
    routes: [
      authHttpPlugin(authDeps),
      contractsHttpPlugin(contractsDeps, { requireAuth, authorize: authDeps.authorize }),
      financialHttpPlugin(financialDeps, { requireAuth, authorize: authDeps.authorize }),
      ...(vanSandbox === undefined ? [] : [vanSandbox]),
      suppliersBatchHttpPlugin(partnersDeps, {
        requireAuth,
        authorize: authDeps.authorize,
      }),
      budgetPlansHttpPlugin(budgetPlansDeps, { requireAuth, authorize: authDeps.authorize }),
      reportsHttpPlugin(reportsDeps, {
        requireAuth,
        authorize: authDeps.authorize,
        hasPermission: authDeps.hasPermission,
      }),
      {
        plugin: collaboratorsHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
          hasPermission: authDeps.hasPermission,
        }),
        prefix: '/api/v1',
      },
      {
        plugin: suppliersHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
          hasPermission: authDeps.hasPermission,
        }),
        prefix: '/api/v1',
      },
      {
        plugin: financiersHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
          hasPermission: authDeps.hasPermission,
        }),
        prefix: '/api/v1',
      },
      {
        plugin: partnerGeographyHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
        }),
        prefix: '/api/v1',
      },
      {
        plugin: actHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
        }),
        prefix: '/api/v1',
      },
      {
        plugin: partnersHttpPlugin(partnersDeps, {
          requireAuth,
          authorize: authDeps.authorize,
          hasPermission: authDeps.hasPermission,
        }),
        prefix: '/api/v1',
      },
      {
        plugin: programsHttpPlugin(programsDeps, {
          requireAuth,
          authorize: authDeps.authorize,
        }),
        prefix: '/api/v1',
      },
      {
        plugin: usersHttpPlugin(
          {
            listUsers: authDeps.listUsers,
            getUser: authDeps.getUser,
            createUserByAdmin: authDeps.createUserByAdmin,
            updateUserProfile: authDeps.updateUserProfile,
            activateUser: authDeps.activateUser,
            deactivateUser: authDeps.deactivateUser,
            setProfilePhoto: authDeps.setProfilePhoto,
            removeProfilePhoto: authDeps.removeProfilePhoto,
            getProfilePhoto: authDeps.getProfilePhoto,
          },
          { requireAuth, authorize: authDeps.authorize },
        ),
        prefix: '/api/v1',
      },
      {
        plugin: approversHttpPlugin(
          { listUsersByPermission: authDeps.listUsersByPermission },
          { requireAuth, authorize: authDeps.authorize },
        ),
        prefix: '/api/v1',
      },
      {
        plugin: rolesHttpPlugin(
          {
            getUserPermissions: authDeps.getUserPermissions,
            listPermissionCatalog: authDeps.listPermissionCatalog,
            listRoles: authDeps.listRoles,
            createRole: authDeps.createRole,
            updateRole: authDeps.updateRole,
            archiveRole: authDeps.archiveRole,
            assignRole: authDeps.assignRole,
            revokeRole: authDeps.revokeRole,
          },
          { requireAuth, authorize: authDeps.authorize },
        ),
        prefix: '/api/v1',
      },
      {
        plugin: meHttpPlugin(
          {
            getUser: authDeps.getUser,
            updateUserProfile: authDeps.updateUserProfile,
            requestPasswordReset: authDeps.requestPasswordReset,
            setProfilePhoto: authDeps.setProfilePhoto,
            removeProfilePhoto: authDeps.removeProfilePhoto,
            getProfilePhoto: authDeps.getProfilePhoto,
          },
          { requireAuth },
        ),
        prefix: '/api/v1',
      },
    ],
    config,
  });

  const shutdown = async (): Promise<void> => {
    app.log.info('Graceful shutdown iniciado…');
    await app.close();
    await authDeps.shutdown();
    await contractsDeps.shutdown();
    await partnersDeps.shutdown();
    await programsDeps.shutdown();
    await financialDeps.shutdown();
    await budgetPlansDeps.shutdown();
    await reportsDeps.shutdown();
    if (programsReadPort !== undefined) await programsReadPort.close();
    if (authUserReadPort !== undefined) await authUserReadPort.close();
    app.log.info('Servidor encerrado.');
  };

  const onSignal = (): void => {
    void shutdown().catch((err: unknown) => {
      process.stderr.write(`Erro no shutdown: ${String(err)}\n`);
      process.exit(1);
    });
  };

  process.on('SIGTERM', onSignal);
  process.on('SIGINT', onSignal);

  installLastResortHandlers(shutdown, processLastResortDeps());

  await app.listen({ port: config.port, host: config.host });
  app.log.info(`core-api HTTP listening on ${config.host}:${config.port}`);
};

main().catch((err: unknown) => {
  process.stderr.write(`Fatal ao iniciar: ${String(err)}\n`);
  process.exit(1);
});
