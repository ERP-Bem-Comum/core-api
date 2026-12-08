# Catálogo de defeitos para medir a taxa de detecção de falha (TDF) dos smokes E2E.
#
# Cada defeito é UMA edição pequena e realista no código da aplicação, escolhida por ser visível a
# um cliente HTTP — é o que um teste caixa-preta tem obrigação de pegar. `find` precisa casar
# EXATAMENTE uma vez no arquivo; o harness recusa o defeito se casar zero ou mais de uma vez, para
# que uma refatoração do código não transforme o defeito em no-op silencioso (e o placar em mentira).
#
# Campos: id, smoke (quem tem a obrigação de pegar), what (o defeito em uma linha), file, find, replace.
# `blocked` (opcional): motivo pelo qual NENHUM teste pode pegar o defeito no estado atual do código.
# `equivalent` (opcional): o defeito não muda o comportamento observável — outra camada já garante o
# mesmo resultado. Medido, não suposto: o motivo cita o que se observou. Os dois ficam listados e
# fora da conta da TDF.

use strict;
use warnings;
use utf8;

# Medido em 2026-11-19: sem a checagem no use case, o cliente continua recebendo 409, porque o
# adapter traduz a violação do índice UNIQUE do banco no mesmo erro nomeado. Defesa em profundidade —
# um teste caixa-preta não distingue (nem deve distinguir) qual camada protegeu.
my $UNIQUE_IN_DB = 'o UNIQUE do banco devolve o mesmo 409 pelo adapter (medido em 2026-11-19)';

# Enquanto o RBAC estiver fixado em `bypass` no composition root (`src/server.ts`, #634), tirar um
# `authorize` é no-op: não há comportamento diferente para observar. Ao religar, apagar esta marca.
my $RBAC_BYPASS = 'RBAC fixado em bypass em src/server.ts (#634) — remover um authorize é no-op';

my $AUTH_PLUGIN = 'src/modules/auth/adapters/http/plugin.ts';
my $AUTH_UC     = 'src/modules/auth/application/use-cases';
my $CTR_PLUGIN  = 'src/modules/contracts/adapters/http/plugin.ts';
my $PAR_PLUGIN  = 'src/modules/partners/adapters/http/plugin.ts';
my $PAR_UC      = 'src/modules/partners/application/use-cases';

return [
  # ── auth ──────────────────────────────────────────────────────────────────────────────────────
  {
    id => 'A1', smoke => 'auth', what => 'register responde 200 em vez de 201',
    file => $AUTH_PLUGIN,
    find => "        return sendResult(reply, mapped, {\n          ok: 201,",
    replace => "        return sendResult(reply, mapped, {\n          ok: 200,",
  },
  {
    id => 'A2', smoke => 'auth', what => 'login aceita senha errada',
    file => "$AUTH_UC/authenticate-user.ts",
    find => "    if (!verified.value) {",
    replace => "    if (false) {",
  },
  {
    id => 'A3', smoke => 'auth', what => 'rota autenticada aceita token inválido',
    file => 'src/modules/auth/adapters/http/auth-hook.ts',
    find => "    if (!result.ok) {\n      return sendUnauthorized(req, reply);\n    }\n    req.userId = result.value.userId;",
    replace => "    if (!result.ok) {\n      req.userId = '00000000-0000-4000-8000-000000000000';\n      return undefined;\n    }\n    req.userId = result.value.userId;",
  },
  {
    id => 'A4', smoke => 'auth', what => 'refresh devolve o mesmo refresh token (não rotaciona)',
    file => "$AUTH_UC/refresh-access-token.ts",
    find => "      refreshToken: secret.token,",
    replace => "      refreshToken: cmd.refreshToken,",
  },
  {
    id => 'A5', smoke => 'auth', what => 'logout responde 204 sem revogar a sessão',
    file => "$AUTH_UC/revoke-session.ts",
    find => "    return deps.refreshTokenRepo.save(RefreshToken.revoke(found.value, deps.clock.now()));",
    replace => "    return ok(undefined);",
  },
  {
    id => 'A6', smoke => 'auth', what => 'replay de refresh já rotacionado não revoga a cadeia (roubo de sessão)',
    file => "$AUTH_UC/refresh-access-token.ts",
    find => "          const revoked = await revokeChain(deps, current.userId, now);\n          if (!revoked.ok) return revoked;\n          return err('refresh-token-rotated');",
    replace => "          return err('refresh-token-rotated');",
  },
  {
    id => 'A7', smoke => 'auth', what => 'register não recusa e-mail já cadastrado', equivalent => $UNIQUE_IN_DB,
    file => "$AUTH_UC/register-user.ts",
    find => "    if (existing.value !== null) return err('email-already-registered');",
    replace => "",
  },
  {
    id => 'A8', smoke => 'auth', what => 'política de senha aceita senha de 4 caracteres',
    file => 'src/modules/auth/domain/credential/password-policy.ts',
    find => "  if (raw.length < minLength) return err('password-too-short');",
    replace => "  if (raw.length < 4) return err('password-too-short');",
  },
  {
    id => 'A9', smoke => 'auth', what => '/me devolve outro userId',
    file => $AUTH_PLUGIN,
    find => "        return { userId: req.userId, permissions:",
    replace => "        return { userId: '00000000-0000-4000-8000-000000000000', permissions:",
  },

  # ── contracts ─────────────────────────────────────────────────────────────────────────────────
  {
    id => 'C1', smoke => 'contracts', what => 'GET /contracts/:id sem exigir contract:read', blocked => $RBAC_BYPASS,
    file => $CTR_PLUGIN,
    find => "      url: '/contracts/:id',\n      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.read)],",
    replace => "      url: '/contracts/:id',\n      preHandler: [hooks.requireAuth],",
  },
  {
    id => 'C2', smoke => 'contracts', what => 'POST /contracts sem exigir contract:write', blocked => $RBAC_BYPASS,
    file => $CTR_PLUGIN,
    find => "      url: '/contracts',\n      preHandler: [hooks.requireAuth, hooks.authorize(CONTRACT_PERMISSION.write)],",
    replace => "      url: '/contracts',\n      preHandler: [hooks.requireAuth],",
  },
  {
    id => 'C3', smoke => 'contracts', what => 'GET /contracts devolve lista vazia',
    file => $CTR_PLUGIN,
    find => "            items: items.map((c) =>\n              contractToListItem(c, programBlockFromSnapshots(c.programId, snapshots)),\n            ),",
    replace => "            items: [],",
  },
  {
    id => 'C4', smoke => 'contracts', what => 'contrato Active grava o valor em reais no lugar de centavos',
    file => $CTR_PLUGIN,
    find => "          signedAt: body.signedAt,\n          originalValueCents: body.originalValueCents,",
    replace => "          signedAt: body.signedAt,\n          originalValueCents: Math.round(body.originalValueCents / 100),",
  },

  # ── collaborators ─────────────────────────────────────────────────────────────────────────────
  {
    id => 'K1', smoke => 'collaborators', what => 'deactivate responde 200 sem persistir',
    file => "$PAR_UC/deactivate-collaborator.ts",
    find => "    const saved = await deps.collaboratorRepo.save(transition.value.collaborator);\n    if (!saved.ok) return saved;\n\n    const recorded = await deps.historyRepo.record({\n      collaboratorId: cmd.collaboratorId,\n      eventType: 'CollaboratorDeactivated',",
    replace => "    const recorded = await deps.historyRepo.record({\n      collaboratorId: cmd.collaboratorId,\n      eventType: 'CollaboratorDeactivated',",
  },
  {
    id => 'K2', smoke => 'collaborators', what => 'reactivate responde 200 sem persistir',
    file => "$PAR_UC/reactivate-collaborator.ts",
    find => "    const saved = await deps.collaboratorRepo.save(transition.value.collaborator);\n    if (!saved.ok) return saved;\n\n    const recorded = await deps.historyRepo.record({\n      collaboratorId: cmd.collaboratorId,\n      eventType: 'CollaboratorReactivated',",
    replace => "    const recorded = await deps.historyRepo.record({\n      collaboratorId: cmd.collaboratorId,\n      eventType: 'CollaboratorReactivated',",
  },
  {
    id => 'K3', smoke => 'collaborators', what => 'complete-registration responde 200 sem persistir',
    file => "$PAR_UC/complete-collaborator-registration.ts",
    find => "    const saved = await deps.collaboratorRepo.save(transition.value.collaborator);\n    if (!saved.ok) return saved;\n\n    // Spec 131",
    replace => "    // Spec 131",
  },
  {
    id => 'K4', smoke => 'collaborators', what => 'register de colaborador não recusa CPF duplicado', equivalent => $UNIQUE_IN_DB,
    file => "$PAR_UC/register-collaborator.ts",
    find => "    if (byCpf.value !== null) return err('register-collaborator-cpf-duplicate');",
    replace => "",
  },
  {
    id => 'K5', smoke => 'collaborators', what => 'CPF com dígito verificador errado é aceito',
    file => 'src/shared/kernel/cpf.ts',
    find => "  return isValidCpfDigits(digits) ? ok(digits as Cpf) : err('invalid-cpf');",
    replace => "  return ok(digits as Cpf);",
  },
  {
    id => 'K6', smoke => 'collaborators', what => 'GET /collaborators sem exigir collaborator:read', blocked => $RBAC_BYPASS,
    file => $PAR_PLUGIN,
    find => "      url: '/collaborators',\n      preHandler: [hooks.requireAuth, hooks.authorize(COLLABORATOR_PERMISSION.read)],",
    replace => "      url: '/collaborators',\n      preHandler: [hooks.requireAuth],",
  },
  {
    id => 'K7', smoke => 'collaborators', what => 'POST /collaborators sem exigir collaborator:write', blocked => $RBAC_BYPASS,
    file => $PAR_PLUGIN,
    find => "      url: '/collaborators',\n      preHandler: [hooks.requireAuth, hooks.authorize(COLLABORATOR_PERMISSION.write)],",
    replace => "      url: '/collaborators',\n      preHandler: [hooks.requireAuth],",
  },
];
