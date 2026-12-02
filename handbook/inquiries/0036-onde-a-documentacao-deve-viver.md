---
inquiry: 0036
title: 'Onde a documentação deve viver — o critério do `grep` e os 30 MB de handbook/reference'
state: open
opened: 2026-09-02
last_reviewed: 2026-12-02
open_outputs: 2 # destino do reference/ e do specs/ — ver §6
---

# Inquiry-0036: Onde a documentação deve viver — o critério do `grep` e os 30 MB de `handbook/reference`

- **Opened by:** Claude Code, na branch `chore/organiza-arvore-e-docs`
- **Asked to:** dono do repo — a decisão move 84 % do volume documental e reescreve 707 citações do harness
- **Impact:** decisão operacional sobre a árvore do repositório · afeta 12 agentes de `.claude/agents/`

---

## 1. Contexto

O repositório acumulou quatro árvores de documentação com propósitos sobrepostos — `handbook/`,
`docs/`, `context/` e `_workspace/` — e a percepção de quem trabalha nele é que **arquivo parado
demais gera mais ruído que informação**.

A premissa que motivou a pergunta precisa de uma correção factual antes de qualquer decisão: o Claude
Code **não lê esses diretórios automaticamente**. O que entra em contexto sem pedir é o
[`CLAUDE.md`](../../CLAUDE.md) e as rules de `.claude/rules/` que casam por `path_glob_match`. Esses
quatro diretórios só entram quando **um agente vai buscá-los**.

O custo real, portanto, não é leitura automática — é **poluição do espaço de busca**: todo `grep -r`
do repositório atravessa 1.061 arquivos de documentação de fornecedor.

---

## 2. Pergunta(s) feita(s)

```
Analise onde no gh do core-api FICARIA melhor os arquivos que existem dentro de handbook/,
_workspace/, context/ e docs/. Quero usar o github/core-api como ferramenta para organizar
tudo de uma maneira que tenha: versão, temporalidade, facilidade de lida e visibilidade,
sem causar conflito na branch e no source em si.
```

---

## 3. Respostas / Investigação

### 2026-09-02 — medição da árvore (fonte primária: o próprio repositório)

Atividade medida por `git log --since='90 days ago'` — **não** por `mtime`, que numa worktree recém-criada
reporta a hora do checkout e marcaria todo arquivo como alterado hoje. Acoplamento medido por citações a
cada diretório dentro de `.claude/`.

| Diretório                | Arq.  | Commits/90d | Refs em `.claude/` |
| :----------------------- | ----: | ----------: | -----------------: |
| `handbook/architecture`  |    75 |          51 |                169 |
| `handbook/inquiries`     |    39 |          29 |                 15 |
| `handbook/infrastructure`|    14 |          27 |                  0 |
| `handbook/tickets`       |    33 |          24 |                  0 |
| `context/`               |   102 |          17 |                  1 |
| `handbook/reviews`       |     4 |           7 |                  0 |
| `handbook/domain_questions` | 22 |           6 |                 13 |
| `handbook/reference`     | 1061 |           6 |            **707** |
| `docs/`                  |     8 |           5 |                  0 |
| `handbook/specs`         |   381 |           4 |                  2 |
| `handbook/interviews`    |    51 |       **0** |                 18 |
| `handbook/legacy_docs`   |     4 |       **0** |                  0 |

`handbook/reference` + `handbook/specs` somam **1.442 de 1.720 arquivos** — 84 % do volume.

### 2026-09-02 — o que cada primitiva do GitHub entrega

| Primitiva                     | Versão      | Temporalidade | Zero conflito com o source | Agente faz `grep`? |
| :---------------------------- | :---------- | :------------ | :------------------------- | :----------------- |
| Repo (hoje)                   | ✅ commit   | ⚠️ só `git log` | ❌ polui diff e busca      | ✅                 |
| Wiki (`.wiki.git`)            | ✅ git próprio | ⚠️         | ✅ repo separado           | ⚠️ só se clonar    |
| Discussions                   | ❌          | ✅ nativa     | ✅                         | ❌                 |
| Issues                        | ❌          | ✅ nativa     | ✅                         | ❌                 |
| Releases (asset `.tar.gz`)    | ✅ tag      | ✅            | ✅                         | ❌                 |
| Repo separado + submodule     | ✅          | ✅            | ✅                         | ✅                 |

---

## 4. Análise interna

**O eixo que decide não é "isso é documentação?" — é "algum agente precisa `grep`ar isso?"** Discussions
e Issues são invisíveis para busca local: o que o harness lê tem de continuar sendo arquivo em disco.
É esse critério, e não a natureza do texto, que separa o que sai do que fica.

O `handbook/reference` é o caso extremo dos dois lados: **quase imóvel** (6 commits em 90 dias, é
documentação de fornecedor vendorizada) e **o mais acoplado de todos** (707 citações). Tirá-lo limpa
toda busca no repositório; tirá-lo errado cega 12 agentes de uma vez.

### Alternativas avaliadas

| Alternativa | Prós | Contras | Veredito |
| :--- | :--- | :--- | :--- |
| **A** — Repo separado `core-api-reference` + git submodule | `grep` do agente continua funcionando; 30 MB saem do diff, do clone raso e da busca; doc de fornecedor ganha versão própria e independente do produto | reescrever 707 caminhos; todo clone precisa de `--recurse-submodules`; CI precisa do checkout recursivo | ⏳ candidata |
| **B** — Não mexer | risco zero para os 12 agentes | 1.061 arquivos poluindo toda busca, permanentemente | ⏳ status quo |
| **C** — Migrar para o MCP `acdg-skills` | elimina o peso por completo; a base de teoria já é servida por MCP no fluxo atual | cria dependência de rede para ler doc; **não verificável hoje** — o servidor está fora do ar (`ENOTFOUND mcp-server.tailf5e6ca.ts.net`), então não há como inventariar o que já está indexado | ⏳ bloqueada por medição |
| **D** — Wiki do GitHub | zero conflito com o source; versionado em git próprio | o agente perde o `grep` local a menos que clone o `.wiki.git`, o que recria o problema | ❌ rejeitada — falha no critério decisivo |

---

### 2026-09-02 (mais tarde) — o bloqueador mudou de natureza

O host `mcp-server.tailf5e6ca.ts.net` **voltou a resolver** e a tailnet está ativa. O `ENOTFOUND` do início
da sessão era queda de rede, não servidor desligado. Mas os servidores MCP conectam **na inicialização da
sessão**: uma sessão que começou com o host fora do ar não os recupera enquanto durar.

O bloqueador deixou de ser "o servidor está fora" e passou a ser "esta sessão não alcança o MCP" — o que
uma sessão nova resolve sozinha.

### Revisão de 2026-12-02 — o gatilho não está cumprido, e a premissa de C perdeu chão

Revisão dos 90 dias do `INQUIRY-HYGIENE`, conferida contra a `dev` em `d6a020ae`. Existência medida por
`git ls-files`; atividade por `git log --since=2026-09-03`; acoplamento por `git grep -o`.

**O gatilho da §5 — "uma sessão nova, com o MCP `acdg-skills` conectado no boot" — não está cumprido.**
Não há de onde uma sessão nova conectá-lo:

- `.mcp.json:2` declara `"mcpServers": {}`. O `acdg-skills` aparece só em `.mcp.json:4-9`, num bloco
  `_fallback` que o próprio arquivo diz, em `.mcp.json:5`, que "não é um server MCP".
- O caminho desse fallback, `.mcp.json:6`, é `/Users/gabriel_aderaldo/...`: um caminho de macOS, ausente
  na máquina desta revisão. O `pathRelativoAoRepo` de `.mcp.json:7` também não existe nela.
- A configuração de usuário do Claude Code desta máquina não registra o servidor, e
  `mcp-server.tailf5e6ca.ts.net` não resolve hoje (`getent hosts` vazio).

**O que mudou desde 02/09 e enfraquece a alternativa C, sem decidi-la:** `.mcp.json:8` declara as áreas do
`acdg-skills`: `architecture`, `clean-code`, `database`, `ddd`, `requirements`, `security` e `tdd`. É
teoria canônica, não documentação de fornecedor. Os subdiretórios de `handbook/reference/` com mais
arquivos são `bruno` (191), `drizzle` (172), `magalu-cloud` (169), `claude-code` (139), `pnpm` (122),
`mysql` (77) e `nodejs` (66), e nenhum casa com uma área declarada. Pelo que está versionado, a cobertura
que decide entre A e C tende a zero. O inventário do servidor, que a §5 pede, continua não feito. Trocar a
pergunta "quanto o MCP já serve?" pela leitura das áreas declaradas é decisão do dono do repo.

**A medição da §3, refeita:**

| Medida                                         | 2026-09-02 |          2026-12-02 | Fonte                                                       |
| :--------------------------------------------- | ---------: | ------------------: | :---------------------------------------------------------- |
| Arquivos em `handbook/reference/`              |      1.061 |               1.061 | `git ls-files handbook/reference`                           |
| Commits em `handbook/reference/` nos 90 dias   |          6 |               **0** | `git log --since=2026-09-03 -- handbook/reference`          |
| Ocorrências de `handbook/reference` em `.claude/` |        707 |   649 (520 linhas, 63 arq.) | `git grep -o 'handbook/reference' -- .claude`          |
| Agentes de `.claude/agents/` que o citam       |         12 |          12 (de 14) | `git grep -l 'handbook/reference' -- .claude/agents`        |
| Citações em `src/` (TSDoc e comentário)        |   não medido |           6 em 6 arq. | `git grep -o 'handbook/reference' -- src`                 |
| Citações em `tests/`, `scripts/` e `README.md` |   não medido |  6 · 2 · 4 | idem                                                        |
| Arquivos em `handbook/specs/`                  |        381 |                 381 | `git ls-files handbook/specs`                               |
| Commits em `handbook/specs/` nos 90 dias       |          4 |                   2 | os dois da issue #1057 (`5f646eb4`, `8d8f1bb7`)             |

Em `525c0392`, o commit que gravou esta inquiry, a mesma contagem dá 712 ocorrências e 13 agentes. Os
707 eram uma medição um pouco anterior, com o mesmo método. A queda para 649 veio de 37 commits que
mexeram em `.claude/` desde então, não de uma migração.

O custo de mover o `reference/` ficou maior do que a §4 dizia: além do harness, há citação com âncora de
linha em código, como `src/server.ts:85` (`handbook/reference/nodejs/Process.md:4156-4163`), e o espelho do
gate de links aponta para o caminho em `scripts/handbook/link-scan.ts:252`. Nenhum gate cobre citação de
`handbook/reference/` em skill ou agente: `tests/cleanup/harness-cites-live-paths.test.ts:41` só lista
`src/modules/*`. Uma migração para A precisa de gate novo, ou quebra em silêncio. Nenhuma rule de
`.claude/rules/` cita `handbook/reference` (zero ocorrências).

**O `handbook/specs/` deixou de ter 2 consumidores.** Fora de `handbook/` ele é citado em 3 linhas de
`.claude/`, 6 de `scripts/` e 9 de `tests/`. Quatro scripts de `scripts/handbook/` (`link-scan.ts:7`,
`inquiry-index.ts:6`, `refs.ts:8`, `tombstone.ts:9`) apontam o plano
`handbook/specs/041-handbook-reference-integrity/plan.md` como origem, e `scripts/handbook/refs.ts:42`
registra `handbook/specs` como diretório de identificadores. O acoplamento continua pequeno, mas não é
mais "350× menor".

**O que a §5 deu como já decidido, conferido:** `context/`, `docs/` e `_workspace/` têm zero arquivos
versionados. `handbook/operations`, `research` e `po-feedback` também. O repositório tem Discussions ativas
(`has_discussions: true`, 12 discussões). `handbook/reviews/` (4) e `handbook/incidents/` (3) ficaram de
propósito: o commit `525c0392` explica que são citados como justificativa por `src/` e `tests/`. A issue
[#960](https://github.com/ERP-Bem-Comum/core-api/issues/960) foi fechada em 2026-11-18.

### Revisão de 2026-12-02 (mais tarde) — o inventário, feito com a biblioteca no lugar do `acdg-skills`

O dono do repo indicou, para valer **por enquanto**, a biblioteca pessoal (o repositório `biblioteca-rpg`,
servido pelo MCP `biblioteca`) como substituta do `acdg-skills`. O acervo está no meio de uma reforma grande.
Esse MCP é configurado no nível do usuário, não no `.mcp.json`, e estava conectado nesta sessão. Com ele, o
inventário que a §5 pedia ficou possível. Medido em 02/12:

- **Índice:** gerado em 2026-12-01, com 131 obras e 50.712 trechos (`status` do MCP). A busca semântica estava
  sem embeddings, então as consultas abaixo são lexicais.
- **As 7 áreas que o `acdg-skills` declarava (`.mcp.json:8`) estão cobertas por livros**, na seção CDD 005
  (`listar_obras`): arquitetura (Fielding, Newman, Parnas), código limpo (Fowler, _Refactoring_; Stemmler,
  _SOLID_; Shvets), banco de dados (Ramakrishnan e Gehrke), DDD (Evans; Vernon), requisitos (Moraes e Lopes;
  Helm), segurança (Mueller) e TDD (Beck). Como fonte de teoria, a substituição se sustenta.
- **Documentação de fornecedor: nenhuma.** `buscar` em modo lexical por `drizzle`, `pnpm` e `fastify` devolve
  zero resultados. Por `innodb_lock_wait_timeout`, só devolve trechos genéricos sobre _timeout_, e nenhum é do
  manual do MySQL. O acervo é de livros, organizado pela CDD.
- O `CLAUDE.md` da biblioteca prevê uma pasta vizinha `Documentação/` ("documentação de linguagens e
  ferramentas, uma pasta por ferramenta"), fora da CDD, do catálogo e da busca. Em 02/12 ela não existia
  nesta máquina.

**Resposta à pergunta da §5 ("quanto do `reference/` o MCP já serve?"): hoje, zero.** Os maiores
subdiretórios de `handbook/reference/` (bruno, drizzle, magalu-cloud, claude-code, pnpm, mysql, nodejs) não
têm correspondente no acervo. Mesmo que a `Documentação/` passe a recebê-los, ela é pessoal e local: não
chega ao clone de outro contribuidor nem ao CI deste repositório, que é público. Assim, C falha no critério
decisivo da §4 ("algum agente precisa `grep`ar isso?") para todos menos o dono do repo. Para a teoria, a
biblioteca resolve. Para doc de fornecedor, a escolha volta a ser entre **A** e **B**.

O `_fallback` do `.mcp.json:3-10` continua apontando para o `acdg-skills`, num caminho de macOS que não existe.

**Estado:** segue `open`. O inventário está feito, e as duas saídas da §6 são decisão do dono do repo.

---

## 5. Decisão final

**PENDENTE, e agora destravável.** A alternativa **C** passou a ser avaliável: basta uma sessão nova, com o
MCP `acdg-skills` conectado no boot, para inventariar o que ele já indexa e comparar com os 1.061 arquivos
de `handbook/reference/`.

A pergunta a responder com esse inventário, e que decide entre **A** e **C**: *quanto do `reference/` o
`acdg-skills` já serve?* Se a cobertura for alta, **C** elimina o peso sem custo de migração e a decisão é
sobre aceitar dependência de rede para ler doc. Se for baixa, **A** é o caminho, e o custo real é reescrever
os 707 caminhos — mecânico, mas amplo o bastante para pedir gate próprio.

**O que NÃO fazer sem esse número:** criar o repositório separado. É ação externa, e escolher A por descarte
de C não medido repete o erro que esta mesma sessão cometeu com `context/decisions/` — classificar por
aparência e descobrir o consumidor depois.

O que **já foi decidido** nesta sessão, e não depende deste bloqueador:

- `context/` (102 arquivos) — removido; o git preserva o histórico.
- Datado e episódico (`operations/`, `incidents/`, `reviews/`, `research/`, `po-feedback/`,
  `_workspace/debate-ambiente-de-dados/`) — vai para Discussions, que tem temporalidade nativa.
- Norma viva (`architecture/`, `inquiries/`, `domain_questions/`, `runbooks/`, `infrastructure/`) —
  fica no repositório, versionada com o código e revisada por PR.

---

## 6. Saídas (outputs concretos)

- [ ] Destino do `handbook/reference/` (1.061 arq · 707 refs) — reavaliar com o MCP `acdg-skills` no ar.
      **[02/12]** Inventário feito com o MCP `biblioteca` no lugar dele: cobre a teoria e zero da doc de
      fornecedor. A escolha fica entre A e B (ver §3, "Revisão de 2026-12-02 (mais tarde)").
- [ ] Destino do `handbook/specs/` (381 arq · 2 refs · 4 commits/90d) — provável mesmo caminho do `reference/`.
- [x] Issue [#960](https://github.com/ERP-Bem-Comum/core-api/issues/960) — a skill canônica de domínio
      cita `handbook/domain/`, aposentado por redirect, e o gate de links não vê caminho em código inline.

---

## 7. Referências

- [`handbook/redirects.json`](../redirects.json) — mecanismo de caminho aposentado com destino declarado.
- [`scripts/handbook/link-scan.ts`](../../scripts/handbook/link-scan.ts) — gate de links; `pnpm run docs:links`.
- [ADR-0057](../architecture/adr/0057-claude-md-as-canonical-agent-doc.md) — âncoras históricas para
  `context/decisions/` **MUST NOT** ser reescritas.
- [ADR-0064](../architecture/adr/0064-outbox-fanout-per-consumer-progress.md) §"Limite conhecido" —
  ancora um gatilho normativo em `context/planning/ASYNC-MESSAGING-STRATEGY.md:176`.
