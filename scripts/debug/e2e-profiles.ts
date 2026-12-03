import { writeFileSync } from 'node:fs';

const ALL = [
  'act:read',
  'act:write',
  'bank-account:read',
  'bank-account:write',
  'budget-plan:read',
  'budget-plan:write',
  'collaborator:read',
  'collaborator:read-sensitive',
  'collaborator:write',
  'contract:delete',
  'contract:mass-approve',
  'contract:read',
  'contract:write',
  'etl:mass-approver',
  'financier:read',
  'financier:write',
  'fiscal-document:cancel',
  'fiscal-document:read',
  'fiscal-document:write',
  'geography:read',
  'geography:write',
  'payable:approve',
  'program:deactivate',
  'program:read',
  'program:write',
  'reconciliation:close',
  'reconciliation:import',
  'reconciliation:read',
  'reconciliation:write',
  'reference:read',
  'remittance:generate',
  'remittance:read',
  'role:assign',
  'role:create',
  'role:read',
  'role:revoke',
  'role:update',
  'supplier:read',
  'supplier:write',
  'user:activate',
  'user:assign-role',
  'user:create',
  'user:deactivate',
  'user:list',
  'user:read',
  'user:register',
  'user:update',
] as const;

const of = (...prefixes: readonly string[]): readonly string[] =>
  ALL.filter((p) => prefixes.some((prefix) => p.startsWith(`${prefix}:`)));

const PASSWORD = 'E2eLocal!2026';

/** Perfil → permissões. A chave é o nome usado em `_vars.env` (`<perfil>Email`/`<perfil>Token`). */
const PROFILES: Readonly<Record<string, readonly string[]>> = {
  admin: ALL,
  bare: [],
  bareUser: [],
  partnersOperator: of('collaborator', 'supplier', 'financier', 'act', 'geography', 'bank-account'),
  contractsOperator: of('contract', 'fiscal-document'),
  programsOperator: of('program'),
  budgetPlansOperator: of('budget-plan'),
  reader: ALL.filter((p) => p.endsWith(':read')),
};

const email = (profile: string): string => `e2e-${profile.toLowerCase()}@local.test`;

const seed = {
  users: Object.entries(PROFILES).map(([profile, permissions]) => ({
    email: email(profile),
    password: PASSWORD,
    permissions,
  })),
};

const lines = [
  "CORE_API_E2E='1'",
  `AUTH_SEED_JSON='${JSON.stringify(seed)}'`,
  `E2E_SEED_PASSWORD='${PASSWORD}'`,
  "AUTH_LOGIN_RATE_LIMIT_MAX='500'",
  "RATE_LIMIT_MAX='100000'",
];

writeFileSync('.tmp/e2e.env', `${lines.join('\n')}\n`, { mode: 0o600 });

console.log('.tmp/e2e.env gravado');
for (const [profile, permissions] of Object.entries(PROFILES)) {
  console.log(
    `  ${profile.padEnd(20)} ${email(profile).padEnd(34)} ${permissions.length} permissões`,
  );
}
