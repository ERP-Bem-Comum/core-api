import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const compose = readFileSync(
  fileURLToPath(new URL('../../compose.yaml', import.meta.url)),
  'utf-8',
);

const httpMatch = /^ {2}http:\n([\s\S]*?)(?=\n {2}[a-z][\w-]*:\n)/m.exec(compose);
const httpBlock = httpMatch?.[1] ?? '';

const httpPresent = (): void => {
  assert.ok(
    httpBlock.length > 0,
    'serviço `http` ausente ou compose.yaml reestruturado — bloco não localizado pela regex',
  );
};

const MODULES_WITH_OWN_URL = [
  { driverVar: 'AUTH_DRIVER', urlVar: 'AUTH_DATABASE_URL', secret: 'auth_database_url' },
  {
    driverVar: 'PROGRAMS_DRIVER',
    urlVar: 'PROGRAMS_DATABASE_URL',
    secret: 'programs_database_url',
  },
  {
    driverVar: 'CONTRACTS_DRIVER',
    urlVar: 'CONTRACTS_DATABASE_URL',
    secret: 'contracts_database_url',
  },
  {
    driverVar: 'PARTNERS_DRIVER',
    urlVar: 'PARTNERS_DATABASE_URL',
    secret: 'partners_database_url',
  },
  {
    driverVar: 'FINANCIAL_DRIVER',
    urlVar: 'FINANCIAL_DATABASE_URL',
    secret: 'financial_database_url',
  },
  {
    driverVar: 'BUDGET_PLANS_DRIVER',
    urlVar: 'BUDGET_PLANS_DATABASE_URL',
    secret: 'budget_plans_database_url',
  },
] as const;

const REPORTS_CASCADE_SOURCE_VARS = [
  'PARTNERS_DATABASE_URL',
  'FINANCIAL_DATABASE_URL',
  'CONTRACTS_DATABASE_URL',
  'BUDGET_PLANS_DATABASE_URL',
] as const;

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('compose.yaml — matriz de drivers do serviço http (guard do #456, um nível acima)', () => {
  for (const m of MODULES_WITH_OWN_URL) {
    it(`http declara ${m.driverVar}: mysql`, () => {
      httpPresent();
      assert.match(
        httpBlock,
        new RegExp(`^\\s*${esc(m.driverVar)}:\\s*mysql\\s*$`, 'm'),
        `\`${m.driverVar}: mysql\` ausente no serviço http — módulo degradaria p/ memory em prod (#374/#444)`,
      );
    });

    it(`http exporta ${m.urlVar} via secret ${m.secret}`, () => {
      httpPresent();
      assert.match(
        httpBlock,
        new RegExp(`export ${esc(m.urlVar)}="\\$\\(cat /run/secrets/${esc(m.secret)}\\)"`),
        `export de \`${m.urlVar}\` a partir de /run/secrets/${m.secret} ausente`,
      );
    });

    it(`http lista o secret ${m.secret} + declara top-level com file`, () => {
      httpPresent();
      assert.match(
        httpBlock,
        new RegExp(`\\n\\s*-\\s*${esc(m.secret)}\\s*\\n`),
        `secret \`${m.secret}\` não listado no bloco secrets: do serviço http`,
      );
      assert.match(
        compose,
        new RegExp(
          `${esc(m.secret)}:\\s*\\n\\s*file:\\s*\\$\\{CORE_API_SECRETS_DIR:-\\./secrets\\}/${esc(m.secret)}\\.txt`,
        ),
        `secret top-level \`${m.secret}\` (file: \${CORE_API_SECRETS_DIR:-./secrets}/${m.secret}.txt) ausente`,
      );
    });
  }

  it('http declara REPORTS_DRIVER: mysql', () => {
    httpPresent();
    assert.match(
      httpBlock,
      /^\s*REPORTS_DRIVER:\s*mysql\s*$/m,
      '`REPORTS_DRIVER: mysql` ausente — os 3 relatórios subiriam vazios em prod (#444)',
    );
  });

  it('reports não exige URL/secret própria — só REPORTS_DRIVER (documenta a cascata)', () => {
    httpPresent();
    assert.doesNotMatch(
      httpBlock,
      /REPORTS_DATABASE_URL:|reports_database_url/,
      'reports usa a cascata REPORTS_* ?? * (server.ts:292) — não deve ter URL/secret própria',
    );
  });

  for (const sourceVar of REPORTS_CASCADE_SOURCE_VARS) {
    it(`cascata de reports: fonte ${sourceVar} está exportada no serviço http`, () => {
      httpPresent();
      assert.match(
        httpBlock,
        new RegExp(`export ${esc(sourceVar)}=`),
        `fonte \`${sourceVar}\` da cascata de reports ausente — remover isso quebraria reports em silêncio`,
      );
    });
  }
});
