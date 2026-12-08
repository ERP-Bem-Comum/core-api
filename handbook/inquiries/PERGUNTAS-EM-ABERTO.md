[← Voltar ao README de Inquiries](./README.md)

# ❓ Perguntas em Aberto

> Checklist executivo das perguntas pendentes nas inquiries de estado **`open`** e **`blocked`**. O estado
> canônico vive no frontmatter de cada arquivo — este documento **não** é fonte de verdade de estado, é
> recorte de _o que ainda falta responder_. Para contexto, fundamentação e alternativas pesadas, sempre
> voltar à inquiry-fonte linkada em cada bloco.

- **Última revisão da prosa:** 2026-12-08 — a 0041 abriu, com o plano de pôr bibliotecas e runtime do Node atrás de abstrações nossas e sete perguntas ao dono do repo. Revisão anterior em 2026-12-07 — a 0040 abriu em 04/12 e virou `decided` em 07/12, com o [ADR-0079](../architecture/adr/0079-aggregate-creation-by-direct-insert.md) e o conserto aplicado; não chegou a ter bloco versionado aqui. Revisão anterior em 2026-12-02 — revisão dos 90 dias de três inquiries: a 0026 virou `deferred`, por decisão do dono do repo (perguntas 3 e 4 respondidas, o resto preso a gatilho), e o bloco saiu daqui; a 0035 segue `open`, e a premissa de (b1) e (b2) caiu; a 0036 segue `open`, com o inventário feito pelo MCP `biblioteca` no lugar do `acdg-skills` (revisão anterior em 2026-11-23: a 0031 virou `decided`, porque o gatilho estava cumprido desde 24/08; a 0032 segue `open`, com a resposta da P.O. de 23/11 sobre título Transmitido)

<!-- BEGIN:generated -->

- **Inquiries cobertas:** 6 de 41 — [0032](./0032-titulo-remetido-fronteira-do-agregado.md) · [0035](./0035-norma-de-migration-e-proibicao-de-odku.md) · [0036](./0036-onde-a-documentacao-deve-viver.md) · [0038](./0038-fim-do-compose-como-modelo-de-execucao.md) · [0039](./0039-postgresql-no-lugar-do-mysql.md) · [0041](./0041-bibliotecas-e-runtime-atras-de-abstracao.md)
- **Total de perguntas em aberto:** **15**

As demais 35 estão `decided` (26), `deferred` (6, com gatilho declarado) ou `superseded` (3) — nenhuma
espera resposta de alguém. Ver [`INDEX.md`](./INDEX.md).

<!-- END:generated -->

---

## Visão geral

| Inquiry | Estado | Aguardando | Bloqueia | # |
| :--- | :--- | :--- | :--- | ---: |
| [0032](#inquiry-0032--título-remetido-pertence-ao-documento) | `open` | ✅ P.O. respondeu em 02/09 e revisou em 23/11 (nada se edita em Transmitido; saída futura = "destransmitir"); restam as 4 saídas, que são execução, e o desenho do "destransmitir" com a P.O. | ADR novo sobre a fronteira `Document`↔`Payable`; a Fatia B do ajuste de nota, cuja decisão de base era esperar o merge do PR [#814](https://github.com/ERP-Bem-Comum/core-api/pull/814) — premissa vencida, ele já está integrado; a `.claude/rules/domain.md`, que passa a mentir sobre o código assim que a S1 entrar | 5 |
| [0035](#inquiry-0035--duas-normas-que-a-medição-contradiz) | `open` | Dono do repo — as duas saídas mexem em norma, não em código | Anti-padrão nº 4 do `CLAUDE.md`; §"Padrão de upsert" do [ADR-0020](../architecture/adr/0020-mysql-only-supersedes-dual-dialect.md) — nenhuma bloqueia código hoje | 4 |
| [0036](#inquiry-0036--onde-a-documentação-deve-viver) | `open` | Dono do repo, entre A e B. Revisada em 02/12: o inventário pelo MCP `biblioteca`, no lugar do `acdg-skills`, cobre a teoria e zero da doc de fornecedor | Nada de código — decide o layout do repositório: 1.442 arquivos (84 % do volume) e 649 citações do harness | 2 |
| [0038](#inquiry-0038--o-fim-do-composeyaml-como-modelo-de-execução) | `open` | Dono do repo em (a); em (b), olhar o `ERP-INFRA` | Remoção dos serviços do `compose.yaml` — hoje o único caminho local de integração, usado pelos 4 scripts de e2e; e a direção `compose → taskdef` que três artefatos afirmam e o [ADR-0068](../architecture/adr/0068-env-fail-fast-every-environment.md) nega | 2 |
| [0039](#inquiry-0039--postgresql-no-lugar-do-mysql-84) | `open` | Quem trabalha nela — P1 a P5 respondidas em 23/11 (premissas do ADR-0013 caíram; PG 18.7 em todos os ambientes; stack provada por spike; deadlocks e linha de base medidos); balanço mudar × não mudar favorece mudar; resta escrever o ADR | Supersede do [ADR-0013](../architecture/adr/0013-mysql-database-engine.md) e do [ADR-0020](../architecture/adr/0020-mysql-only-supersedes-dual-dialect.md); a reescrita do SQL, que deve nascer já no engine escolhido | 1 |
| [0041](#inquiry-0041--bibliotecas-e-runtime-do-node-atrás-de-abstrações-nossas) | `open` | Quem trabalha nela — as sete perguntas foram respondidas pelo Gabriel em 08/12; resta escrever o ADR da regra geral, depois que o número 0080 entrar na `dev` | A rule em `.claude/rules/` com a regra de desenho. As ondas de refatoração **não** estão bloqueadas: seguem as decisões da §5 da inquiry | 1 |

---

## Inquiry-0032 — Título remetido pertence ao documento?

> **Origem:** [`0032-titulo-remetido-fronteira-do-agregado.md`](./0032-titulo-remetido-fronteira-do-agregado.md) §5 e §6
> **Aberta em:** 2026-08-23 · **Destinatário:** P.O. (decisão de produto, pendente) e Gabriel (execução das saídas decididas)
> **Por que importa:** um título já enviado ao banco não pode ser apagado por um `save` do documento — e a
> recusa precisa **dizer ao operador o quê e por quê**, não devolver erro genérico. A decisão de produto
> registrada é parcial ("deixe explicado no ERRO que lançarmos que é recusa e por quê; no front a P.O.
> poderá nos corrigir"), e a segunda pergunta — o que o operador deveria ver ao corrigir uma nota cujo
> título já foi remetido — segue sem resposta da P.O.

**Bloqueador para fechar:** as quatro saídas abaixo já estão **decididas** e esperam execução, não decisão.
~~O que ainda espera terceiro é a forma da recusa na tela.~~ ✅ **[02/09] A forma da recusa na tela foi
respondida pela P.O.** — recusa antecipada por `FieldLocks` (campos financeiros somente-consulta, motivo
visível), mensagem nomeando **qual título e em qual remessa**, e ~~**sim** ao caminho de escape para
campos não-financeiros~~. Texto integral em `0032-…md` §3 e na discussion #956.

✅ **[23/11] A P.O. revisou o caminho de escape:** por enquanto **nada se edita** em documento com título
Transmitido, nem campo não-financeiro. O status segue Transmitido → Pago, como existe. A saída futura é
**"destransmitir", nunca "retransmitir"**, num fluxo que a P.O. vai desenhar. **Sem mensagem de recusa:** o
status e os campos travados bastam (supera a mensagem nomeando título e remessa de 02/09). Texto em `0032-…md` §3.
O encanamento de erro nomeado no front entrou em 02/09 (web-app#396). A decisão de base de 23/08 — a Fatia B esperar o
merge do PR #814, para não resolver conflito à mão na região onde a ordem dos locks se decide — **deixa de
valer nesta branch**, onde o #814 já está integrado.

- [ ] **S1.** Converter `DocumentError` inteiro para tagged error (invariante carrega evidência; validação
      simples fica nulária). Custo medido: **4** comparações por string — `generate-remittance.ts:85` e
      `bulk-update-due-date.ts:38,39,40`. ⚠️ Não converter pontualmente: string e objeto na mesma union
      forçam `typeof e === 'string'` em todo consumidor e quebram o exhaustive switch.
- [ ] **S2.** Atualizar `.claude/rules/domain.md` — ela prescreve string literal union e passaria a mentir
      sobre o código. Não é ADR, pode ser atualizada; mas deliberadamente, não como efeito colateral.
- [ ] **S3.** Classificar `1451` em `driver-error.ts` — o destino é o erro de recusa **com payload**, não um
      503 genérico. **Medido em 24/08:** chamando o repositório direto, o hard replace de documento com
      título em remessa viva falha `1451` **10 de 10 sem concorrência alguma** — é estado, não corrida.
      `driver-error.ts` declara `1213` e `1062`, não `1451` (conferido). ⚠️ O caminho HTTP **está
      guardado** (`adjust-document.ts:246` consulta e o domínio recusa com nome próprio), então o que
      resta é a janela entre a guarda, que roda FORA da transação, e o `DELETE`: se uma remessa nascer
      sobre aquele título nesse intervalo, o operador recebe `document-repository-failure` genérico
      existindo uma recusa nomeada a dois passos. **Severidade: média, latente — perde-se a mensagem,
      nunca o dado.**
- [ ] **S4.** `withDeadlockRetry` no `remittance-repository` — rede, não correção. ⚠️ A política atual é
      `maxAttempts: 3` **sem jitter**: duas transações que colidiram no mesmo instante voltam juntas.
- [ ] **S5.** Desenhar o fluxo **"destransmitir"** (nunca "retransmitir") — **P.O.** (decisão de 23/11).

---

## O que bloqueia o quê

```
0026 (b) ──(quando disparar)──► reabre a 0015      (as duas deferred, mesmo gatilho)
```

**As duas cadeias que esperavam a banca interna fecharam em 2026-11-04:** a fiscal (0014 → 0011 → ADR-0017)
foi respondida pelo ETL, e o ADR-0017 tem sucessor pendente na
[#1096](https://github.com/ERP-Bem-Comum/core-api/issues/1096); a de borda (0012) foi superada pela topologia
real. Das inquiries que restam aqui, nenhuma espera terceiro: ou dependem do dono do repo, ou de um gatilho.

---

## Como atualizar este arquivo

1. O estado canônico é o `state:` do frontmatter da inquiry, validado por [`tests/cleanup/inquiry-hygiene.test.ts`](../../tests/cleanup/inquiry-hygiene.test.ts) contra o conjunto fechado `open · blocked · decided · deferred · superseded`. Este arquivo **segue** aquele campo, nunca o contradiz.
2. Inquiry que sai de `open`/`blocked` → remover o bloco daqui e atualizar a contagem do topo.
3. Inquiry que entra em `open`/`blocked` com perguntas pendentes → adicionar bloco referenciando a fonte.
4. Pergunta respondida antes do fechamento → marcar `[x]` e riscar o texto, preservando o registro de que existiu (o bloco da 0012 fazia isso com a pergunta 6.4, resolvida antes do fechamento — ver a §6 de [`0012-bff-managed-api-gateway-vs-fastify.md`](./0012-bff-managed-api-gateway-vs-fastify.md)).
5. Atualizar **Última atualização** no topo.

---

## Inquiry-0035 — Duas normas que a medição contradiz

> **Origem:** [`0035-norma-de-migration-e-proibicao-de-odku.md`](./0035-norma-de-migration-e-proibicao-de-odku.md) §2 e §5
> **Aberta em:** 2026-09-01 · **Destinatário:** dono do repo — as duas saídas mexem em norma escrita, não em código
> **Por que importa:** nenhuma das duas produz defeito hoje. O custo é o de toda norma ficcional — quem lê o
> absoluto, não encontra a exceção escrita, e ou obedece contra a técnica ou desvia sem declarar. As duas têm a
> mesma forma: uma solução real generalizada para "sempre", que a prática depois teve de contrariar por razão
> técnica legítima.

- [ ] **(a1)** Reescrever o anti-padrão nº 4 do `CLAUDE.md` — hoje _"escrever migration à mão"_ é anti-padrão, e **46 das 123 migrations (37,4 %) foram editadas à mão**, por quatro limitações medidas do gerador (ordem por dependência, `ENGINE`/`CHARSET` que o Drizzle não expõe, fusão de cláusulas para `INPLACE, LOCK=NONE`, backfill entre DDLs). A norma proposta: _"gerar sempre, editar quando necessário, e **declarar** a edição"_ — o padrão que a `contracts/0020_busy_doctor_spectrum.sql` já pratica em 15 linhas de comentário.
- [ ] **(a2)** Se (a1) for aceita: o gate que cobra a declaração (marca de edição ⇒ comentário) entra em `tests/cleanup/`, com allowlist que nasce cheia e esvazia por fatia? _39 das 46 já têm comentário — a distância é curta._
- [ ] **(b1)** A proibição global de `ON DUPLICATE KEY UPDATE` na camada de agregado se sustenta **por uniformidade de padrão**, mesmo sem o risco do manual? _Medido: **0 dos 47 call sites** reúnem a condição do Refman ("tables with multiple unique indexes"); 44 são sobre tabela só-PK._ Se sim, o motivo escrito em `document-repository.drizzle.ts:8-12` precisa ser corrigido — hoje ele cita o manual, e o manual não sustenta o absoluto.
- [ ] **(b2)** Se (b1) for não: ADR novo que `supersede` a §"Padrão de upsert" do [ADR-0020](../architecture/adr/0020-mysql-only-supersedes-dual-dialect.md), declarando a condição real (tabela com ≥ 2 uniques colidíveis no mesmo caminho de escrita). _ADR aceito não se edita._

⚠️ **[02/12] A premissa de (b1) e (b2) caiu na revisão dos 90 dias.** O ADR-0020 não tem §"Padrão de upsert"
e **lista ODKU entre as features permitidas** (`0020-…md:89-93`). A proibição só existe em dois comentários de
adapter (`document-repository.drizzle.ts:8-12` e `remittance-repository.drizzle.ts:187-192`), então a (b2) não
tem o que `supersede`. E o "0 de 47" não vale para `fin_cedente_accounts`: PK mais `natural_key_uq`, e a edição
(`edit-cedente-account.ts:189`) pode colidir nas duas. Detalhes em `0035-…md` §3, "Revisão de 2026-12-02".

⚠️ **Correção de citação, independente da decisão:** o docblock de `document-repository.drizzle.ts` usa a numeração do Refman **8.0** — cita "§13.2.6.2" e "§15.7" (na 8.4: §15.2.7.2 e §17.7) e, em `:20`, "§15.7.2.4", que **na 8.4 é "SET RESOURCE GROUP Statement"**. O texto invocado sobrevive; a paráfrase é que omite a condição.

**O que NÃO se decide aqui:** o custo do substituto de ODKU em contenção — não medido, e exige banco com dado.

---

## Inquiry-0036 — Onde a documentação deve viver

> **Origem:** [`0036-onde-a-documentacao-deve-viver.md`](./0036-onde-a-documentacao-deve-viver.md) §4 e §5
> **Aberta em:** 2026-09-02 · **Destinatário:** dono do repo — move 84 % do volume documental e reescreve 707 citações do harness (649 na revisão de 2026-12-02)
> **Por que importa:** o critério que decide o destino de cada pasta não é "isso é documentação?", e sim **"algum
> agente precisa `grep`ar isso?"** — Discussions e Issues são invisíveis para busca local. `handbook/reference/` é o
> caso extremo dos dois lados: quase imóvel (6 commits em 90 dias) e o mais acoplado de todos (707 citações em
> `.claude/`). Tirá-lo limpa toda busca no repositório; tirá-lo errado cega 12 agentes de uma vez.

- [ ] **(a)** Destino do `handbook/reference/` — 1.061 arquivos, 31 MB, 0 commits nos 90 dias até 02/12. Repo separado + submodule (o `grep` sobrevive, o clone emagrece, custa reescrever 649 ocorrências em `.claude/` mais 18 em `src/`, `tests/`, `scripts/` e `README.md`) **ou** migrar para o MCP `acdg-skills`? _Revisão de 02/12: o `acdg-skills` não está configurado (`.mcp.json:2`), e o dono do repo indicou o MCP `biblioteca` no lugar dele, por enquanto. O inventário por ele cobre as 7 áreas de teoria e **zero** da doc de fornecedor (busca lexical por `drizzle`, `pnpm` e `fastify`: 0). Uma pasta pessoal e local também não chega ao clone de outro contribuidor nem ao CI. C não serve ao `reference/`, e a escolha fica entre A e B._
- [ ] **(b)** Destino do `handbook/specs/` — 381 arquivos, 2 commits nos 90 dias até 02/12. Fora de `handbook/`, é citado em 3 linhas de `.claude/`, 6 de `scripts/` e 9 de `tests/`: quatro scripts de `scripts/handbook/` apontam a spec 041 como origem. O acoplamento continua pequeno, então ainda pode sair antes de (a) e sozinho.

**O que NÃO se decide aqui:** o que já foi executado em 02/09 — `context/` removido com lápide declarada, `decisions/` promovido a `handbook/decisions/`, e o datado/episódico destinado a Discussions.

---

## Inquiry-0038 — O fim do `compose.yaml` como modelo de execução

> **Origem:** [`0038-fim-do-compose-como-modelo-de-execucao.md`](./0038-fim-do-compose-como-modelo-de-execucao.md) §9 e §4
> **Aberta em:** 2026-09-04 · **Destinatário:** dono do repo — (a) escolhe como a integração roda; (b) depende de olhar o `ERP-INFRA`
> **Por que importa:** o `compose.yaml` acumula **três papéis** (§3.4), e só um deles tem substituto declarado. O
> manifesto de unidades executáveis assume o papel de **declarar o que roda**; o papel de **infraestrutura efêmera de
> teste** segue sem dono. Remover o compose antes de decidir (a) tira o único caminho local de integração — os 4
> scripts de e2e sobem MySQL por ele.

- [ ] **(a)** Como substituir a infraestrutura efêmera de teste? As três opções, com custo medido na §9: `services:` do Actions **perde paridade de config** (sobe antes do checkout) e está barrado por gate ativo; `docker run -v ./docker/mysql/conf.d:…` preserva a paridade e roda em CI, Mac e x99, ao custo de reescrever 3 probes de readiness; compose reduzido só à infra preserva tudo, ao custo de remover ~460 linhas de aplicação (745 → ~270). _Acompanha a questão: manter algum caminho local de integração, ou e2e e integração passam a existir apenas como job do Actions?_
- [ ] **(b)** Existe gerador `compose → taskdef` no `ERP-INFRA`? Fecha a divergência de **direção** da §4: três artefatos (`tests/infra/module-driver-matrix-compose.test.ts:4-5`, `tests/infra/sync-permissions-compose.test.ts:4-5`, `.claude/rules/jobs-and-workers.md:33`) afirmam `compose.yaml → taskdef`; o [ADR-0068](../architecture/adr/0068-env-fail-fast-every-environment.md):28 afirma `console AWS → taskdef`, com o compose restrito ao local. _`grep -i taskdef` fora do `handbook/` devolve só prosa — não há gerador nesta árvore, o que inclina a favor do ADR-0068 mas não fecha: ele poderia viver no `ERP-INFRA`, que não está neste repositório._

**O que NÃO se decide aqui:** o que já está entregue e verde no gate (§8) — o manifesto declara as unidades executáveis e o que cada uma exige. A §7 lista as propriedades de `tests/infra/` que sobrevivem ao fim do compose e precisam ser **reapontadas ao manifesto antes** de remover os serviços, não depois.

---

## Inquiry-0039 — PostgreSQL no lugar do MySQL 8.4

> **Origem:** [`0039-postgresql-no-lugar-do-mysql.md`](./0039-postgresql-no-lugar-do-mysql.md) §4 e §6
> **Aberta em:** 2026-11-23 · **Destinatário:** quem trabalha nela — P1 e P2 foram respondidas pelo Gabriel em 23/11, e P3 a P5 foram medidas no mesmo dia; a P7 (dados de produção) também foi respondida, e o que resta é o ADR
> **Por que importa:** o [ADR-0013](../architecture/adr/0013-mysql-database-engine.md) ficou com MySQL por continuidade
> com o legado, e **nenhuma das três premissas se sustenta mais**: o ETL será desligado, não há ligação com a Magalu e
> a reescrita do SQL já está decidida. Como esse SQL vai ser reescrito de qualquer forma, o custo de trocar o engine
> coincide com um trabalho que vai acontecer. A versão é o **PostgreSQL 18.7** em todos os ambientes: é a primeira em
> que a busca por nome sem diferenciar caixa e acento (`utf8mb4_unicode_ci` + `like`) tem equivalente direto.

- [x] ~~**P1.** As premissas do ADR-0013 ainda valem?~~ — **Não** (Gabriel, 23/11).
- [x] ~~**P2.** Onde fica a homologação?~~ — fora da Magalu, que saiu do projeto; PG 18.7 em todos os ambientes.
- [x] ~~**P3.** Deadlocks da [0031](./0031-deadlock-na-reserva-atomica-de-remessa.md) e da [0032](#inquiry-0032--título-remetido-pertence-ao-documento) no PG 18~~:
  - 0031: 0/20 deadlocks.
  - 0032: 20/20 com `FOR UPDATE` e 0/20 com `FOR NO KEY UPDATE`, que passa a ser condição de adoção.
  - A recusa por `RESTRICT` sai como `23001`.
- [x] ~~**P4.** Stack SQL-first para PostgreSQL~~ — dbmate + psqldef + PgTyped + pg + squawk + pgTAP, com spike 7/7 verde contra o PG 18.7.
- [x] ~~**P5.** Linha de base do SQL atual~~:
  - 9 casos acima de 100 ms, de 0,25 s a 4,0 s, no MySQL 8.4.13 com 200 mil títulos fictícios.
  - O padrão dominante é agregação sobre a tabela inteira (`recon`) para servir uma página.
- [ ] **P6.** Escrever o ADR que substitui o [ADR-0013](../architecture/adr/0013-mysql-database-engine.md) e o [ADR-0020](../architecture/adr/0020-mysql-only-supersedes-dual-dialect.md), com a versão, a stack, as condições de adoção (P3/P4) e a linha de base da P5.
- [x] ~~**P7.** Há dado de produção a migrar?~~ — Sim, desatualizado, e precisa ser carregado de qualquer forma; fica um dump de reserva (Gabriel, 23/11). Deixa de ser impedimento e vira condição: um script de conversão verificado contra o dump.

---

## Inquiry-0041 — Bibliotecas e runtime do Node atrás de abstrações nossas

> **Origem:** [`0041-bibliotecas-e-runtime-atras-de-abstracao.md`](./0041-bibliotecas-e-runtime-atras-de-abstracao.md) §4 e §5
> **Aberta em:** 2026-12-08 · **Destinatário:** dono do repo — o plano está escrito, e as sete respostas decidem o escopo e a ordem
> **Por que importa:** a troca de API do `fast-xml-parser` exigiu mexer no código que mapeia a nota, porque ele
> chamava a biblioteca direto. O inventário mostra onde isso se repete: 119 arquivos escrevem log direto no
> `stderr`, 5 adapters criam cada um o seu cliente S3, e 5 pontos da aplicação usam API do runtime.

- [x] ~~**1.** Escopo: frameworks da camada (Drizzle, mysql2, Fastify, Zod) ficam confinados e não embrulhados?~~ — **Sim**, confinar sem embrulhar; arquivos, caminho e timers, ao contrário, **serão** abstraídos (Gabriel, 08/12).
- [x] ~~**2.** Log: o formato passa a ser evento estruturado em JSON?~~ — **Sim**, `EventLog` em JSON.
- [x] ~~**3.** S3: `ObjectStore` sobre o SDK oficial primeiro, ou já em casa?~~ — `ObjectStore` sobre o SDK; o protocolo direto não foi aprovado agora.
- [x] ~~**4.** XML em casa?~~ — experimento com régua: só troca em produção se passar no contrato, no diferencial e em entrada gerada.
- [x] ~~**5.** `resend` por `fetch`?~~ — **Sim**.
- [x] ~~**6.** Senha: esperar o `crypto.argon2` nativo?~~ — **Sim**; `jose` concentrado num adapter, as duas bibliotecas ficam.
- [x] ~~**7.** Ordem?~~ — começar pela onda 1 e seguir a tabela da §4.
- [ ] **8.** Escrever o ADR da regra geral (biblioteca e runtime atrás de abstração, com a lista do que fica só confinado). Espera o número 0080 entrar na `dev` pelo PR [#1133](https://github.com/ERP-Bem-Comum/core-api/pull/1133), para não repetir a colisão de numeração.

**O que NÃO se decide aqui:** a troca do MySQL pelo PostgreSQL e do Drizzle por SQL escrito à mão, que é da [0039](#inquiry-0039--postgresql-no-lugar-do-mysql-84). O plano só garante que o Drizzle fique atrás dos repositórios, que é o que protege essa troca.

**O que NÃO se decide aqui:** a tradução em si (97 upserts, 136 migrations, mapeamento de errno), que só começa depois de um ADR que substitua o 0013 e o 0020.

---

> ⚠️ Este arquivo é mantido à mão. Ao mexer numa inquiry `open`/`blocked`, passe aqui **no mesmo commit** — a
> versão anterior ficou 3 meses divergindo do disco. Hoje `tests/cleanup/inquiry-hygiene.test.ts` cobra a
> correspondência nos dois sentidos: toda inquiry `open`/`blocked` precisa de bloco próprio, e bloco de inquiry
> já resolvida reprova.

> 🔁 Índice executivo — a fonte de verdade continua sendo cada inquiry individual.
