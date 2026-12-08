---
inquiry: 0041
title: 'Bibliotecas e runtime do Node atrás de abstrações nossas — plano por dependência, estrutura de dados e o que cabe fazer em casa'
state: open
opened: 2026-12-08
last_reviewed: 2026-12-08
---

[← Voltar ao Índice de Inquiries](./INDEX.md)

# Inquiry-0041: Bibliotecas e runtime do Node atrás de abstrações nossas — plano por dependência, estrutura de dados e o que cabe fazer em casa

- **Opened by:** Gabriel Aderaldo
- **Asked to:** time interno, com a Biblioteca (acervo de livros) como fonte de hipóteses por situação.
- **Impact:** [ADR-0011](../architecture/adr/0011-supply-chain-hardening.md) (política de dependência) · [ADR-0019](../architecture/adr/0019-document-storage-s3-with-minio-dev.md) (SDK oficial "sem wrapper caseiro") · [ADR-0027](../architecture/adr/0027-zod-openapi-contract-first-http-edge.md) · [ADR-0050](../architecture/adr/0050-document-reader-cascade-supersedes-0034.md) · um gate novo de importadores · sete ondas de refatoração.
- **Gatilho de fechamento:** existir o ADR da regra geral. As decisões da §5 já foram tomadas; cada onda vira PR próprio.

---

## 1. Contexto

O `fast-xml-parser` 5.12 marcou como deprecated a API que o leitor de XML fiscal usava. Trocar de API exigiu mexer no mesmo arquivo que mapeia a nota, porque ele chamava a biblioteca direto. A correção (PR #1136) pôs a biblioteca atrás de um tipo nosso, com suíte de contrato e um gate que registra quem importa cada biblioteca.

O Gabriel pediu o mesmo para **todas** as bibliotecas e dependências, **incluindo as APIs do runtime do Node**, com três exigências: planejar antes de codar, usar a Biblioteca em cada situação, e verificar se dá para fazer em casa.

Investigações anteriores que este plano respeita: a [Inquiry-0005](./0005-supply-chain-axios-and-dependency-hardening.md) (política de supply chain, `fetch` nativo no lugar do axios), a [Inquiry-0016](./0016-nodejs-native-eventbus-pubsub-observer.md) ("nada de biblioteca externa sem inquiry justificando o que o nativo não resolve") e a [Inquiry-0020](./0020-temporal-api-adoption.md) (`PlainDate` e `Clock.today()`).

---

## 2. Pergunta

Para cada biblioteca de runtime e cada API do Node que o código usa:

1. Ela já está atrás de uma abstração nossa? Se não, qual abstração, com quais métodos?
2. Qual estrutura de dados a abstração entrega e recebe?
3. Dá para fazer em casa, com o que o Node já traz?
4. Em que ordem fazer, e o que **não** vale abstrair?

---

## 3. Investigação

### 2026-12-08 — Inventário medido no código

Contagem de arquivos de `src/` que importam cada item, na `dev` mais o PR #1136.

**Bibliotecas de runtime**

| Biblioteca | Arquivos | Onde |
| :-- | --: | :-- |
| `drizzle-orm` | 99 | 86 em adapters, 8 em `public-api` do financial, 3 em shared, 2 em jobs |
| `fastify` | 22 | 19 em adapters HTTP, 3 no shell |
| `fastify-zod-openapi` | 20 | 18 em adapters HTTP, 2 no shell |
| `zod` | 18 | 16 em adapters HTTP, 2 no shell |
| `mysql2` | 9 | 7 em adapters, 2 em shared |
| `@aws-sdk/client-s3` | 5 | um adapter de storage por módulo (auth, contracts, financial ×2, programs) |
| `jose` | 3 | emissor de token, configuração de chave e composição HTTP do auth |
| `unpdf` | 2 | leitor de nota e parser de extrato |
| `@aws-sdk/s3-request-presigner`, `hash-wasm`, `nodemailer`, `resend`, plugins `@fastify/*` | 1 cada | já num arquivo só |
| `fast-xml-parser`, `fast-xml-validator` | 1 | atrás de abstração (PR #1136) |

**Runtime do Node**

| API | Arquivos | Observação |
| :-- | --: | :-- |
| `process.stderr.write` | 119 | é o log. Não existe função de log compartilhada: há 34 funções locais (`logStore` em 19 arquivos, `logRepo` em 7, `logRead` em 7) |
| `node:crypto` | 24 | 18 em adapters, 4 em shared, **2 em casos de uso** (`createHash`) |
| `new Date()` / `Date.now()` sem argumento | 26 | 24 em adapters, 1 em job, 1 em shared. **Nenhum em domínio ou aplicação.** O `Clock` existe em `src/shared/ports/clock.ts` |
| `process.env` | 20 | 13 em workers e jobs, 3 em adapters |
| `process.exit` | 17 | pontos de entrada |
| `AbortSignal` / `AbortController` | 14 | workers e shell |
| `Buffer` | 14 | 13 em adapters, **1 num arquivo de port** |
| `node:path` | 7 | adapters |
| `setTimeout` / `setInterval` | 5 | adapters |
| `randomUUID` | 5 | existe `newUuid` em `src/shared/utils/id.ts` |
| `URL`, `TextDecoder` | 7 e 3 | **1 de cada num caso de uso** |
| `node:fs`, `node:timers/promises`, `node:zlib`, `node:async_hooks` | 1 a 3 | já concentrados |

Três leituras do inventário:

- O domínio e a aplicação estão quase limpos. O vazamento real para a aplicação são cinco pontos: dois `createHash`, um `Buffer.byteLength`, um `TextDecoder` e um `new URL`.
- O maior espalhamento não é de biblioteca, é de **log**: 119 arquivos escrevem direto no `stderr`.
- Metade das bibliotecas pontuais já vive num arquivo só, atrás de um port. As que não vivem são o SDK da AWS (5), o `jose` (3) e o `unpdf` (2).

### 2026-12-08 — Biblioteca, por situação

Cinco frentes de pesquisa no acervo. A busca semântica estava sem índice e rodou só a lexical. O acervo **não tem** GoF, Fowler (_PoEAA_), _Clean Code_/_Clean Architecture_ nem _Release It!_; o que segue vem das obras que existem.

**Padrão para esconder biblioteca.** Facade "define uma nova interface", Adapter "tenta fazer uma interface existente ser utilizável"; sem a Facade a lógica de negócio fica "firmemente acoplada" aos detalhes de terceiros (Shvets, _Mergulho nos Padrões de Projeto_, Facade e Adapter). A camada anticorrupção oferece a funcionalidade "nos termos do próprio modelo" e é feita de facades, adapters e tradutores (Evans, _DDD_, cap. 14, p. 235-238). Interface pequena e coesa, dependência de abstração para poder trocar e simular (Stemmler, _SOLID_, ISP e DIP). Exceção de código "que não possuímos" vira um erro "que nós possuímos" na fronteira (Stemmler, _SOLID_, Errors and Exceptions).

**Limite da abstração.** Ganchos para "algum dia" são Speculative Generality; quando metade dos métodos só delega, é Middle Man e se remove (Fowler, _Refactoring_, cap. 3, p. 94-96). "Todas as abstrações não triviais vazam" (Stemmler, _SOLID_, cap. 1). O Adapter "aumenta a complexidade" e às vezes é mais simples mudar o serviço (Shvets, Adapter, Prós e contras). Com interface limpa, "talvez não precise da FACADE" (Evans, p. 238).

**Persistência.** O ORM fica confinado atrás do Repository, que existe para devolver o foco ao modelo (Evans, cap. 6, p. 91-92); o repositório "não deve commitar", quem comanda a transação é o cliente (p. 96); consultas fixas especializadas convivem com qualquer mecanismo genérico (p. 94). Nenhum autor recomenda uma segunda camada sobre o próprio ORM. Reinventar a roda é "sempre uma péssima ideia", e gerar SQL dinâmico é o caminho da injeção (Mueller, _Segurança para Desenvolvedores Web_, cap. 4, p. 92; cap. 2, p. 34).

**Borda HTTP e validação.** O controller é infraestrutura e depende do caso de uso, nunca o contrário (Stemmler, _SOLID_, Dependency rule). Cada condição tem um único responsável; verificação redundante "faz mal" (Meyer, _Design by Contract_, 1.3.4-1.3.5). Validar sempre no servidor, em toda entrada (Mueller, cap. 6, p. 142-143). Comportamento transversal é Decorator; Chain of Responsibility quando um passo pode interromper o fluxo (Shvets).

**Criptografia.** "Avoid implementing your own encryption"; usar a implementação revisada que a linguagem oferece e cuidar do ciclo de vida das chaves (Newman, _Building Microservices_, Security). Senha atrás de uma interface por intenção, com `encode` e `matches` (Valente, _Fundamentos de Manutenção de Software_, 5.2.3). Documentar exatamente como cada biblioteca é usada (Mueller, cap. 8, p. 194). Evitar dependência desnecessária, porque cada uma entra na cadeia de suprimentos (SWEBOK, Software Construction, 2.4, p. 104).

**Parsers.** Scanner escrito à mão "pode ser rápido e robusto"; descida recursiva é "o parser manual mais fácil de construir", um procedimento por produção (Cooper, _Engineering a Compiler_, cap. 2 e 3). Parar no primeiro erro é a técnica mais simples (Aho, _Compiladores_, cap. 4, p. 124). Cursor sobre buffer com sentinela de fim (Aho, cap. 3, p. 74-75). Uma gramática de XML pode excluir `DOCTYPE` e `ENTITY` de propósito (Parr, _ANTLR 4_, cap. 12.4, p. 224). Contra: "começar com um gerador disponível é sempre melhor" e "é difícil conseguir boa recuperação de erro à mão" (Cooper, cap. 3, p. 155; Parr, cap. 9, p. 158).

**Runtime e serviços externos.** Log é preocupação transversal: espalhado gera código redundante e inconsistência, e se resolve num ponto só (Stemmler, _SOLID_, Cross-Cutting Concerns). Log vira evento estruturado, um evento por unidade de trabalho (Majors et al., _Observability Engineering_, cap. 8, p. 56-57). Configuração e ligação das dependências num único Composition Root; global implícito é dependência oculta (Stemmler, Creational Patterns). Com todo cliente passando pela fachada, a atualização do subsistema muda só a fachada (Shvets, Facade). Toda chamada externa tem timeout; retry pede espera, orçamento total e idempotência (Newman, cap. 12). Fila sem limite de tentativas derrubou um sistema; a correção foi dead letter (Newman, cap. 5, p. 121).

**Estruturas de dados.** Tabela hash com busca O(1) na média e fila de prioridade mínima para eventos ordenados por tempo (Cormen et al., _Introduction to Algorithms_, cap. 11 e 6.5). Fila circular com índices de início e fim (Bassi, _Estrutura de Dados_, cap. 3.3). Valor imutável é substituído por inteiro e pode ser compartilhado (Evans, cap. 5, p. 61). Árvore sintática contraída em vez da árvore de derivação, e fluxo em janela quando a árvore não cabe (Cooper, cap. 5; Parr, cap. 13.8).

**Teste da troca.** A mesma suíte de contrato roda contra todas as implementações (Stemmler, _SOLID_, cap. 72). Teste de aprendizado sobre a API externa, rodado a cada versão nova (Beck, _TDD_, p. 156-157).

**O que o acervo não cobre**, e por isso fica como julgamento nosso: injeção de relógio e de gerador de id, configuração validada na inicialização, cancelamento e timers, falar o protocolo do S3 direto no lugar do SDK, segurança de parser sob entrada maliciosa (profundidade, tamanho), PDF, DEFLATE, registro de largura fixa, fuzz.

### 2026-12-08 — Runtime do Node, na referência local

`crypto.argon2` existe no módulo nativo desde a v24.7.0, com estabilidade "1.2 - Release candidate" (`handbook/reference/nodejs/Crypto.md`). É o candidato a substituir o `hash-wasm`, quando ficar estável.

---

## 4. Análise interna

### Regras de desenho que valem para toda abstração

1. **O método tem o nome do que o chamador quer**, não do que a biblioteca faz (Evans, p. 236).
2. **Só o que é usado entra na interface.** Nenhum tipo nem exceção da biblioteca na assinatura; o erro é um literal nosso num `Result` (Stemmler, ISP e Errors).
3. **A biblioteca entra pela composição**, num arquivo só (Stemmler, DIP; Shvets, Facade).
4. **Suíte de contrato por abstração**, rodada contra cada implementação (Stemmler, cap. 72; Beck, p. 156).
5. **Gate mecânico**: quem importa cada biblioteca e cada módulo `node:*` fica registrado, e o registro só encolhe.
6. **Função ou objeto de funções**, sem hierarquia, e sem método "para o futuro" (Shvets, Strategy; Fowler, p. 94).
7. **Não se abstrai o que é a própria camada.** Framework que _é_ o adapter fica confinado, não embrulhado (Fowler, Middle Man; Stemmler, Hexagonal).

### Plano por dependência

**Grupo A — runtime do Node**

| Item | Hoje | Abstração proposta | Estrutura de dados | Em casa? |
| :-- | :-- | :-- | :-- | :-- |
| Log (`process.stderr`, 119 arquivos) | 34 funções locais, texto livre | `EventLog` com `record(evento)`, um escritor único, Decorator para correlação | registro imutável `{ nível, nome, campos, instante }`, uma linha JSON por evento | Sim: é só o `stderr` atrás de uma função |
| Configuração (`process.env`, 20 arquivos) | lida onde é usada | um registro de configuração por módulo, lido e validado na composição | registro imutável; erro como lista de variáveis faltantes | Sim: smart constructors e `Result` |
| Hora (`new Date()` sem argumento, 26 arquivos) | `Clock` existe e cobre domínio e aplicação | completar o uso nos 24 adapters; gate barra hora implícita fora do relógio real | `Date` na borda, `PlainDate` no domínio (Inquiry-0020) | Já é nosso |
| Id e aleatoriedade (`randomUUID`, `randomBytes`) | `newUuid` existe | `IdGenerator` e `RandomTokenSource` injetáveis | `string` com brand; bytes como `Uint8Array` | Camada fina sobre o nativo; nunca o algoritmo |
| Hash de conteúdo (`createHash`, 2 em casos de uso) | um caso de uso já recebe `hashContent` por dependência | `ContentHasher` com `sha256(bytes)`, e os dois casos de uso passam a recebê-lo | hex minúsculo em `string` com brand | Camada fina sobre o nativo |
| Bytes e texto (`Buffer`, `TextDecoder`, 1 em port e 1 em caso de uso) | — | funções puras em shared: tamanho em bytes, decodificação | `Uint8Array` como tipo único de bytes | Sim |
| URL (`new URL` num caso de uso) | — | função que monta o link de convite, recebida por dependência | `string` validada | Sim |
| Arquivos e caminho (`node:fs`, `node:path`) | só em adapters e jobs | nenhuma: o adapter é o lugar do efeito. Só registrar no gate | — | — |
| Timers e cancelamento | `sleep` existe em shared | manter; registrar no gate | `AbortSignal` na borda do worker | — |
| Correlação (`node:async_hooks`), descompressão (`node:zlib`) | 1 arquivo cada | já concentrados. Só registrar no gate | — | — |

**Grupo B — bibliotecas pontuais**

| Item | Hoje | Abstração proposta | Estrutura de dados | Em casa? |
| :-- | :-- | :-- | :-- | :-- |
| S3 (`@aws-sdk/*`, 5 adapters) | cada módulo cria o seu cliente | `ObjectStore` único em shared: `put`, `get`, `head`, `delete`, `signedReadUrl`. Os ports de storage de cada módulo ficam, e os adapters passam a chamar o `ObjectStore` | chave com brand, bytes `Uint8Array`, metadados em registro imutável | **Possível**: são quatro operações e uma URL assinada, com `fetch` e `node:crypto`. O acervo não sustenta nem desaconselha. Contraria o ADR-0019 e pede ADR. Decidir **depois** do `ObjectStore`, com a suíte de contrato como régua |
| E-mail (`resend`, `nodemailer`) | atrás de `EmailSender`, com decorators | nenhuma nova | — | `resend` **sim**: é uma chamada HTTP, e o `fetch` nativo cobre (ADR-0011, princípio do nativo). `nodemailer` não: é o protocolo SMTP inteiro |
| JWT (`jose`, 3 arquivos) | emissor atrás de `TokenIssuer`; chave e verificação importam a biblioteca fora dele | concentrar em um adapter: emitir, verificar, carregar chave | claims em registro imutável; chaves num mapa por id de chave | **Não** (Newman) |
| Senha (`hash-wasm`) | atrás de `PasswordHasher` | nenhuma nova | — | Trocar pelo `crypto.argon2` nativo quando ficar estável. O port já protege a troca |
| PDF (`unpdf`, 2 arquivos) | leitor próprio é o caminho principal, `unpdf` é a reserva | `PdfTextExtractor` num arquivo só | páginas como lista de texto | Já é em parte. Medir quanto a reserva é usada antes de decidir tirá-la |
| XML (`fast-xml-*`) | atrás de `XmlDocumentOpener`, com contrato | feito | árvore navegável por `child` e `text` | **Viável**: scanner à mão, descida recursiva, cursor e pilha, sem DTD (Cooper, Aho, Parr). Tira 13 pacotes. O contrato já existe e serve de aceite; falta prova por diferencial e entrada gerada |

**Grupo C — frameworks que são a própria camada**

| Item | Veredito | Ajuste |
| :-- | :-- | :-- |
| `drizzle-orm`, `mysql2` | ficam atrás do Repository. Sem segunda camada sobre o query builder. Em casa, não. A [Inquiry-0039](./0039-postgresql-no-lugar-do-mysql.md) já encaminha a troca por PostgreSQL com SQL escrito à mão; o que protege essa troca é o port de repositório com a suíte de contrato | Tirar o Drizzle de fora dos adapters: 8 projeções em `public-api` do financial, 2 jobs. O tipo de transação não aparece em port. É pré-requisito da 0039, não trabalho a mais |
| `fastify` e plugins | é a camada de adapter. Sem fachada por rota | Nenhum: os plugins já estão só no shell |
| `zod`, `fastify-zod-openapi` | confinados à borda HTTP, como o ADR-0027 decidiu. Uma linguagem de schema nossa por cima seria reescrever a do Zod | Gate: nenhum uso fora de `adapters/http` e do shell |

### O que este plano recomenda não fazer

| Alternativa | Por que não |
| :-- | :-- |
| Embrulhar o Drizzle numa camada de consulta nossa | 99 arquivos de delegação sem função (Fowler, Middle Man). O Repository já é a abstração (Evans, p. 92) |
| Schema de validação próprio por cima do Zod | Speculative Generality; a regra de negócio já está nos smart constructors |
| Fachada sobre o Fastify | o handler já é o tradutor fino; outra camada só delega |
| JWT, hash de senha ou SQL em casa | Newman e Mueller, sem ressalva |
| Abstrair `node:fs` e `node:path` nos adapters | o adapter é o lugar do efeito (Stemmler, Hexagonal) |

### Ordem proposta

| Onda | Conteúdo | Tamanho | Risco |
| :-- | :-- | :-- | :-- |
| 0 | XML atrás de abstração, contrato e gate de importadores | feito (PR #1136) | — |
| 1 | Runtime fora da aplicação: os cinco vazamentos, mais o gate que barra `node:*` e globais de efeito em domínio e aplicação | pequeno | baixo |
| 2 | Log: `EventLog` e migração das 119 chamadas, um módulo por PR | grande e mecânico | baixo; muda o formato do log |
| 3 | Configuração: registro validado na composição | médio | médio: toca a inicialização |
| 4 | `ObjectStore` único para o S3 | médio | médio: cinco adapters, quatro módulos |
| 5 | `jose` num adapter só; `PdfTextExtractor`; hora implícita nos 24 adapters | médio | baixo |
| 6 | Drizzle fora de `public-api` e de jobs | médio | médio: são consultas de relatório |
| 7 | Decisões de fazer em casa, cada uma com experimento e ADR: XML, `resend` por `fetch`, S3 por `fetch` | um PR cada | o da §5 |

O gate de importadores cresce a cada onda: passa a cobrir `node:*` e as globais de efeito, e o registro de cada item encolhe até um arquivo.

---

## 5. Decisão final

**Decidido pelo Gabriel em 2026-12-08**, item a item, com as alternativas e os custos da §4 à vista. Falta só o ADR da regra geral (§6), e por isso a inquiry segue `open`.

| Item | Decisão |
| :-- | :-- |
| Log | `EventLog` com evento estruturado em JSON, um escritor só. Aceita a mudança de formato e a migração dos 119 arquivos |
| Configuração | registro validado na inicialização, por módulo, para servidor, workers e jobs |
| Hora, id, hash e bytes | tirar os cinco vazamentos da aplicação e pôr o gate de camada. A hora implícita nos 24 adapters fica para onda posterior |
| Arquivos, caminho e timers | **abstrair também**, com `FileStore` e `Scheduler` nossos. Diverge da recomendação da §4: o custo (cerca de 30 arquivos de delegação) foi apresentado e aceito em troca da uniformidade |
| S3 | `ObjectStore` único em shared sobre o SDK oficial. Falar o protocolo direto não foi aprovado agora; o ADR-0019 segue valendo |
| `resend` | trocar o SDK por `fetch` |
| JWT e senha | concentrar o `jose` num adapter e manter as duas bibliotecas; o `hash-wasm` sai quando o `crypto.argon2` nativo ficar estável |
| XML | experimento com régua: escrever a implementação própria e só trocá-la em produção se passar no contrato, num diferencial contra a biblioteca e em entrada gerada, com limite de profundidade |
| PDF | `PdfTextExtractor` num arquivo só e um evento de log a cada uso da reserva, para a decisão de tirar o `unpdf` ter número |
| Frameworks da camada | confinar, sem embrulhar. Tirar o Drizzle de `public-api` e dos jobs |
| Ordem | começar pela onda 1 (runtime fora da aplicação) e seguir a tabela da §4 |

A decisão sobre arquivos e timers muda duas linhas da §4: o item sai da lista "o que este plano recomenda não fazer" e entra como onda própria, depois da de configuração.

---

## 6. Saídas (outputs concretos)

- [ ] ADR da regra geral (biblioteca e runtime atrás de abstração, com a lista do que fica de fora), depois da resposta 1.
- [ ] Um PR por onda aprovada.
- [ ] ADR por decisão de fazer em casa que for aprovada (a do S3 supersede em parte o ADR-0019).
- [ ] Rule em `.claude/rules/` com a regra de desenho, quando o ADR existir.

---

## 7. Referências

- PR #1136 — primeira aplicação do desenho (XML).
- Inventário medido em 2026-12-08, por `git grep` sobre `src/`.
- Biblioteca (acervo pessoal do Gabriel), cinco frentes de pesquisa em 2026-12-08: Shvets, _Mergulho nos Padrões de Projeto_; Evans, _Domain-Driven Design_; Stemmler, _SOLID_; Fowler, _Refactoring_; Newman, _Building Microservices_; Mueller, _Segurança para Desenvolvedores Web_; Valente, _Fundamentos de Manutenção de Software_; Meyer, _Design by Contract_; Cooper e Torczon, _Engineering a Compiler_; Aho et al., _Compiladores_; Parr, _The Definitive ANTLR 4 Reference_; Cormen et al., _Introduction to Algorithms_; Bassi, _Estrutura de Dados_; Majors et al., _Observability Engineering_; Beck, _TDD_; IEEE, _SWEBOK_.
- `handbook/reference/nodejs/Crypto.md` — `crypto.argon2`.
