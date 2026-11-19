# Catálogo de sondas para os gates estruturais de tests/cleanup/ (tipo 7 do inventário).
#
# Um gate estrutural varre o fonte e afirma uma regra. Duas perguntas medem se ele presta:
#   - sensibilidade: injetada uma violação REAL da regra, ele fica vermelho?
#   - fragilidade (`expect => 'pass'`): numa reescrita que NÃO viola a regra, ele fica verde?
#
# `smoke` é o nome do gate (tests/cleanup/<smoke>.test.ts). As sondas editam arquivos reais que o
# gate varre; o harness restaura cada arquivo logo depois. Mesmas regras do catálogo E2E: `find`
# casa exatamente uma vez; `blocked`/`equivalent` ficam fora da conta.

use strict;
use warnings;
use utf8;

my $APP  = 'src/modules/partners/application/use-cases/deactivate-collaborator.ts';
my $APP_ANCHOR = "import { type Result, ok, err } from '#src/shared/index.ts';";
my $PORT = 'src/modules/partners/application/ports/act-reader.ts';
my $CTR  = 'src/modules/contracts/application/use-cases/create-contract.ts';
my $CTR_ANCHOR = "import { type Result, ok, err } from '../../../../shared/primitives/result.ts';";
my $KERNEL = 'src/shared/kernel/cpf.ts';
my $KERNEL_CONST = 'const CPF_LENGTH = 11;';
my $KERNEL_IMPORT = "import type { Brand } from '../primitives/brand.ts';";

return [
  # ── application-depends-inward ────────────────────────────────────────────────────────────────
  { id => 'ADI-S1', smoke => 'application-depends-inward', what => 'use case importa adapter (import estático)',
    file => $APP, find => $APP_ANCHOR,
    replace => "$APP_ANCHOR\nimport type { CollaboratorRow } from '../../adapters/persistence/schemas/mysql.ts';" },
  { id => 'ADI-S2', smoke => 'application-depends-inward', what => 'use case importa adapter (import() dinâmico)',
    file => $APP, find => $APP_ANCHOR,
    replace => "$APP_ANCHOR\nconst loadDriver = () => import('../../adapters/persistence/drivers/mysql-driver.ts');" },
  { id => 'ADI-S3', smoke => 'application-depends-inward', what => 'port declarado como interface',
    file => $PORT, find => 'export type ActReadRecord = Readonly<{',
    replace => "export interface ActReaderShape {\n  readonly id: string;\n}\nexport type ActReadRecord = Readonly<{" },
  { id => 'ADI-F1', smoke => 'application-depends-inward', expect => 'pass',
    what => 'TSDoc @example citando um adapter (comentário, não import)',
    file => $APP, find => $APP_ANCHOR,
    replace => "$APP_ANCHOR\n/**\n * Repositório de colaborador.\n * \@example\n * import { buildRepo } from '../../adapters/persistence/repos/collaborator.drizzle.ts';\n */\nconst REPO_DOC = 'collaborator';" },

  # ── module-boundary ───────────────────────────────────────────────────────────────────────────
  { id => 'MB-S1', smoke => 'module-boundary', what => 'contracts importa domínio de partners pelo alias #src',
    file => $CTR, find => $CTR_ANCHOR,
    replace => "$CTR_ANCHOR\nimport type { Collaborator } from '#src/modules/partners/domain/collaborator/types.ts';" },
  { id => 'MB-S2', smoke => 'module-boundary', what => 'contracts importa domínio de partners por caminho relativo',
    file => $CTR, find => $CTR_ANCHOR,
    replace => "$CTR_ANCHOR\nimport type { Collaborator } from '../../../partners/domain/collaborator/types.ts';" },

  # ── domain-no-throw ───────────────────────────────────────────────────────────────────────────
  { id => 'DNT-S1', smoke => 'domain-no-throw', what => 'kernel lança exceção',
    file => $KERNEL, find => $KERNEL_CONST,
    replace => "$KERNEL_CONST\nconst assertLength = (s: string): void => {\n  if (s.length !== CPF_LENGTH) throw new Error('cpf');\n};" },
  { id => 'DNT-F1', smoke => 'domain-no-throw', expect => 'pass',
    what => 'erro kebab-case que contém a palavra (string, não statement)',
    file => $KERNEL, find => $KERNEL_CONST,
    replace => "$KERNEL_CONST\nexport type CpfPolicyError = 'no-throw-allowed';" },

  # ── domain-clock-injection ────────────────────────────────────────────────────────────────────
  { id => 'DC-S1', smoke => 'domain-clock-injection', what => 'kernel lê o relógio com new Date()',
    file => $KERNEL, find => $KERNEL_CONST,
    replace => "$KERNEL_CONST\nconst stamp = (): Date => new Date();" },
  { id => 'DC-S2', smoke => 'domain-clock-injection', what => 'kernel lê o relógio com Date.now()',
    file => $KERNEL, find => $KERNEL_CONST,
    replace => "$KERNEL_CONST\nconst stampMs = (): number => Date.now();" },

  # ── http-edge-boundary ────────────────────────────────────────────────────────────────────────
  { id => 'HE-S1', smoke => 'http-edge-boundary', what => 'kernel importa zod',
    file => $KERNEL, find => $KERNEL_IMPORT,
    replace => "$KERNEL_IMPORT\nimport { z } from 'zod';" },
  { id => 'HE-S2', smoke => 'http-edge-boundary', what => 'kernel carrega zod com import() dinâmico',
    file => $KERNEL, find => $KERNEL_IMPORT,
    replace => "$KERNEL_IMPORT\nconst loadZod = () => import('zod');" },

  # ── no-inprocess-event-bus ────────────────────────────────────────────────────────────────────
  { id => 'EB-S1', smoke => 'no-inprocess-event-bus', what => "shared importa EventEmitter de 'node:events'",
    file => $KERNEL, find => $KERNEL_IMPORT,
    replace => "$KERNEL_IMPORT\nimport { EventEmitter } from 'node:events';" },
  { id => 'EB-S2', smoke => 'no-inprocess-event-bus', what => "shared importa EventEmitter de 'events' (mesmo módulo, sem prefixo)",
    file => $KERNEL, find => $KERNEL_IMPORT,
    replace => "$KERNEL_IMPORT\nimport { EventEmitter } from 'events';" },
];
