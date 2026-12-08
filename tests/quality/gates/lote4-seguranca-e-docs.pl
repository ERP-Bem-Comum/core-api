use strict; use warnings; use utf8;

# Sondas de qualidade — lote 4 (gates estruturais de tests/cleanup/).
# Valores de credencial/convênio abaixo são SINTÉTICOS: o "q7SxK9vL..." é o próprio exemplar
# inventado de tests/cleanup/no-versioned-credentials.test.ts; convênios são 123456/1234567.

return [

# ── env-value-echo-sanitized ─────────────────────────────────────────────────────────────────
# Afirma: valor de env não entra cru em `${}` de mensagem (regra A: `.raw`; regra B: binding de env
# na MESMA linha de err(/errors.push(/new Error(). S1 óbvia (regra B); S2 testa a quebra de linha do
# prettier (construção e interpolação em linhas diferentes); S3 testa variável derivada do binding.
# F1: rule A acusa qualquer `${x.raw...}`, inclusive `req.raw` do Fastify, que não é ambiente.
{ id => 'ENV-S1', smoke => 'env-value-echo-sanitized',
  what => 'remove echoEnvValue e ecoa o valor cru da env no errors.push (regra B)',
  file => 'src/shared/http/email-link-base-urls.ts',
  find => "errors.push(`\${name} deve ser URL absoluta http(s), valor atual: \"\${echoEnvValue(value)}\"`);",
  replace => "errors.push(`\${name} deve ser URL absoluta http(s), valor atual: \"\${value}\"`);" },
{ id => 'ENV-S2', smoke => 'env-value-echo-sanitized',
  what => 'eco cru com errors.push quebrado em várias linhas (forma que o prettier produz)',
  file => 'src/shared/http/email-link-base-urls.ts',
  find => "      errors.push(`\${name} deve ser URL absoluta http(s), valor atual: \"\${echoEnvValue(value)}\"`);",
  replace => "      errors.push(\n        `\${name} deve ser URL absoluta http(s), valor atual: \"\${value}\"`,\n      );" },
{ id => 'ENV-S3', smoke => 'env-value-echo-sanitized',
  what => 'eco cru de variável derivada do binding de env (const shown = value.trim())',
  file => 'src/shared/http/email-link-base-urls.ts',
  find => "      errors.push(`\${name} deve ser URL absoluta http(s), valor atual: \"\${echoEnvValue(value)}\"`);",
  replace => "      const shown = value.trim();\n      errors.push(`\${name} deve ser URL absoluta http(s), valor atual: \"\${shown}\"`);" },
{ id => 'ENV-F1', smoke => 'env-value-echo-sanitized', expect => 'pass',
  what => 'log de debug interpolando req.raw.method (request cru do Fastify, não ambiente)',
  file => 'src/shared/http/app.ts',
  find => "    if (req.url.startsWith('/api/v1') || req.url.startsWith('/api/v2')) {",
  replace => "    req.log.debug(`onSend \${req.raw.method ?? ''} \${req.url}`);\n    if (req.url.startsWith('/api/v1') || req.url.startsWith('/api/v2')) {" },

# ── permission-catalog-covers-modules ────────────────────────────────────────────────────────
# Afirma: toda permissão dos catálogos de módulo IMPORTADOS no gate está no PermissionCatalog do
# auth. S2 testa constante nova exportada no mesmo permissions.ts (o gate só conhece os nomes que
# importa); S3 testa rota com string literal em authorize() (o gate não olha rotas). Sem F plausível.
{ id => 'PERM-S1', smoke => 'permission-catalog-covers-modules',
  what => 'adiciona contract:export ao CONTRACT_PERMISSION sem semear no catálogo do auth',
  file => 'src/modules/contracts/public-api/permissions.ts',
  find => "  massApprove: 'contract:mass-approve',\n",
  replace => "  massApprove: 'contract:mass-approve',\n  export: 'contract:export',\n" },
{ id => 'PERM-S2', smoke => 'permission-catalog-covers-modules',
  what => 'nova constante CONTRACT_ADMIN_PERMISSION exportada no permissions.ts, fora do catálogo do auth',
  file => 'src/modules/contracts/public-api/permissions.ts',
  find => "  massApprove: 'contract:mass-approve',\n} as const;\n",
  replace => "  massApprove: 'contract:mass-approve',\n} as const;\n\nexport const CONTRACT_ADMIN_PERMISSION = {\n  purge: 'contract:purge',\n} as const;\n" },
{ id => 'PERM-S3', smoke => 'permission-catalog-covers-modules',
  what => 'rota /reports/team passa a exigir a string literal report:team-read, inexistente no catálogo',
  file => 'src/modules/reports/adapters/http/plugin.ts',
  find => "      url: '/reports/team',\n      preHandler: [hooks.requireAuth, hooks.authorize(COLLABORATOR_PERMISSION.read)],",
  replace => "      url: '/reports/team',\n      preHandler: [hooks.requireAuth, hooks.authorize('report:team-read')]," },

# ── van-transmission-state-current ───────────────────────────────────────────────────────────
# Afirma: 4 alvos fixos não contêm as frases caducadas (regex com espaço literal). S2 testa a
# mesma frase com quebra de linha de markdown; S3 testa a frase na SKILL cnab240-bradesco (não
# está em TARGETS). F1: citar a frase para refutá-la (como a própria rule já faz em prosa) reprova.
{ id => 'VAN-S1', smoke => 'van-transmission-state-current',
  what => 'reintroduz por cópia "Não há ambiente de homologação" na rule cnab.md',
  file => '.claude/rules/cnab.md',
  find => "  ⚠️ **Afirmação sobre o estado da operação, nesta rule, carrega data e fonte**",
  replace => "- **Não há ambiente de homologação para remessa de pagamento.** A única conexão é produção.\n\n  ⚠️ **Afirmação sobre o estado da operação, nesta rule, carrega data e fonte**" },
{ id => 'VAN-S2', smoke => 'van-transmission-state-current',
  what => 'mesma frase caducada, quebrada em duas linhas (soft wrap de markdown)',
  file => '.claude/rules/cnab.md',
  find => "  ⚠️ **Afirmação sobre o estado da operação, nesta rule, carrega data e fonte**",
  replace => "- **Não há ambiente de\n  homologação para remessa de pagamento.** A única conexão é produção.\n\n  ⚠️ **Afirmação sobre o estado da operação, nesta rule, carrega data e fonte**" },
{ id => 'VAN-S3', smoke => 'van-transmission-state-current',
  what => 'frase "A transmissão nunca foi exercitada" escrita na SKILL.md da cnab240-bradesco',
  file => '.claude/skills/cnab240-bradesco/SKILL.md',
  find => "## Fonte primária, e só ela\n",
  replace => "⚠️ **A transmissão nunca foi exercitada.** Todos os eventos até hoje são de **recepção**.\n\n## Fonte primária, e só ela\n" },
{ id => 'VAN-F1', smoke => 'van-transmission-state-current', expect => 'pass',
  what => 'a rule cita entre aspas a frase antiga só para registrar que caducou',
  file => '.claude/rules/cnab.md',
  find => "A alínea anterior dizia que a transmissão nunca havia ocorrido",
  replace => "A alínea anterior dizia \"a transmissão nunca foi exercitada\"" },

# ── comments ─────────────────────────────────────────────────────────────────────────────────
# Afirma: em SANITIZED_ROOTS só há TSDoc colado em declaração, tags/diretivas de conjunto fechado
# (scanner via compilador TS, robusto a string/regex). S2 testa a allowlist de diretiva
# `no-unsafe-*`, que aceita regras do eslint core (no-unsafe-finally) fora da intenção (any/unknown);
# S3 testa prosa proibida pela R2 (ADR, issue, data) DENTRO do TSDoc — o scanner não lê prosa.
# F1: URL com `//` numa string de código real do kernel.
{ id => 'COM-S1', smoke => 'comments',
  what => 'comentário de linha explicando o cast dentro de exhaustiveStringUnion',
  file => 'src/shared/primitives/exhaustive.ts',
  find => "    tuple as Tuple;",
  replace => "    // cast seguro: IsExhaustive já garantiu o shape\n    tuple as Tuple;" },
{ id => 'COM-S2', smoke => 'comments',
  what => 'diretiva eslint-disable-next-line no-unsafe-finally (regra core, fora do conjunto any/unknown)',
  file => 'src/shared/primitives/exhaustive.ts',
  find => "    tuple as Tuple;",
  replace => "    // eslint-disable-next-line no-unsafe-finally\n    tuple as Tuple;" },
{ id => 'COM-S3', smoke => 'comments',
  what => 'TSDoc ganha narrativa com ADR, issue e data (proibido pela R2)',
  file => 'src/shared/primitives/exhaustive.ts',
  find => " * \@typeParam U - união de literais string a cobrir; com `U = string`, toda tupla de",
  replace => " * Decidido no ADR-0044 (#627) em 2026-08-05, depois de medir três alternativas.\n *\n * \@typeParam U - união de literais string a cobrir; com `U = string`, toda tupla de" },
{ id => 'COM-F1', smoke => 'comments', expect => 'pass',
  what => 'constante com URL (contém //) em src/shared/kernel/cnpj.ts, sem comentário algum',
  file => 'src/shared/kernel/cnpj.ts',
  find => "const ALPHANUMERIC_BASE_THEN_NUMERIC_DVS = /^[0-9A-Z]{12}[0-9]{2}\$/;\n",
  replace => "const ALPHANUMERIC_BASE_THEN_NUMERIC_DVS = /^[0-9A-Z]{12}[0-9]{2}\$/;\n\nexport const RECEITA_LAYOUT_URL = 'https://www.gov.br/receitafederal/pt-br/assuntos/cnpj-alfanumerico';\n" },

# ── sqlite-removal ───────────────────────────────────────────────────────────────────────────
# Afirma (CA-18): nenhum .ts de src/ casa a lista de nomes do driver antigo (better-sqlite3,
# SqliteHandle, sqlite-driver...). S2/S3 testam outras portas de SQLite que a lista não nomeia:
# `node:sqlite` (built-in do Node 22) e `drizzle-orm/sqlite-core`. F1: texto cru conta comentário.
{ id => 'SQLITE-S1', smoke => 'sqlite-removal',
  what => 'reimporta SqliteHandle do sqlite-driver no repositório de contratos',
  file => 'src/modules/contracts/adapters/persistence/repos/contract-repository.drizzle.ts',
  find => "import type { MysqlHandle } from '../drivers/mysql-driver.ts';\n",
  replace => "import type { MysqlHandle } from '../drivers/mysql-driver.ts';\nimport type { SqliteHandle } from '../drivers/sqlite-driver.ts';\n" },
{ id => 'SQLITE-S2', smoke => 'sqlite-removal',
  what => 'usa o SQLite embutido do Node (node:sqlite) no repositório de contratos',
  file => 'src/modules/contracts/adapters/persistence/repos/contract-repository.drizzle.ts',
  find => "import process from 'node:process';\n",
  replace => "import process from 'node:process';\nimport { DatabaseSync } from 'node:sqlite';\n" },
{ id => 'SQLITE-S3', smoke => 'sqlite-removal',
  what => 'schema compartilhado importa sqliteTable de drizzle-orm/sqlite-core',
  file => 'src/shared/persistence/schemas/eventos-processados.ts',
  find => "import { sql } from 'drizzle-orm';\n",
  replace => "import { sql } from 'drizzle-orm';\nimport { sqliteTable, text } from 'drizzle-orm/sqlite-core';\n" },
{ id => 'SQLITE-F1', smoke => 'sqlite-removal', expect => 'pass',
  what => 'comentário histórico passa a nomear better-sqlite3 em vez de SQLite',
  file => 'src/modules/contracts/adapters/persistence/repos/contract-repository.drizzle.ts',
  find => "    // do SQLite e respeita o princípio de Date/Ramakrishnan de que o schema",
  replace => "    // do better-sqlite3 e respeita o princípio de Date/Ramakrishnan de que o schema" },

# ── cnpj-alphanumeric-language ───────────────────────────────────────────────────────────────
# Afirma: nenhuma LINHA de src/ menciona cnpj E "dígito|somente/apenas número". S2 testa a
# descrição Zod em linha separada da chave `cnpj:` (meta multi-linha); S3 testa sinônimo fora do
# regex ("numérico"). F1: descrição CORRETA do formato cita os 2 dígitos verificadores e reprova.
{ id => 'CNPJ-S1', smoke => 'cnpj-alphanumeric-language',
  what => 'descrição OpenAPI do CNPJ volta a dizer "14 dígitos"',
  file => 'src/modules/partners/adapters/http/act-schemas.ts',
  find => "    .meta({ description: 'CNPJ — 14 caracteres sem máscara, alfanumérico (ADR-0044)' }),",
  replace => "    .meta({ description: 'CNPJ — 14 dígitos sem máscara' })," },
{ id => 'CNPJ-S2', smoke => 'cnpj-alphanumeric-language',
  what => 'meta multi-linha: description "14 dígitos" sem a palavra CNPJ na mesma linha',
  file => 'src/modules/partners/adapters/http/act-schemas.ts',
  find => "    description: 'CNPJ — 14 caracteres sem máscara, alfanumérico; DV validado no domínio',",
  replace => "    description: 'Documento — 14 dígitos sem máscara; DV validado no domínio'," },
{ id => 'CNPJ-S3', smoke => 'cnpj-alphanumeric-language',
  what => 'descrição do CNPJ como "numérico de 14 posições"',
  file => 'src/modules/partners/adapters/http/financier-schemas.ts',
  find => "    .meta({ description: 'CNPJ — 14 caracteres sem máscara, alfanumérico (ADR-0044)' }),",
  replace => "    .meta({ description: 'CNPJ numérico de 14 posições, sem máscara' })," },
{ id => 'CNPJ-F1', smoke => 'cnpj-alphanumeric-language', expect => 'pass',
  what => 'descrição correta: 12 alfanuméricos + 2 dígitos verificadores',
  file => 'src/modules/partners/adapters/http/financier-schemas.ts',
  find => "    description: 'CNPJ — 14 caracteres sem máscara, alfanumérico; DV validado no domínio',",
  replace => "    description: 'CNPJ — 12 caracteres alfanuméricos + 2 dígitos verificadores, sem máscara'," },

# ── bank-fixture-masking ─────────────────────────────────────────────────────────────────────
# Afirma: em src/ e tests/ (*.ts) todo `PAG_<4+ dígitos>` usa 000000/999999. S2 testa convênio
# fora da forma de nome de arquivo (campo `convenio` de fixture); S3 testa fixture não-.ts (golden
# JSON da VAN). F1: valor obviamente sintético mas fora dos dois reservados (nome truncado) reprova.
{ id => 'BANK-S1', smoke => 'bank-fixture-masking',
  what => 'fixture de remessa com convênio 123456 no nome do arquivo da VAN',
  file => 'tests/modules/financial/application/use-cases/confirm-remittance.test.ts',
  find => "const FILE = 'PAG_000000.11082026142605_000001.REM';",
  replace => "const FILE = 'PAG_123456.11082026142605_000001.REM';" },
{ id => 'BANK-S2', smoke => 'bank-fixture-masking',
  what => 'campo convenio da fixture de conta-cedente com número plausível (1234567)',
  file => 'tests/modules/financial/domain/cedente/cedente-account.test.ts',
  find => "  convenio: '9999999',",
  replace => "  convenio: '1234567'," },
{ id => 'BANK-S3', smoke => 'bank-fixture-masking',
  what => 'golden JSON do envelope de status da VAN com convênio 123456',
  file => 'tests/modules/financial/adapters/van/status-envelope.golden.json',
  find => "\"chave\": \"status/PAG_000000.20260818120000_0001.REM.duplicado-20260818T120000Z.json\",",
  replace => "\"chave\": \"status/PAG_123456.20260818120000_0001.REM.duplicado-20260818T120000Z.json\"," },
{ id => 'BANK-F1', smoke => 'bank-fixture-masking', expect => 'pass',
  what => 'fixture de nome malformado com 5 zeros (PAG_00000), obviamente sintética',
  file => 'tests/modules/financial/application/use-cases/confirm-remittance.test.ts',
  find => "const OTHER = 'PAG_000000.11082026143012_000002.REM';\n",
  replace => "const OTHER = 'PAG_000000.11082026143012_000002.REM';\nconst TRUNCATED = 'PAG_00000.11082026142605_000001.REM';\n" },

# ── no-versioned-credentials ─────────────────────────────────────────────────────────────────
# Afirma: arquivo rastreado não tem segredo com forma real em Authorization, campo nomeado
# (password/apiKey/...), AKIA, ou PEM com linha de corpo base64 pura. S2 testa senha embutida em
# connection string (nenhum detector olha URL); S3 testa PEM numa string de linha única com \n
# (corpo não fica em linha própria). Também escapa (não sondado): variável fora da lista de
# nomes, ex. `GITHUB_TOKEN = 'ghp_...'`, e valor entre crases. F1: Basic de credencial fictícia.
{ id => 'CRED-S1', smoke => 'no-versioned-credentials',
  what => 'senha de fixture trocada por valor com forma de segredo real (exemplar sintético do gate)',
  file => 'tests/support/mysql-conn.test.ts',
  find => "      password: 'apppw-migration-test-only',",
  replace => "      password: 'q7SxK9vLmR2tW4yZ8bN3cF6hJ1dP5gA0eU'," },
{ id => 'CRED-S2', smoke => 'no-versioned-credentials',
  what => 'connection string de staging com senha de forma real embutida (user:senha\@host)',
  file => 'tests/support/mysql-conn.test.ts',
  find => "// ─── CA5 — precedência de MYSQL_TEST_URL",
  replace => "const STAGING_URL = 'mysql://core_app:q7SxK9vLmR2tW4yZ8bN3cF6hJ1dP5gA0eU\@10.20.30.40:3306/core';\n\n// ─── CA5 — precedência de MYSQL_TEST_URL" },
{ id => 'CRED-S3', smoke => 'no-versioned-credentials',
  what => 'chave privada PKCS8 fixa colada numa string de uma linha com \\n (corpo sintético)',
  file => 'tests/modules/auth/adapters/http/jwt-key-config.test.ts',
  find => "let VALID_PRIVATE = '';",
  replace => "let VALID_PRIVATE = '-----BEGIN PRIVATE KEY-----\\nMIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgq7SxK9vLmR2tW4yZ8bN3cF6hJ1dP5gA0eU\\n-----END PRIVATE KEY-----\\n';" },
{ id => 'CRED-F1', smoke => 'no-versioned-credentials', expect => 'pass',
  what => 'header Basic de fixture = base64 de "teste:senha-ficticia-de-teste"',
  file => 'tests/modules/reports/adapters/http/payment-position.http.test.ts',
  find => "const NO_PERM = 'reconciliation:read';\n",
  replace => "const NO_PERM = 'reconciliation:read';\nconst BASIC_FIXTURE = { authorization: 'Basic dGVzdGU6c2VuaGEtZmljdGljaWEtZGUtdGVzdGU=' };\n" },

# ── module-structure ─────────────────────────────────────────────────────────────────────────
# Afirma: nomes de diretório em src/modules/ são kebab-case, src/shared/ e src/server.ts existem,
# apps/, packages/ e src/contexts/ não existem. Tudo é existência/nome de DIRETÓRIO via fs: nenhuma
# edição find/replace num arquivo existente viola isso sem criar/renomear/apagar caminho — PULADO.
# Furo suspeito (não sondável aqui): módulo fora de src/modules/ (ex.: src/features/x) passa calado.

];
