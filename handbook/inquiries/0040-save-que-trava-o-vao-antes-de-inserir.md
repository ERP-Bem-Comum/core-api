---
inquiry: 0040
title: 'O `save` que trava o vão antes de inserir — deadlock 1213 na criação concorrente, e o idioma que o repete'
state: decided
opened: 2026-12-04
decided: 2026-12-07
last_reviewed: 2026-12-07
---

[← Voltar ao Índice de Inquiries](./INDEX.md)

# Inquiry-0040: O `save` que trava o vão antes de inserir — deadlock 1213 na criação concorrente, e o idioma que o repete

- **Opened by:** Gabriel Aderaldo
- **Asked to:** especialistas em MySQL/InnoDB e em persistência. Este documento **formula o problema**; a solução é deles.
- **Impact:** a suíte de integração do `financial` (vermelha em parte das execuções) · `cedente-account-store.drizzle.ts` · `retry-on-deadlock.ts` · o custo que a [Inquiry-0035](./0035-norma-de-migration-e-proibicao-de-odku.md) deixou sem medir · o balanço da [Inquiry-0039](./0039-postgresql-no-lugar-do-mysql.md)
- **Gatilho de fechamento:** existir decisão sobre as cinco perguntas da §5.

---

## 1. Contexto

A integração do `financial` roda dois arquivos em sequência (`scripts/ci/test-integration.ts:105-106`):
`cedente-account-store.drizzle-mysql.test.ts` e `nsa-allocation.drizzle-mysql.test.ts`. O segundo falha em
parte das execuções, sem mudança de código entre uma e outra.

Em 2026-12-04 o par foi executado 40 vezes seguidas contra o MySQL 8.4.9 do projeto de teste, em
`REPEATABLE READ`, lendo o contador `lock_deadlocks` do InnoDB antes e depois de cada execução:

| Medida                                           | Resultado                                           |
| :----------------------------------------------- | :-------------------------------------------------- |
| Execuções vermelhas                              | **6 de 40** (15 %)                                  |
| Execuções com pelo menos um deadlock no InnoDB   | **40 de 40** (entre 2 e 19 por execução)            |
| Deadlocks no total                               | **323**                                             |
| Execuções vermelhas com retry esgotado           | 6 de 6                                              |
| Comando das tentativas esgotadas                 | 7 de 7 são `insert into fin_cedente_accounts`       |

Os dois testes que caem são `CA3: alocações concorrentes de contas DIFERENTES do mesmo convênio não repetem
número` e `criações concorrentes de contas DISTINTAS gravam todas`, três vezes cada. Nenhuma falha veio de
`allocateNsa`: o CA3 cai na preparação, quando grava seis contas em paralelo.

> **Limite desta fonte.** Os números acima vêm da transcrição de outra sessão, entregue pelo dono do
> repositório. Os logs brutos ficaram no diretório temporário daquela sessão e não estão versionados. A
> transcrição mostra 33 das 40 linhas de execução (faltam as de 23 a 29) e, portanto, 4 das 6 vermelhas. O
> mecanismo foi medido de novo, de forma independente, na §3.

---

## 2. O problema

**O teste não é instável. Ele está certo, e o `save` entra em deadlock por construção toda vez que duas
contas novas são gravadas ao mesmo tempo.** O retry esconde isso em 85 % das execuções.

São três camadas, e cada uma tem dono diferente.

### 2.1. O mecanismo: a busca por uma linha que não existe não trava nada que exclua o vizinho

O `save` decide entre `INSERT` e `UPDATE` com uma leitura travada pela PK
(`cedente-account-store.drizzle.ts:143-159`):

```ts
await withDeadlockRetry(async () =>
  db.transaction(async (tx) => {
    const existing = await tx
      .select({ id: finCedenteAccounts.id })
      .from(finCedenteAccounts)
      .where(eq(finCedenteAccounts.id, row.id))
      .for('update')
      .limit(1);
    if (existing[0] === undefined) {
      await tx.insert(finCedenteAccounts).values(row);
      return;
    }
    await tx
      .update(finCedenteAccounts)
      .set(updatableColumnsOf(row))
      .where(eq(finCedenteAccounts.id, row.id));
  }),
);
```

Para conta **existente**, o `FOR UPDATE` trava a linha, e a segunda transação espera a primeira. Para conta
**nova**, não há linha: em `REPEATABLE READ`, o InnoDB trava o **vão** do índice onde o id cairia. O manual
diz o que isso significa
(`handbook/reference/mysql/mysql-refman-8.4--oracle/17-innodb-storage-engine.part01.md:3156`):

> Gap locks in InnoDB are "purely inhibitive", which means that their only purpose is to prevent other
> transactions from inserting to the gap. Gap locks can co-exist. A gap lock taken by one transaction does
> not prevent another transaction from taking a gap lock on the same gap.

Ou seja, a leitura travada **não serializa** as criações. Todas passam por ela juntas, cada uma com o seu
lock sobre o mesmo vão. O `INSERT` de cada uma pede então um lock de intenção de inserção, que conflita com
o lock de vão **das outras**. Cada transação espera por todas as demais, e o ciclo se fecha.

```mermaid
sequenceDiagram
    autonumber
    participant A as Transação A (conta nova, id a)
    participant I as InnoDB · índice PRIMARY
    participant B as Transação B (conta nova, id b)

    A->>I: SELECT id WHERE id = a FOR UPDATE
    I-->>A: 0 linhas · lock de vão concedido
    B->>I: SELECT id WHERE id = b FOR UPDATE
    I-->>B: 0 linhas · lock do MESMO vão concedido
    Note over A,B: Locks de vão coexistem. Nenhuma das duas esperou.

    A->>I: INSERT (id a)
    Note over I: A intenção de inserção de A conflita com o lock de vão de B. A espera.
    B->>I: INSERT (id b)
    Note over I: A intenção de inserção de B conflita com o lock de vão de A. Ciclo.

    I-->>B: errno 1213 · ROLLBACK (vítima)
    I-->>A: INSERT concedido
    A->>I: COMMIT
```

O ponto de decisão dentro do `save`:

```mermaid
flowchart TD
    S["save(conta)"] --> Q["SELECT id … WHERE id = ? FOR UPDATE"]
    Q --> E{"A linha existe?"}
    E -- "sim (edição, encerramento, exclusão)" --> R["Lock de LINHA na PK.<br/>Exclui o vizinho: a segunda transação espera."]
    R --> U["UPDATE"] --> OK1["COMMIT"]
    E -- "não (conta nova)" --> G["Lock de VÃO no índice.<br/>Não exclui o vizinho: todas as criações simultâneas o obtêm."]
    G --> INS["INSERT pede intenção de inserção no vão"]
    INS --> C{"Outra transação segura<br/>lock sobre o mesmo vão?"}
    C -- "não" --> OK2["COMMIT"]
    C -- "sim" --> D["Espera mútua: deadlock.<br/>O InnoDB elege uma vítima (errno 1213)."]

    style G fill:#fde2e2,stroke:#b42318,color:#000
    style D fill:#fde2e2,stroke:#b42318,color:#000
    style R fill:#dcfce7,stroke:#15803d,color:#000
```

"Mesmo vão" não exige ids próximos. Um vão é o intervalo entre duas linhas vizinhas do índice, e a tabela de
contas é pequena: com poucas linhas, há poucos vãos, e ids aleatórios (UUID v4, `src/shared/utils/id.ts:3`)
caem juntos com frequência. Numa tabela vazia existe um vão só.

### 2.2. O amplificador: de `k` criações no mesmo vão, `k − 1` são vítimas, e o retry as devolve juntas

O InnoDB desfaz o ciclo uma vítima por vez, e o ciclo se refaz entre as que sobram. De `k` transações
presas no mesmo vão, **uma** grava e `k − 1` recebem `1213` (medido na §3: 7 de 8, em 10 de 10 rodadas).

A política do retry é fixa (`src/shared/persistence/retry-on-deadlock.ts:12-15`): três execuções, com
espera de 25 ms e depois 50 ms, **sem jitter**. As vítimas de uma rodada dormem o mesmo tempo e voltam no
mesmo instante, para o mesmo vão.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Tentativa1
    Tentativa1 --> Gravada: INSERT concedido
    Tentativa1 --> Espera25ms: errno 1213
    Espera25ms --> Tentativa2
    Tentativa2 --> Gravada: INSERT concedido
    Tentativa2 --> Espera50ms: errno 1213
    Espera50ms --> Tentativa3
    Tentativa3 --> Gravada: INSERT concedido
    Tentativa3 --> Esgotada: errno 1213
    Gravada --> [*]: ok
    Esgotada --> [*]: cedente-account-store-unavailable (HTTP 503)
```

Com as vítimas sincronizadas, cada rodada grava **uma conta por vão ocupado**, e a conta gravada divide o
vão dela em dois. A primeira rodada grava uma, a segunda no máximo duas, a terceira no máximo quatro. O
teste de oito contas, com as oito sincronizadas:

```mermaid
flowchart LR
    T1["Tentativa 1 · t = 0<br/>8 contas, 1 vão"] -- "1 grava e divide o vão" --> G1(["1 gravada"])
    T1 -- "7 vítimas · dormem 25 ms" --> T2["Tentativa 2 · t ≈ 25 ms<br/>7 contas, até 2 vãos"]
    T2 -- "até 2 gravam" --> G2(["até 3 gravadas"])
    T2 -- "5 ou 6 vítimas · dormem 50 ms" --> T3["Tentativa 3 · t ≈ 75 ms<br/>até 4 vãos"]
    T3 -- "até 4 gravam" --> G3(["no máximo 7 gravadas"])
    T3 -- "pelo menos 1 vítima · sem tentativa restante" --> F["De 1 a 5 saves devolvem<br/>cedente-account-store-unavailable<br/>(medido: 3, em média)"]

    style F fill:#fde2e2,stroke:#b42318,color:#000
```

> **Correção de 2026-12-04.** A primeira versão deste diagrama supunha uma gravação por rodada (8 → 7 → 6 →
> 5 esgotadas). O E6 da §3 mediu o que acontece: a conta gravada divide o vão, e as duas metades avançam em
> paralelo. O número de esgotadas com oito contas sincronizadas é 3 em média, e nunca zero.

Esse é o caso **sincronizado**, com as oito transações presas ao mesmo tempo. Na suíte real o intervalo
entre o `SELECT` e o `INSERT` é de frações de milissegundo, e parte das transações termina antes de as
outras começarem. Por isso a maioria das execuções passa. A conta que importa:

- **Até três** transações sincronizadas no mesmo vão: três tentativas bastam sempre.
- **De quatro a sete**: depende de qual delas grava em cada rodada. Falha em 33 % das vezes com quatro, em
  89 % com seis e em 98 % com sete (§3).
- **Oito ou mais**: alguém esgota sempre, porque três rodadas gravam no máximo 1 + 2 + 4 = 7.

O teste usa oito (`nsa-allocation.drizzle-mysql.test.ts:240`) e o CA3 usa seis (`:121-127`), com pool de
oito conexões (`:63`).

O retry foi desenhado para o deadlock ocasional entre duas transações (commit `cbc1c7e7`). Aqui o deadlock é
a regra, e a ausência de jitter, registrada naquele commit como decisão consciente, transforma colisão
repetida em falha.

### 2.3. O alcance: o idioma não é só da conta cedente

"Leitura travada pela PK, depois `INSERT` se não achou" é o `save` padrão dos agregados do repositório. A
primeira versão desta inquiry listou sete repositórios; a varredura de todo `.for('update')` de `src/`,
feita no aprofundamento de 2026-12-04, achou **doze**:

| Repositório                                                | Leitura travada e `INSERT` | Repetição em deadlock | Quem cria linha nova por ele                         |
| :--------------------------------------------------------- | :------------------------- | :-------------------- | :--------------------------------------------------- |
| `financial` · `cedente-account-store.drizzle.ts`           | `:145-152`                 | `withDeadlockRetry`   | cadastro de conta cedente                            |
| `financial` · `document-repository.drizzle.ts`             | `:147-157`                 | `withDeadlockRetry`   | todo documento fiscal novo                           |
| `financial` · `remittance-repository.drizzle.ts`           | `:123-129`                 | `withDeadlockRetry`   | emissão de remessa (medido na [0031](./0031-deadlock-na-reserva-atomica-de-remessa.md)) |
| `contracts` · `contract-repository.drizzle.ts`             | `:82-91`                   | não                   | contrato novo                                        |
| `contracts` · `amendment-repository.drizzle.ts`            | `:91-99`                   | não                   | aditivo novo                                         |
| `programs` · `program-repository.drizzle.ts`               | `:124-133`                 | não                   | programa novo                                        |
| `auth` · `user-repository.drizzle.ts`                      | `:189-198`                 | não                   | usuário novo                                         |
| `auth` · `role-repository.drizzle.ts`                      | `:174-192`                 | não                   | papel novo                                           |
| `auth` · `refresh-token-repository.drizzle.ts`             | `:105-121`                 | não                   | **todo login** (`authenticate-user.ts:114`) e **toda renovação** (`refresh-access-token.ts:121`) |
| `auth` · `login-lockout-store.drizzle.ts`                  | `:55-67`                   | não                   | primeira senha errada de um usuário (`authenticate-user.ts:88`) |
| `auth` · `password-reset-token-repository.drizzle.ts`      | `:92-104`                  | não                   | pedido de redefinição de senha                       |
| `budget-plans` · `plan-writes-in-tx.drizzle.ts`            | `:30-39` (`upsertPlanInTx`) | não                  | ninguém: a criação já usa outro caminho (ver abaixo) |

No `document-repository` o `INSERT` é decidido por `expectedVersion === undefined` (`:155`), e não pelo
resultado da leitura. A leitura travada roda mesmo assim, e para documento novo ela trava o vão.

Esta investigação mediu só a conta cedente. Nos outros onze, o comportamento sob criação concorrente de
entidades distintas **não foi medido**; a §3 traz um modelo que o prevê a partir do número de linhas da
tabela. Onde não há retry, um `1213` vira erro na primeira ocorrência.

O repositório já conhecia a armadilha, em **quatro** lugares, e ela voltou mesmo assim:

- O commit `609a8c74` (2026-11-03) **achou este defeito, com este mesmo idioma, em `budget-plans`, e o
  consertou**. A mensagem dele: _"F8: o `SELECT ... FOR UPDATE` em id inexistente do upsert segurava gap
  lock no PK, e criar plano durante uma importação dava deadlock em 0,7% dos casos. Criação
  (`BudgetPlanRepository.create`) e cópia passam a usar INSERT puro: plano novo por construção dispensa a
  leitura com trava."_ O port passou a ter `create` e `save` separados
  (`budget-plan-repository.drizzle.ts:195-209`), e a regressão
  `tests/regression/budget-plans-1092/f08-gap-lock-blocks-other-plans.mysql.test.ts:133` reprova a execução
  que falhar **ou** registrar deadlock. É a alternativa C somada à D da §4, e a P5, já em produção num
  módulo. O `save` da conta cedente nasceu 29 dias depois, com o idioma que esse commit removeu.
- O commit `d8c9a427` (2026-09-06) achou este mesmo deadlock em `allocateNsa` e o consertou
  materializando a linha antes de travá-la. A mensagem dele descreve o mecanismo desta inquiry.
- A [Inquiry-0031](./0031-deadlock-na-reserva-atomica-de-remessa.md) mediu o mesmo ciclo na emissão de
  remessa: lock de vão no `supremum` contra intenção de inserção.
- A [Inquiry-0035](./0035-norma-de-migration-e-proibicao-de-odku.md) registrou, sobre o substituto de
  `ON DUPLICATE KEY UPDATE`, que _"medir esse custo é trabalho não feito"_ (`:128-130`). Esta inquiry é
  essa medição: o custo é um deadlock por par de criações simultâneas no mesmo vão.

O `save` atual nasceu no commit `bd85e252` (2026-12-02), que trocou `ON DUPLICATE KEY UPDATE` pela leitura
travada e acrescentou o teste das oito criações. A mensagem dele registra uma execução verde da integração
(240 de 240), e uma execução só não distingue este defeito de um código correto.

### 2.4. O que não é o problema

- **Não é o teste.** Ele afirma que oito contas distintas, criadas ao mesmo tempo, são todas gravadas.
  Essa é a propriedade certa.
- **Não é a alocação de NSA.** Nenhuma tentativa esgotada veio de `allocateNsa`.
- **Não é o tamanho do pool.** As oito conexões só permitem que as oito transações coexistam.
- **Não é a unicidade da chave natural.** As contas dos dois testes têm chaves naturais distintas, e o
  deadlock é no índice `PRIMARY`.
- **Não é flake de infraestrutura.** A §3 reproduz o deadlock em 10 de 10 rodadas, sem o código do projeto.

---

## 3. Respostas / Investigação

### 2026-12-04 — medição independente do mecanismo

Laboratório descartável: MySQL 8.4.9 (a mesma imagem do `compose.yaml`), `REPEATABLE READ`,
`innodb_deadlock_detect = ON`, numa tabela mínima com os dois índices únicos de `fin_cedente_accounts`
(`schemas/mysql.ts:408-448`). Cada sessão executa o que o `save` executa para conta nova, com 1,5 s entre o
`SELECT` e o `INSERT` para que todas as sessões da rodada estejam com o lock de vão na mão ao mesmo tempo.
Os ids são UUID v4 aleatórios. Vítimas contadas pelo erro devolvido à sessão e conferidas com o contador
`lock_deadlocks`.

| #   | Cenário                                                               | Rodadas | Resultado                                              |
| :-- | :-------------------------------------------------------------------- | ------: | :----------------------------------------------------- |
| E1  | 2 criações simultâneas, tabela vazia, `REPEATABLE READ`               |      10 | **deadlock em 10 de 10**; 1 grava, 1 vítima            |
| E2  | 8 criações simultâneas, tabela vazia, `REPEATABLE READ`               |      10 | **7 vítimas em 10 de 10**; 1 grava                     |
| E3  | 8 criações simultâneas, tabela vazia, `READ COMMITTED`                |      10 | **0 deadlock em 10 de 10**; as 8 gravam                |
| E4  | 8 criações simultâneas, com `N` linhas pré-existentes de id aleatório |  15 por `N` | ver abaixo                                         |
| E5  | Controle: 2 saves simultâneos da **mesma** conta existente (`UPDATE`) |      10 | 0 deadlock em 10 de 10; as 2 gravam, uma espera a outra |

Durante a espera do E1, `performance_schema.data_locks` mostra as duas transações com o **mesmo** lock
concedido, e nenhuma esperando:

```text
trx   índice   tipo    modo  status   dado
1815  PRIMARY  RECORD  X     GRANTED  supremum pseudo-record
1816  PRIMARY  RECORD  X     GRANTED  supremum pseudo-record
```

`X` sobre o `supremum` é o lock do vão depois da última linha do índice. Na tabela vazia, é o índice
inteiro. O deadlock mais recente registrado pelo InnoDB na reprodução de 40 execuções tem a mesma forma:
as duas transações seguram `lock_mode X locks gap before rec` no `PRIMARY` e esperam
`lock_mode X locks gap before rec insert intention`.

E4, o efeito do tamanho da tabela:

| Linhas pré-existentes (`N`) | Rodadas com deadlock | Vítimas, de 120 criações |
| --------------------------: | :------------------- | -----------------------: |
|                          10 | **15 de 15**         |                       47 |
|                         100 | 6 de 15              |                        6 |
|                       1.000 | 0 de 15              |                        0 |
|                      10.000 | 0 de 15              |                        0 |

Quanto menor a tabela, menos vãos existem e mais as criações simultâneas coincidem. Zero em 15 rodadas não
prova ausência nas tabelas maiores: a amostra é pequena, e a chance cai com `N` sem chegar a zero.

A tabela de contas cedentes tem poucas linhas, então vive na faixa de cima. A suíte de integração é o pior
caso: o `beforeEach` apaga as contas do arquivo antes de cada teste
(`nsa-allocation.drizzle-mysql.test.ts:68-73`), e as criações caem numa tabela quase vazia.

No E3, em `READ COMMITTED`, `data_locks` mostra só o lock de intenção da tabela (`IX`) em cada uma das oito
transações, sem lock de registro nem de vão. É o que o manual descreve (`…part01.md:3158`): nesse
isolamento, _"gap locking is disabled for searches and index scans"_.

### O histórico que explica o desenho atual

| Data       | Commit     | O que aconteceu                                                                                              |
| :--------- | :--------- | :----------------------------------------------------------------------------------------------------------- |
| 2026-08-21 | `cbc1c7e7` | Nasce o `withDeadlockRetry`: 3 execuções, 25 ms e 50 ms, sem jitter por decisão registrada                   |
| 2026-09-06 | `d8c9a427` | O CA3 acha o deadlock de vão em `allocateNsa`; conserto: materializar a linha antes de travá-la              |
| 2026-11-03 | `609a8c74` | `budget-plans` acha o deadlock de vão no upsert do plano (F8); conserto: `create` com `INSERT` puro, e regressão que reprova deadlock |
| 2026-12-02 | `bd85e252` | O `save` troca `ON DUPLICATE KEY UPDATE` por leitura travada mais `INSERT` ou `UPDATE`; entra o teste das 8  |

O commit `bd85e252` trocou o `ON DUPLICATE KEY UPDATE` porque ele tinha quatro defeitos medidos numa tabela
com dois índices únicos: editar a conta A para a chave de B devolvia 503 opaco; conta nova com chave
existente devolvia sucesso e reescrevia a conta antiga; excluir conta falhava sempre; e `typeLabel` não era
gravado. **Voltar ao que havia antes não é saída.**

### 2026-12-04 — aprofundamento: conferência, modelo, segunda medição e a literatura do acervo

Três frentes, no mesmo dia:

1. **Conferência** de cada afirmação das §1 e §2 contra o código e contra o manual.
2. **Segundo laboratório**, com a mesma imagem e a mesma tabela mínima do primeiro, para medir o que a §4
   registrava como "não medido". Script e saídas em `handbook/inquiries/assets/0040/`.
3. **Pesquisa no acervo da Biblioteca** (MCP `biblioteca`), em cinco temas: teoria de bloqueio, desenho de
   repositório, repetição e observabilidade, teste e método, e a matemática do vão. As citações literais
   abaixo foram conferidas no trecho; os identificadores estão na §7.

> **Limite da pesquisa no acervo.** O índice estava sem embeddings em 2026-12-04, então toda busca foi
> lexical. Passagem escrita com vocabulário distante do usado nas consultas pode ter escapado.

#### A. O que a conferência mudou

- **O alcance é de doze repositórios, e não de sete** (§2.3). Entre os cinco que faltavam estão o token de
  renovação, gravado em todo login, e o contador de bloqueio de login.
- **O repositório já tinha consertado este defeito** em `budget-plans`, 29 dias antes de o `save` da conta
  cedente nascer com o idioma removido lá (§2.3, commit `609a8c74`).
- **O diagrama do retry estava pessimista demais** (§2.2). A conta gravada divide o vão, e o E6 mede isso.
- **O retry não deixa rastro.** `src/shared/persistence/retry-on-deadlock.ts:24-34` não escreve log nem
  incrementa contador. O deadlock absorvido só existe no `lock_deadlocks` do InnoDB e, o mais recente, no
  `SHOW ENGINE INNODB STATUS`. Em produção, hoje, ninguém vê quantos acontecem.
- **A leitura travada não protege nada que o comando seguinte já não proteja.** Ela devolve só o `id` e
  serve para escolher entre `INSERT` e `UPDATE`. No caminho do `UPDATE`, o próprio `UPDATE` trava a linha
  (`…part01.md:3639`). No caminho do `INSERT`, o engine verifica a unicidade da PK (`:3646`), e o `INSERT`
  não usa lock de vão (`:3642`). O que sobra para a leitura travada é impedir que a existência da linha mude
  entre a leitura e a escrita. Na conta cedente isso não acontece por outra transação: o id nasce no caso de
  uso (`randomUUID`), e a exclusão é lógica.
- **O manual recomenda o idioma, e não avisa do deadlock.** `…part01.md:3717`: _"You can use next-key
  locking to implement a uniqueness check in your application […] Thus, the next-key locking enables you to
  "lock" the nonexistence of something in your table."_ O idioma é **seguro**: nunca grava duplicata. O que
  ele não tem é **progresso**, quando duas transações o executam ao mesmo tempo no mesmo vão.
- **O manual tem duas frases que se contradizem sobre o isolamento.** `:3727` diz que _"the possibility of
  deadlocks is not affected by the isolation level, because the isolation level changes the behavior of
  read operations, while deadlocks occur because of write operations"_. `:4015` recomenda: _"If you use
  locking reads (SELECT ... FOR UPDATE or SELECT ... FOR SHARE), try using a lower isolation level such
  as READ COMMITTED."_ O E3 mede a segunda. A leitura travada é uma leitura que trava como escrita, e é
  o caso que a primeira frase não cobre.
- **O harness não prescreve a leitura travada, e também não avisa do vão.** O que há é o agent
  `drizzle-orm-expert` recomendando "ler-e-decidir dentro de `db.transaction`" quando a escrita decide por
  invariante do agregado (`.claude/agents/drizzle-orm-expert.md:82-84`), sem falar de trava. O lock de vão
  só aparece na rule de adapters, a propósito do claim do outbox. O idioma é costume copiado de repositório
  em repositório, sem gate que o barre.

#### B. O modelo: quantas vítimas, dado o tamanho da tabela

Uma hipótese só: os `N` ids que já estão na tabela e os `k` ids novos são sorteios independentes da mesma
distribuição, o que vale para UUID v4. Então a ordem relativa das `N + k` chaves no índice é uma permutação
ao acaso, e **não é preciso supor vãos do mesmo tamanho**.

Uma criação é vítima quando a chave imediatamente anterior à dela, na ordem do índice, é de outra criação
simultânea. Daí saem duas fórmulas fechadas:

| Pergunta                                                     | Resposta                               |
| :----------------------------------------------------------- | :------------------------------------- |
| Chance de uma criação ser vítima                             | `(k − 1) / (N + k)`                    |
| Número esperado de vítimas numa rodada                       | `k (k − 1) / (N + k)`                  |
| Chance de a rodada ter pelo menos um deadlock                | `1 − C(N + 1, k) / C(N + k, k)`        |

É o paradoxo do aniversário (Cormen et al., _Introduction to Algorithms_, §5.4.1, p. 140-143) com caixas
de tamanho desigual. Para duas criações a chance é `2 / (N + 2)`, o dobro do `1 / (N + 1)` que caixas
iguais dariam. O acervo cobre o caso de caixas iguais; a conta para caixas desiguais é desta inquiry, e
`assets/0040/modelo-vao.pl` a confere por simulação.

**O modelo prevê o E4 do primeiro laboratório**, que foi medido antes de o modelo existir:

| Linhas pré-existentes (`N`) | Rodadas com deadlock, de 15: previsto | medido | Vítimas, de 120: previsto | medido |
| --------------------------: | ------------------------------------: | -----: | ------------------------: | -----: |
|                          10 |                                  14,9 |     15 |                      46,7 |     47 |
|                         100 |                                   6,4 |      6 |                       7,8 |      6 |
|                       1.000 |                                   0,8 |      0 |                       0,8 |      0 |
|                      10.000 |                                   0,1 |      0 |                       0,1 |      0 |

Com `N = 1.000`, medir zero rodada em 15 tinha 43 % de chance mesmo com o defeito presente. O "0 de 15"
daquela linha é o esperado, e não sinal de que tabelas médias estão a salvo.

O que o modelo diz de cada tabela, para **duas** criações que de fato se sobrepõem:

| Linhas na tabela | Chance de deadlock no par |
| ---------------: | ------------------------: |
|                5 |                      29 % |
|               50 |                     3,8 % |
|              500 |                     0,4 % |
|            5.000 |                    0,04 % |

Três limites do modelo:

- **Ele é um teto.** Supõe as `k` transações sobrepostas no tempo, que é o que o laboratório força. Com o
  tempo natural a sobreposição é parcial (E14).
- **Ele depende de id aleatório.** Numa tabela de chave crescente, toda linha nova cai no último vão, e o
  tamanho da tabela não protege. Ramakrishnan e Gehrke descrevem esse ponto quente na folha mais à direita
  da árvore (_Sistemas de Gerenciamento de Banco de Dados_, §20.10.2).
- **Duas gravações da mesma chave ausente caem no mesmo vão por definição.** É o caso de
  `login-lockout-store.drizzle.ts:55-59`, cuja PK é o `user_id`: duas senhas erradas simultâneas do mesmo
  usuário, sem linha de bloqueio ainda, travam o mesmo vão com qualquer `N`. **Previsto, não medido.**

#### C. O retry sincronizado é uma árvore de busca aleatória

Quando as vítimas voltam juntas, cada rodada grava uma conta por vão ocupado, e a conta gravada divide o
vão dela. É a recursão do quicksort aleatorizado, com a conta gravada no papel de pivô; a conta grava na
rodada igual à sua profundidade numa árvore binária de busca construída ao acaso (Cormen et al., problema
12-3, p. 328: _"a surprising similarity between the building of a binary search tree and the execution of
RANDOMIZED-QUICKSORT"_). A aplicação ao retry é desta inquiry.

| Contas sincronizadas | Chance de alguém esgotar 3 tentativas | Esgotadas, em média | Rodadas até todas gravarem, em média | Pior caso |
| -------------------: | ------------------------------------: | ------------------: | -----------------------------------: | --------: |
|                    2 |                                   0 % |                   0 |                                  2,0 |         2 |
|                    3 |                                   0 % |                   0 |                                  2,7 |         3 |
|                    4 |                                  33 % |                 0,3 |                                  3,3 |         4 |
|                    6 |                                  89 % |                 1,5 |                                  4,3 |         6 |
|                    8 |                                 100 % |                 3,0 |                                  5,0 |         8 |

**E6 mediu o caso de oito**, em duas execuções de 15 ensaios; em cada ensaio, cada rodada relança juntas as
vítimas da anterior, com os mesmos ids. Média dos 30 ensaios: 2,97 contas sem gravar depois de três rodadas
(previsto 3,04) e 5,00 rodadas até todas gravarem (previsto 5,01). A primeira rodada gravou uma conta nos
30 ensaios; a segunda, no máximo duas.

As médias batem; a distribuição, nem tanto. 19 dos 30 ensaios terminaram com exatamente três contas sem
gravar, e o modelo espera 10,5. Trinta ensaios não bastam para dizer se é acaso ou se a conta que grava em
cada vão não é sorteada ao acaso. **Não explicado.**

A consequência para a política: com espera fixa, o número de tentativas que garante a gravação de `k`
contas sincronizadas é `k`, e não um número pequeno e constante.

#### D. Segunda medição

MySQL 8.4.9, `REPEATABLE READ` salvo indicação, `innodb_deadlock_detect = ON`, oito sessões por rodada,
tabela esvaziada antes de cada rodada. De E7 a E13, um segundo de espera dentro da transação garante a
sobreposição.

| #   | Cenário                                                          | Rodadas | Resultado                                                    |
| :-- | :--------------------------------------------------------------- | ------: | :----------------------------------------------------------- |
| E7  | `INSERT` direto, sem leitura, 8 contas distintas                 |      10 | **0 deadlock em 10 de 10**; as 8 gravam                      |
| E8  | Leitura **sem** trava e depois `INSERT`, 8 contas distintas      |      10 | **0 deadlock em 10 de 10**; as 8 gravam                      |
| E9  | `UPDATE` primeiro e depois `INSERT`, 8 contas distintas          |      10 | **7 vítimas em 10 de 10**; o `UPDATE` de linha ausente trava o mesmo vão |
| E10 | `save` atual, 8 criações da **mesma** chave natural              |       5 | 1 grava, **7 recebem `1213`**, nenhuma recebe `1062`         |
| E11 | `save` atual em `READ COMMITTED`, mesma chave natural            |      10 | 1 grava, 7 recebem `1062`, **0 deadlock**                    |
| E12 | `INSERT` direto, mesma chave natural                             |      10 | 1 grava, 7 recebem `1062`, **0 deadlock**                    |
| E13 | Leitura sem trava e depois `INSERT`, mesma chave natural         |      10 | 1 grava, 7 recebem `1062`, **0 deadlock**                    |

A segunda execução do laboratório repetiu os sete resultados, rodada por rodada.

O E10 mostra um detalhe do `save` atual: na criação concorrente da mesma chave natural, a resposta
`cedente-account-duplicate` (garantia 5 da §4) só chega **depois** de um deadlock e de uma repetição. Sem
repetição restante, a segunda criação recebe `cedente-account-store-unavailable` no lugar. Nos três
idiomas alternativos o `1062` chega na primeira tentativa.

No E12, `performance_schema.data_locks` mostra a forma da espera: a primeira transação com
`X,REC_NOT_GAP` no registro do índice de chave natural e as outras sete esperando `S` sobre o mesmo
registro. É o que o manual descreve em `…part01.md:3646`.

**E14: políticas de repetição com o tempo natural do driver.** Programa Node com `mysql2` e pool de oito
conexões, reproduzindo o que o `save` e o `withDeadlockRetry` executam, sem espera artificial. 300 iterações
por linha; cada iteração esvazia a tabela com `DELETE`, como o `beforeEach` da suíte, e grava `k` contas
novas em paralelo. O laboratório rodou **duas vezes**, a segunda a partir do script versionado; as colunas
trazem a primeira e a segunda execução, nessa ordem.

| `k` | Política de repetição do `save` atual           | Iterações com falha, de 300 | Deadlocks por iteração | Tempo p95       |
| --: | :---------------------------------------------- | --------------------------: | ---------------------: | --------------: |
|   8 | sem repetição                                   |                   293 · 296 |            4,89 · 5,50 |     20 · 13 ms  |
|   8 | **atual**: 3 execuções, 25 e 50 ms fixos        |                 **74 · 61** |            5,45 · 5,22 |    98 · 100 ms  |
|   8 | 3 execuções, espera aleatória de 0 a 50·n ms    |                       0 · 1 |            3,30 · 3,15 |     81 · 68 ms  |
|   8 | 5 execuções, 25·n ms fixos                      |                       1 · 1 |            4,81 · 5,15 |   182 · 273 ms  |
|   8 | 8 execuções, 25·n ms fixos                      |                       0 · 0 |            4,93 · 4,94 |   277 · 278 ms  |
|   6 | **atual**: 3 execuções, 25 e 50 ms fixos        |                 **51 · 37** |            3,69 · 3,18 |    103 · 96 ms  |
|   6 | 3 execuções, espera aleatória de 0 a 50·n ms    |                       0 · 0 |            2,42 · 2,26 |     74 · 70 ms  |
|   2 | sem repetição                                   |                   200 · 189 |            0,67 · 0,63 |     11 · 14 ms  |
|   2 | **atual**: 3 execuções, 25 e 50 ms fixos        |                       0 · 0 |            0,40 · 0,40 |     38 · 37 ms  |

| `k` | Idioma                                          | Iterações com falha, de 300 | Deadlocks por iteração | Tempo p50       |
| --: | :---------------------------------------------- | --------------------------: | ---------------------: | --------------: |
|   8 | `save` atual, com a repetição atual (referência) |                    74 · 61 |            5,45 · 5,22 |     90 · 89 ms  |
|   8 | `save` atual em `READ COMMITTED`, sem repetição |                       0 · 0 |                  0 · 0 |      34 · 7 ms  |
|   8 | Leitura sem trava e depois `INSERT`, sem repetição |                    0 · 0 |                  0 · 0 |      23 · 7 ms  |
|   8 | `INSERT` direto, sem repetição                  |                       0 · 0 |                  0 · 0 |       8 · 4 ms  |

Cinco leituras do E14:

- **A política atual falha em 135 de 600 iterações de oito criações (22 %)** e em 88 de 600 das de seis
  (15 %). Na suíte, a transcrição da §1 dá 3 de 40 para cada um dos dois testes. A ordem de grandeza é a
  mesma; a diferença não foi investigada. Uma causa provável é que a tabela da suíte não fica vazia: o
  `beforeEach` apaga só as linhas da agência do arquivo (`nsa-allocation.drizzle-mysql.test.ts:69`).
- **A espera aleatória quase acaba com o vermelho e mantém o defeito.** Com as mesmas três execuções, uma
  iteração em 600 falhou, contra 135 em 600 hoje, e o InnoDB ainda registrou mais de três deadlocks por
  iteração. A primeira execução deu zero em 300; foi a segunda que mostrou que não é zero.
- **Mais tentativas com espera fixa custam cauda.** Oito execuções fixas zeram a falha medida e levam o p95
  de 100 para 278 ms.
- **Tirar o lock de vão é o único caminho medido que zera o deadlock**: 0 em 600 iterações para cada um dos
  três idiomas, com oito e com duas criações.
- **O tempo das três alternativas não se repetiu entre as execuções** (34 e 7 ms para a mesma linha), então
  ele não serve para ordená-las. O que se repetiu: o `save` atual com repetição leva 90 ms para as oito
  criações, e qualquer uma das três leva menos da metade disso.

> **Limite do laboratório.** A tabela é mínima e as sessões gravam uma linha só. O `save` de outros
> agregados grava filhos e outbox na mesma transação, e pode ter deadlocks que este laboratório não vê. É
> o caso provável do `create` de `budget-plans`, que usa `INSERT` puro e mesmo assim mantém uma repetição
> (`budget-plan-repository.drizzle.ts:204`).

#### E. O que a literatura do acervo diz

**E.1 — Teoria de bloqueio** (Ramakrishnan e Gehrke, _Sistemas de Gerenciamento de Banco de Dados_; o
livro é de 2003 e não trata de InnoDB, lock de vão nem intenção de inserção)

- **O lock de vão é o "bloqueio de índice" do livro.** Para impedir o fantasma, quando não existe registro
  com o valor procurado, _"a página que conteria uma entrada de dados […] é bloqueada para impedir que um
  registro assim seja inserido"_ (§17.5.1). É a técnica que permite travar a inexistência.
- **O `REPEATABLE READ` do padrão não faz isso.** _"Uma transação REPEATABLE READ estabelece os mesmos
  bloqueios que uma transação SERIALIZABLE, exceto que não faz bloqueio de índices; isto é, ela só bloqueia
  objetos individuais e não conjuntos de objetos"_ (§16.6.3). O InnoDB faz (`…part01.md:3180`). Pelo
  vocabulário do livro, a leitura travada do `save` recebe, no `REPEATABLE READ` do InnoDB, a proteção contra
  fantasma que o padrão só exige de `SERIALIZABLE`. O `save` não relê nada, então não usa essa proteção.
- **O deadlock desta inquiry tem a forma do deadlock de conversão.** _"Se duas transações que mantêm um
  bloqueio compartilhado sobre um objeto solicitam uma elevação para um bloqueio exclusivo, isso leva a um
  impasse"_ (§17.3). Aqui os locks de vão fazem o papel do compartilhado, porque coexistem, e a intenção de
  inserção faz o papel da elevação. **A analogia é desta inquiry.**
- **O remédio do livro não existe para o vão.** O livro evita o deadlock de conversão pedindo de saída um
  bloqueio que exclua o vizinho, o "bloqueio de atualização": _"essa elevação não leva a um impasse, pois
  nenhuma outra transação pode ter um bloqueio de elevação ou exclusivo sobre o objeto"_ (§17.3). No InnoDB
  não há lock de vão exclusivo: _"There is no difference between shared and exclusive gap locks"_
  (`…part01.md:3156`). Restam dois caminhos: não travar o vão, ou travar algo que exista. O segundo é o que
  o commit `d8c9a427` fez ao materializar a linha.
- **Detectar e repetir é a estratégia para deadlock raro.** _"Na prática, pouco menos de 1% das transações
  é envolvida em um impasse"_ (§16.5), e _"se houver um alto nível de disputa por bloqueios e, portanto, uma
  maior probabilidade de impasses, esquemas baseados em prevenção poderiam funcionar melhor"_ (§17.4.1). No
  E14 sem repetição, 98 % das iterações de oito criações têm deadlock.
- **O livro exige que a transação repetida acabe terminando.** Na detecção, _"uma transação poderia ter
  reiniciado repetidamente; se assim o for, ela deve ser finalmente favorecida"_ (§17.4). Na prevenção, a
  reiniciada mantém a marca de tempo original, o que _"garante que cada transação finalmente se torne a mais
  antiga"_ (§17.4.1). A repetição feita pela aplicação, com número fixo de tentativas, não tem essa garantia.
- **A unicidade é do SGBD.** Para `PRIMARY KEY` e `UNIQUE`, _"se um comando de inserção, exclusão ou
  atualização causa uma violação, ele é rejeitado"_ (§3.3).
- **Nível de isolamento mais baixo é para a transação que tolera o que ele deixa passar.** O livro recomenda
  `SERIALIZABLE` _"para a maioria das transações"_ e admite nível mais baixo quando a imprecisão não afeta o
  resultado (§16.6.3). Vale para a alternativa B: `READ COMMITTED` expõe a transação ao fantasma e à leitura
  não repetível, e o `save` da conta cedente não relê.

**E.2 — Desenho do repositório**

- **Evans é contra o "achar ou criar".** _"This function should be avoided. It is a minor convenience at
  best. […] Usually, the distinction between a new object and an existing object is important in the domain,
  and a framework that transparently combines them will actually muddle the situation"_ (_Domain-Driven
  Design_, cap. 6, p. 97). E quem sabe é o cliente: _"If the product is a new object, the client will know
  this and can add it to the REPOSITORY"_ (p. 97). Evans descreve `add` e `remove`; não descreve um `update`
  no repositório.
- **Meyer: conferir antes não é confiável sob concorrência.** _"Such a test is not fully trustworthy: between
  the time a client tests for (say) `f.readable` and the time it reads from `f`, some other client may have
  destroyed the file"_ (_Design by Contract_, §1.6.2). A alternativa dele é o esquema _a posteriori_:
  _"attempt the operation, and then see whether it has succeeded"_ (§1.6.1).
- **Meyer: uma condição tem um responsável só.** _"We never ask both client and supplier to be responsible
  for a consistency condition"_ (§1.3.5). Na conta cedente o caso de uso sabe se cria ou edita, e o adapter
  pergunta de novo ao banco.
- **Fowler: função explícita no lugar de decisão escondida.** _"It's clearer to provide an explicit function
  for the task I want to do"_ (_Refactoring_, "Remove Flag Argument", p. 352). O texto trata de argumento
  passado pelo chamador; aplicá-lo a uma decisão que o `save` toma lendo o banco é leitura desta inquiry.
- **O outro lado.** Stemmler implementa `save` como `exists` seguido de `create` ou `update`, e o apresenta
  como interface coesa (_SOLID_, cap. "Building DDDForum"); ele não discute a corrida. Parnas pede interface
  que revele o mínimo (_On the Criteria To Be Used in Decomposing Systems into Modules_). Meyer admite o
  estilo "tolerante", em que a rotina trata o caso, e dá como critério _"maximize the overall simplicity of
  the architecture"_ (§1.3.5). Shvets desaconselha separar em métodos explícitos quando as variantes
  raramente mudam (_Dive Into Refactoring_, "Replace Parameter with Explicit Methods").

**E.3 — Repetição e observabilidade**

- **Repetir é para falha passageira, com espera e com orçamento.** Newman: _"You will likely need to have a
  delay before retrying"_, e o total entra na conta do tempo da operação (_Building Microservices_, cap.
  "Resiliency", "Retries"). O acervo não traz número recomendado de tentativas.
- **A espera aleatória depois da colisão é o desenho do Ethernet.** No CSMA/CD, quando duas máquinas
  transmitem juntas, _"ambas detectarão o sinal e aguardarão durante um breve período aleatório, antes de
  tentar novamente a transmissão"_ (Brookshear, _Ciência da Computação_, cap. 3, §3.6).
- **Aleatorizar tira o pior caso da mão da entrada.** _"No particular input elicits its worst-case
  behavior"_ (Cormen et al., §5.3, p. 135). O commit `cbc1c7e7` escolheu o contrário, e registrou por quê:
  trocar _"a dessincronização de vítimas simultâneas pela reprodutibilidade do modo de falha"_.
- **O que se repete com sucesso some da vista.** _"Small transient failures are always occurring without you
  necessarily noticing. Common examples include a failed request that later succeeds on a retry"_ (Majors,
  Fong-Jones e Miranda, _Observability Engineering_, cap. "Using Service-Level Objectives for Reliability",
  p. 132).
- **O problema contornado volta.** _"Com muita frequência, vejo empresas seguindo em frente muito
  rapidamente, assim que o problema inicial é resolvido ou contornado – apenas para que esses mesmos
  problemas reapareçam novamente alguns meses depois"_ (Newman, _Migrando Sistemas Monolíticos para
  Microsserviços_, cap. "Dificuldades crescentes", p. 369). É o histórico da §3: 2026-09, 2026-11 e 2026-12.
- **O acervo não trata de jitter nem de tempestade de repetições.** As duas ideias não aparecem em nenhuma
  obra; o que há é a analogia do Ethernet e o argumento geral do Cormen.

**E.4 — Teste e evidência**

- **Teste que às vezes falha pode estar acusando o código.** _"A failure could mean a race condition or a
  time-out, or that the functionality is actually broken"_ (Newman, _Building Microservices_, cap. "Testing",
  "Flaky and Brittle Tests"). Valente define o teste errático pelo resultado que varia e aponta a
  concorrência como causa frequente (_Engenharia de Software Moderna_, §8.3.1); a hipótese de o defeito
  estar no código sob teste não aparece ali.
- **Muitos verdes não confirmam; um vermelho refuta.** _"[…] todos os casos positivos coletados não
  confirmarão a hipótese […]; porém, um único caso negativo concreto será suficiente para falseá-la"_ (Marconi e
  Lakatos, _Fundamentos de Metodologia Científica_, cap. 5, p. 113). O "240 de 240" do commit `bd85e252` é
  confirmação por casos positivos, numa execução só.
- **Quando reproduzir é difícil, corrige-se pela propriedade.** Para defeito de concorrência, Valente
  recomenda entender _"as propriedades que ela deve garantir (por exemplo, ausência de condições de
  corrida)"_ e deduzir onde a implementação as viola (_Fundamentos de Manutenção de Software_, §6.2.1).
- **Teste grande que falha pede um teste menor.** _"Escreva um caso de teste menor que represente a parte
  que não funciona do caso de teste maior"_ (Beck, _TDD_, "Teste filho", p. 163).
- **Contra a P5.** Beck desconfia do teste que olha por dentro: _"Desejar teste caixa branca não é um
  problema de teste, é um problema de projeto"_ (p. 178). O contador de deadlocks, porém, é publicado pelo
  banco e não é variável privada do código; se a crítica se aplica a ele é julgamento, e o texto não decide.
- **O acervo não cobre** técnica para forçar a intercalação de transações num teste, nem quantas execuções
  bastam para um defeito probabilístico.

### 2026-12-07 — depois do conserto

A decisão da §5 foi aplicada nos doze repositórios da §2.3. Cada um ganhou um teste de integração que cria
entidades distintas em paralelo e afirma duas coisas: todas gravam, e o contador `lock_deadlocks` do InnoDB
não se move. O teste foi rodado primeiro contra o código antigo, para provar o vermelho, e depois contra o
novo. MySQL 8.4.9 em `REPEATABLE READ`, a mesma imagem do `compose.yaml`.

| Repositório                              | Antes (teste novo, código antigo)                                   | Depois                                  |
| :--------------------------------------- | :------------------------------------------------------------------ | :-------------------------------------- |
| `financial` · conta cedente              | 3 de 3 vermelhas no teste das oito criações                         | o par da §1: **30 de 30 verdes, 0 deadlock** |
| `financial` · documento fiscal           | 3 de 3 vermelhas; 11, 8 e 7 deadlocks em 30 criações, uma com retry esgotado | 3 de 3 verdes, 0 deadlock      |
| `financial` · remessa                    | 3 de 3 vermelhas; 9, 10 e 11 deadlocks absorvidos                   | 5 de 5 verdes, 0 deadlock               |
| `contracts` · contrato e aditivo         | 3 de 3 vermelhas; 7 de 8 criações devolvem erro; 11, 11 e 13 deadlocks | 5 de 5 verdes, 0 deadlock            |
| `programs` · programa                    | 3 de 3 vermelhas; 25 deadlocks em 6 rodadas                         | 5 de 5 verdes, 0 deadlock               |
| `auth` · token de renovação              | de 3 a 5 de 8 gravam; de 3 a 5 deadlocks por rodada                 | 5 de 5 verdes, 0 deadlock               |
| `auth` · usuário                         | 4 ou 5 de 8 gravam; 3 ou 4 deadlocks por rodada                     | 5 de 5 verdes, 0 deadlock               |
| `auth` · papel                           | 1 de 8 grava; 7 deadlocks por rodada                                | 5 de 5 verdes, 0 deadlock               |
| `auth` · token de redefinição de senha   | 1 de 8 grava; 7 deadlocks por rodada                                | 5 de 5 verdes, 0 deadlock               |
| `auth` · bloqueio de login, 8 usuários   | 1 de 8 grava; 7 deadlocks por rodada                                | 5 de 5 verdes, 0 deadlock               |
| `auth` · bloqueio de login, mesmo usuário | 1 de 8 grava, e o contador de falhas fica em 1; 7 deadlocks        | 8 de 8 gravam, e o contador chega a 8; 0 deadlock |
| `budget-plans` · `upsertPlanInTx`        | sem criação por ele (§2.3)                                          | o ramo de `INSERT` saiu; `save` de plano inexistente devolve erro |

A linha da conta cedente repete a medição da §1 com o mesmo par de arquivos: de 6 vermelhas e 323 deadlocks
em 40 execuções para nenhuma vermelha e nenhum deadlock em 30.

Três coisas que a aplicação mostrou e que a investigação não tinha:

- **A previsão da §3-B para o bloqueio de login se confirmou.** Oito gravações da mesma chave ausente travam
  o mesmo vão com qualquer tamanho de tabela: 7 vítimas em 8, nas três rodadas.
- **O contador de bloqueio perdia tentativas.** Ele era lido fora da transação e gravado como valor
  absoluto, então oito tentativas simultâneas contavam como uma. O conserto do idioma e o desse defeito são
  o mesmo: a linha é materializada, depois travada, e a transição roda dentro da transação.
- **O teste de concorrência do documento fiscal não estava no manifesto de integração**
  (`scripts/ci/test-integration.ts`), porque exigia uma variável de ambiente que nenhum orquestrador
  define. Ele nunca rodava. Passou a usar a conexão de teste padrão e entrou no manifesto.

> **Limite desta medição.** Os números de "antes" de `contracts`, `programs`, `auth` e da remessa vieram de
> três execuções do teste novo contra o código antigo, e os logs dessas execuções não foram versionados. O
> que fica versionado é o teste, que reprova se o idioma voltar.

O gate `tests/cleanup/locked-read-before-insert.test.ts` foi conferido contra o commit anterior ao
conserto: ele acusa os doze repositórios da §2.3 e nenhum dos outros arquivos de `src/` com leitura travada.

#### O mesmo vão por outros dois caminhos, achados no `auth` durante a aplicação

Nenhum dos dois é "leitura travada e `INSERT`", então não estavam na §2.3. Os dois travam o mesmo vão.

| Caminho                                                              | Antes                                              | Depois                    |
| :------------------------------------------------------------------- | :------------------------------------------------- | :------------------------ |
| `save` de usuário apaga e reinsere os papéis. Oito usuários sem papel recebem o primeiro ao mesmo tempo | 3 de 3 vermelhas, com `1213` no `INSERT` do vínculo | 5 de 5 verdes, 0 deadlock |
| Papéis distintos estreiam a mesma permissão ao mesmo tempo           | 3 de 3 vermelhas, com `1062` devolvido como falha  | 5 de 5 verdes             |

- **Apagar e reinserir os filhos.** O `DELETE` de filhos que não existem trava o vão, como o `UPDATE` de
  linha ausente do E9, e o `INSERT` seguinte colide. O `save` de usuário e o de papel passaram a gravar só a
  diferença: removem o vínculo que saiu, pela chave completa, e inserem o que entrou. É o que o commit
  `eac1de0a` já tinha feito no documento fiscal.
- **Achar ou criar dentro da transação.** A permissão era criada sob demanda dentro da transação do papel.
  Dois defeitos saíram daí. A releitura depois da duplicata não enxergava a linha que a outra transação
  tinha gravado, porque era leitura do snapshot, e o `1062` virava falha. Trocada por leitura travada, o
  que apareceu foi `1213` no `INSERT` de `auth_permission`: na duplicata o `INSERT` deixa um lock
  compartilhado sobre o registro, e o manual avisa que ele pode acabar em deadlock quando várias sessões
  inserem a mesma linha (`…part01.md:3646`). O ciclo exato não foi inspecionado em `data_locks`. A
  permissão passou a ser materializada antes, fora da transação do papel, e os dois sumiram.

**Não medido:** o mesmo apagar-e-reinserir de filhos nos `save` de `contracts` (vínculos de aditivos
homologados) e de `budget-plans` (orçamentos do plano).

---

## 4. Análise interna

O que qualquer solução precisa preservar, porque há teste cobrando
(`cedente-account-store.contract.ts` e `nsa-allocation.drizzle-mysql.test.ts`):

1. Conta nova com chave natural de outra conta viva é recusada com `cedente-account-duplicate`, sem tocar a
   conta existente.
2. O `UPDATE` grava todas as colunas, menos a PK e `next_nsa`.
3. O `save` nunca move a sequência do convênio.
4. Exclusão lógica libera a chave natural (`natural_key_slot`).
5. Duas criações concorrentes da **mesma** chave natural: uma grava, a outra recebe
   `cedente-account-duplicate`.

### Alternativas avaliadas

Nenhuma foi escolhida. A tabela registra o que se sabe de cada uma, para os especialistas pesarem. A
coluna "o que se sabe" foi reescrita em 2026-12-04, com as medições da §3 (E6 a E14) e com as fontes do
acervo; G e H entraram nessa data.

| Alternativa                                                                             | O que se sabe                                                                                                                         | Veredito |
| :-------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ | :------- |
| A. Manter o `save` e só mudar o retry (espera aleatória, mais tentativas)                | **Medido (E14).** Com espera aleatória e as mesmas 3 execuções: 1 falha em 600 iterações de oito criações, contra 135 em 600 hoje. O deadlock continua: mais de 3 por iteração. Oito tentativas com espera fixa também zeram a falha medida e levam o p95 de 100 para 278 ms. Esconde melhor o defeito e não o remove | a pesar  |
| B. Rodar a transação do `save` em `READ COMMITTED`                                       | **Medido.** 0 deadlock (E3: 0 em 10; E14: 0 em 600). A garantia 5 se mantém, e sem passar por deadlock (E11). Já é o que o claim do outbox faz (`src/shared/outbox/claim.ts:4`), e o manual recomenda (`…part01.md:4015`). No laboratório custa um comando a mais por `save`, o que define o isolamento. As garantias 1 a 4 dependem do `INSERT`, do `UPDATE` e do índice único, e não do isolamento; não foram rodadas contra a suíte de contrato. Só existe no MySQL | a pesar  |
| C. `INSERT` direto na criação, sem leitura travada, tratando `1062`                      | **Medido.** 0 deadlock (E7: 0 em 10; E14: 0 em 600), com p50 de 4 a 8 ms nas oito criações, contra 90 ms hoje. A garantia 5 se mantém (E12). É o conserto que `budget-plans` adotou no commit `609a8c74`. Fontes: Meyer, esquema _a posteriori_; Ramakrishnan e Gehrke, §3.3. O adapter precisa saber que é criação: ou pelo port (D), ou por um sinal do agregado, como o `expectedVersion` do `document-repository` | a pesar  |
| D. Separar `create` e `update` no port, em vez de um `save` que descobre                 | É o que `budget-plans` tem hoje (`create` e `save`, `budget-plan-repository.drizzle.ts:195-209`). Fontes a favor: Evans, p. 97; Meyer, §1.3.5; Fowler, p. 352. Fontes contra: Parnas, interface mínima; Stemmler usa `save` único; Shvets desaconselha separar quando as variantes raramente mudam. Na conta cedente, cinco casos de uso chamam `save`, e só `create-cedente-account.ts:73` cria. Muda o port e o adapter em memória | a pesar  |
| E. Voltar a `ON DUPLICATE KEY UPDATE`                                                    | Quatro defeitos medidos no commit `bd85e252`                                                                                          | ❌       |
| F. Não mexer no idioma e esperar a troca de engine da [0039](./0039-postgresql-no-lugar-do-mysql.md) | No PostgreSQL 18.7 a busca por linha inexistente não deixa lock (medido lá, cenário 0031: 0 de 20). A 0039 segue `open`. C e D valem igual nos dois engines; B e G são respostas ao lock de vão, que só o InnoDB tem | a pesar  |
| G. Trocar a leitura travada por leitura **sem** trava (tirar o `.for('update')`)         | **Medido.** 0 deadlock (E8: 0 em 10; E14: 0 em 600); a garantia 5 se mantém (E13). É a menor mudança, e mantém o port. O manual a sustenta: _"Use less locking"_ (`…part01.md:4018`). Volta a ser "conferir e depois agir", que Meyer chama de _"not fully trustworthy"_ sob concorrência (§1.6.2): se a existência mudar entre a leitura e a escrita, o `INSERT` falha com `1062` na PK, que é visível, e o `UPDATE` afeta zero linha, que é silencioso se ninguém conferir. Hoje a existência não muda por outra transação (§3, A) | a pesar  |
| H. `UPDATE` primeiro, e `INSERT` se ele não afetou linha                                 | **Medido (E9): 7 vítimas em 10 de 10 rodadas.** O `UPDATE` de linha ausente trava o mesmo vão que a leitura travada                    | ❌       |

Duas alternativas que a literatura sugere e que não foram medidas:

- **Travar algo que exista**, no lugar do vão. A versão fina é a do commit `d8c9a427`, que materializa a
  linha antes de travá-la. A versão grossa é travar a tabela, o nó de cima na hierarquia de bloqueio de
  Ramakrishnan e Gehrke (§17.5.3) e o último recurso do manual: _"If nothing else helps, serialize your
  transactions with table-level locks"_ (`…part01.md:4019`). Para a raiz de um agregado novo não há
  linha-mãe natural, e qualquer trava comum serializa todas as criações.
- **Serializar por fila**, com um escritor só. Newman registra o custo do assíncrono: _"The main downsides
  of nonblocking asynchronous communication, relative to blocking synchronous communication, are the level
  of complexity and the range of choice"_ (_Building Microservices_, cap. "Microservice Communication
  Styles"). As alternativas B, C e G resolvem dentro da requisição, sem fila.

### Exposição em produção

Criar conta cedente é ação administrativa rara, e duas criações no mesmo instante são improváveis. Quando
acontecem, o deadlock é quase certo numa tabela pequena, e o retry resolve o par: uma vítima, que volta
sozinha 25 ms depois. O custo de hoje é outro: **a suíte de integração fica vermelha em 15 % das execuções**,
e a política de regressão zero do repositório não admite vermelho intermitente.

Para os outros onze repositórios da §2.3 a exposição **não foi medida**. O modelo da §3 a prevê a partir de
duas grandezas, e nenhuma delas é o volume total de gravações:

- **Quantas linhas a tabela tem.** A chance de um par de criações sobrepostas entrar em deadlock é
  `2 / (N + 2)`. Tabela de cadastro com poucas dezenas de linhas (contas cedentes, papéis, programas) fica
  acima de 3 %; tabela que cresce a cada uso (tokens de renovação, documentos) cai para 0,2 % com mil
  linhas e para 0,02 % com dez mil. O risco é maior justamente onde a tabela é pequena: banco
  recém-criado, ambiente de homologação e suíte de integração que esvazia a tabela antes de cada teste.
- **Se as gravações simultâneas são da mesma chave ausente.** Aí o tamanho da tabela não protege. É o caso
  do contador de bloqueio de login (§3, B).

Onde não há repetição, cada deadlock vira erro para quem chamou. No login isso é uma tentativa de entrar
que falha sem motivo aparente (`authenticate-user.ts:114-115`).

---

## 5. Decisão final

**DECIDIDA em 2026-12-07**, pelo dono do repositório, e aplicada no mesmo dia. A norma é o
[ADR-0079](../architecture/adr/0079-aggregate-creation-by-direct-insert.md); abaixo, a resposta a cada
pergunta, seguida da evidência da §3 que a sustentava antes da decisão.

| Pergunta | Decisão |
| :------- | :------ |
| **P1**, o idioma | `INSERT` direto na criação, com `create` separado de `save` no port (alternativas C e D). `save` só atualiza e devolve "não encontrado". Chave que o chamador não sabe se existe é materializada antes de ser travada |
| **P2**, o retry | A política de espera fica como está. `withDeadlockRetry` passa a registrar cada deadlock que absorve e o esgotamento das execuções, com o rótulo da operação. Rever a espera depende do que esse log mostrar |
| **P3**, o alcance | O conserto é do idioma, nos doze repositórios da §2.3, e `tests/cleanup/locked-read-before-insert.test.ts` barra a volta |
| **P4**, a troca de engine | Não muda a resposta nem a urgência: a decisão vale igual no PostgreSQL, e o vermelho existia com o engine de hoje |
| **P5**, o teste | O teste de criação concorrente afirma zero deadlock, lendo `lock_deadlocks` por `tests/support/innodb-deadlocks.ts` |

A medição depois do conserto está na §3, "2026-12-07 — depois do conserto".

- [x] **P1.** Qual é o idioma correto, no InnoDB em `REPEATABLE READ`, para "gravar o agregado por PK,
      criando se não existe", sem lock de vão sobre a chave ausente e preservando as cinco garantias da §4?
  - **Evidência.** Três idiomas zeram o deadlock no laboratório e mantêm a garantia 5: `INSERT` direto na
    criação (C), leitura sem trava (G) e `READ COMMITTED` (B). "`UPDATE` primeiro" (H) repete o defeito.
    Só C tem precedente em produção no repositório, com regressão (`609a8c74`), tem a literatura do
    acervo do mesmo lado (Evans, Meyer, Ramakrishnan e Gehrke) e vale igual no PostgreSQL. G é a menor
    mudança. B não mexe no código do `save` e depende do engine.
- [x] **P2.** A política do `withDeadlockRetry` (3 execuções, 25 ms e 50 ms, sem jitter) continua adequada?
      Ela foi pensada para deadlock ocasional entre duas transações; aqui ele é estrutural, e a espera
      idêntica devolve as vítimas juntas.
  - **Evidência.** Para o par ela basta: 0 falha em 600 (E14). Para seis e oito criações ela falha em 15 %
    e 22 % das iterações. A espera aleatória, com as mesmas três execuções, reduz a falha a 1 em 600 e
    deixa mais de três deadlocks por iteração. O commit `cbc1c7e7` trocou a dessincronização pela reprodutibilidade do modo de
    falha, e o modo de falha reproduzido é este. Duas lacunas independentes da política: a repetição não
    deixa log nem contador, e está em 3 dos 12 repositórios do idioma.
- [x] **P3.** O conserto é local (conta cedente) ou do idioma, nos doze repositórios da §2.3? Os outros
      onze estão expostos na prática?
  - **Evidência.** O conserto local já foi feito uma vez (`budget-plans`, 2026-11-03) e o idioma voltou em
    29 dias, noutro módulo. Nada no harness o barra. O manual pede o contrário de doze cópias: _"organize
    database operations into functions within your application […] rather than coding multiple similar
    sequences of INSERT, UPDATE, and DELETE statements in different places"_ (`…part01.md:4016`). A
    exposição de cada repositório sai do modelo da §3 e do tamanho da tabela dele; nenhuma foi medida.
- [x] **P4.** A troca de engine em discussão na [0039](./0039-postgresql-no-lugar-do-mysql.md) muda a
      resposta ou a urgência? Lá não existe lock de vão em `READ COMMITTED`.
  - **Evidência.** Esta inquiry não reabriu a 0039. O que ela acrescenta: C e D não dependem do engine;
    B e G são respostas ao lock de vão. O vermelho da suíte existe hoje, com o engine de hoje.
- [x] **P5.** O teste de concorrência deve afirmar **zero deadlock**, lendo `lock_deadlocks` como faz
      `tests/regression/budget-plans-1092/f08-gap-lock-blocks-other-plans.mysql.test.ts:30`, em vez de só o
      resultado? Hoje uma execução verde esconde entre 2 e 19 deadlocks absorvidos pelo retry.
  - **Evidência.** O teste que olha só o resultado acusa o defeito em 6 de 40 execuções da suíte e em 135
    de 600 iterações do laboratório. O contador acusa em 40 de 40 execuções da suíte; no laboratório, 589
    de 600 iterações têm deadlock já na primeira tentativa. Com espera aleatória no retry, o teste de
    resultado passa a acusar em 1 de 600, e o contador segue acusando (mais de 3 deadlocks por iteração). O
    precedente do repositório reprova a execução que falha **ou** registra deadlock (`f08…test.ts:133`).
    Contra: Beck desconfia do teste que olha por dentro (p. 178), e o contador é global do servidor, o que
    exige suíte sem vizinho concorrente; a integração já roda com `--test-concurrency=1`.

---

## 6. Saídas (outputs concretos)

- [x] Decisão sobre P1 a P5, registrada na §5.
- [x] ADR novo: [ADR-0079](../architecture/adr/0079-aggregate-creation-by-direct-insert.md).
- [x] O conserto, feito junto com a decisão e sem issue, por determinação do dono do repositório: os doze
      repositórios da §2.3, o log do `withDeadlockRetry`, os testes de zero deadlock e o gate
      `tests/cleanup/locked-read-before-insert.test.ts`.

---

## 7. Referências

- `src/modules/financial/adapters/persistence/repos/cedente-account-store.drizzle.ts:140-170` — o `save`.
- `src/shared/persistence/retry-on-deadlock.ts:12-35` — a política e o laço do retry.
- `tests/modules/financial/adapters/persistence/nsa-allocation.drizzle-mysql.test.ts:117-148` e `:238-248` —
  os dois testes que caem.
- `handbook/reference/mysql/mysql-refman-8.4--oracle/17-innodb-storage-engine.part01.md:3156` (locks de vão
  coexistem, e não há lock de vão exclusivo), `:3158` (`READ COMMITTED` desliga o lock de vão em buscas),
  `:3180` (o `REPEATABLE READ` do InnoDB usa next-key lock em buscas), `:3197` (lock de intenção de
  inserção), `:3639-3646` (locks do `UPDATE` e do `INSERT`, e o lock compartilhado na chave duplicada),
  `:3717` (travar a inexistência), `:3727` e `:4015` (as duas frases sobre isolamento e deadlock),
  `:4016-4019` (uma função só, menos lock, trava de tabela como último recurso).
- Commits `cbc1c7e7`, `d8c9a427`, `609a8c74` e `bd85e252`.
- `src/modules/budget-plans/adapters/persistence/repos/budget-plan-repository.drizzle.ts:195-209` e
  `plan-writes-in-tx.drizzle.ts:24-55` — o `create` com `INSERT` puro ao lado do `save` com leitura travada.
- `tests/regression/budget-plans-1092/f08-gap-lock-blocks-other-plans.mysql.test.ts:126-143` — a regressão
  que reprova deadlock.
- [Inquiry-0031](./0031-deadlock-na-reserva-atomica-de-remessa.md) ·
  [Inquiry-0035](./0035-norma-de-migration-e-proibicao-de-odku.md) ·
  [Inquiry-0039](./0039-postgresql-no-lugar-do-mysql.md)

### Laboratório e modelo

Em `handbook/inquiries/assets/0040/`. Os scripts sobem um MySQL 8.4.9 próprio, em `tmpfs`, e o removem na
saída; não tocam a infra de dev nem a de teste.

| Arquivo                     | O que é                                                                          |
| :-------------------------- | :------------------------------------------------------------------------------- |
| `lab-gap-lock.sh`           | Primeiro laboratório, E1 a E5                                                    |
| `lab-gap-lock.saida.txt`    | Saída da execução de 2026-12-04 que a §3 cita                                    |
| `lab-0040b.sh`              | Segundo laboratório, E6 a E14, com o programa Node do E14 embutido               |
| `lab-0040b.saida-1.txt`     | Saída da primeira execução, a que a §3 cita                                      |
| `lab-0040b.saida-2.txt`     | Saída da segunda execução, feita a partir do script versionado                   |
| `modelo-vao.pl`             | As fórmulas da §3 conferidas por simulação, e a previsão contra o E4             |
| `modelo-vao.saida.txt`      | Saída do modelo                                                                  |

### Acervo da Biblioteca

Obras consultadas pelo MCP `biblioteca` em 2026-12-04, com o identificador do trecho de cada citação
literal da §3. O acervo fica fora deste repositório.

- Ramakrishnan, R.; Gehrke, J. _Sistemas de Gerenciamento de Banco de Dados_. Trechos
  `sistemas-de-gerenciamento-de-banco-de-dados/04-o-modelo-relacional#26` (§3.3),
  `…/17-visao-geral-do-gerenciamento-de-transacoes#26`, `#36` e `#37` (§16.5 e §16.6.3),
  `…/18-controle-de-concorrencia#13`, `#15`, `#17`, `#18`, `#19`, `#24` e `#31` (§17.3 a §17.5.3) e
  `…/21-projeto-fisico-de-banco-de-dados-e-sintonizacao#60` (§20.10.2).
- Cormen, T. H. et al. _Introduction to Algorithms_. Trechos
  `introduction-to-algorithms/06-5-probabilistic-analysis-and-randomized-algorit#19` (§5.3) e `#31` (§5.4.1),
  e `introduction-to-algorithms/15-12-binary-search-trees#26` (problema 12-3).
- Evans, E. _Domain-Driven Design_. Trechos `domain-driven-design/06-the-life-cycle-of-a-domain-object#40`
  e `#41`.
- Meyer, B. _Design by Contract_. Trechos `design-by-contract/03-1-3-assertions-contracting-for-software#10`
  e `design-by-contract/06-1-6-dealing-with-abnormal-situations#3` e `#4`.
- Fowler, M. _Refactoring_. Trecho `refactoring/11-refactoring-apis#8`.
- Stemmler, K. _SOLID_. Trecho `solid/70-building-dddforum#48`.
- Parnas, D. L. _On the Criteria To Be Used in Decomposing Systems into Modules_. Trecho
  `on-the-criteria-to-be-used-in-decomposing-systems/01-on-the-criteria-to-be-used-in-decomposing-syste#14`.
- Shvets, A. _Dive Into Refactoring_. Trecho
  `dive-into-refactoring/083-replace-parameter-with-explicit-methods#2`.
- Newman, S. _Building Microservices_. Trechos `building-microservices/05-microservice-communication-styles#19`,
  `building-microservices/10-testing#17` e `building-microservices/13-resiliency#24`.
- Newman, S. _Migrando Sistemas Monolíticos para Microsserviços_. Trecho
  `migrando-sistemas-monoliticos-para-microsservicos/05-dificuldades-crescentes#53`.
- Brookshear, J. G. _Ciência da Computação_. Trecho `ciencia-da-computacao/03-sistemas-operacionais-e-redes#67`.
- Majors, C.; Fong-Jones, L.; Miranda, G. _Observability Engineering_. Trecho
  `observability-engineering/16-using-service-level-objectives-for-reliability#11`.
- Valente, M. T. _Engenharia de Software Moderna_, trecho `engenharia-de-software-moderna/08-testes#17`; e
  _Fundamentos de Manutenção de Software_, trecho `fundamentos-de-manutencao-de-software/06-depuracao#4`.
- Beck, K. _TDD — Desenvolvimento Guiado por Testes_. Trechos
  `tdd-desenvolvimento-guiado-por-testes/33-padroes-de-teste#1` e `…/35-padroes-xunit#2`.
- Marconi, M. A.; Lakatos, E. M. _Fundamentos de Metodologia Científica_. Trecho
  `fundamentos-de-metodologia-cientifica/05-metodos-cientificos#25`.
