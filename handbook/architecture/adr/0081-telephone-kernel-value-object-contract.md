[← Voltar para ADRs](./README.md)

# ADR-0081: `Telephone` no kernel e o contrato de objeto de valor verificado pelo compilador

- **Status:** Accepted
- **Date:** 2026-12-10 (aceito em 2026-12-11 pelo tech lead, depois do merge dos PRs #1148 e #1149)
- **Deciders:** Gabriel (tech lead / arquiteto), decisão e aceite.
- **Estende:** [ADR-0006](./0006-modular-monolith-core-api.md) (kernel compartilhado vs isolamento de módulos) · [ADR-0031](./0031-partners-registry-module.md) §4 (precedente de VO promovido ao kernel como fonte cross-BC) · [ADR-0044](./0044-cnpj-alphanumeric-kernel.md) (mesma forma de decisão, para o `Cnpj`).

---

## Contexto

### O bug que trouxe o assunto

Remessas Pix enviadas à VAN estão voltando com **chave mal formatada**. Uma das causas é a chave do tipo `phone`: ela sai para o arquivo do jeito que foi digitada no cadastro. Nenhum ponto do caminho a converte para o formato que o Pix exige.

O Manual Operacional do DICT (Bacen, versão 8.5, Seção 1, p. 4) fixa o formato de armazenamento das chaves. Para telefone: `+XXXXXXXXXXXXX`, _"O telefone celular usará o padrão E.164"_. Para CPF: 11 números, _"sem pontos ou traços"_. A chave de telefone é sempre de **celular**.

O caminho da chave hoje, medido no código em 2026-12-10:

| Etapa | Arquivo | O que faz com a chave |
| --- | --- | --- |
| Cadastro | `src/modules/partners/domain/shared/payment-target.ts` (`createPixKey`) | confere o tipo e se está em branco, e aplica `trim` |
| Pré-voo | `src/modules/financial/domain/payout/pix-key.ts` (`pixKeyFitsField`) | confere só o comprimento (99) |
| Emissão | `src/modules/financial/adapters/cnab/multipag-segments.ts` (`segmentBPix`) | grava por `text()`, que passa pela `alpha()` de `positional.ts` |

Um telefone cadastrado como `(85) 99999-9999` chega ao Segmento B assim, quando o DICT só conhece `+5585999999999`.

### O cenário de fundo: cinco telefones, uma regra

O telefone não é um conceito do Pix. Ele aparece em cinco lugares, e só um deles tem regra:

| Onde | Regra aplicada | Coluna |
| --- | --- | --- |
| `auth`, usuário | VO `Telephone` (`src/modules/auth/domain/identity/telephone.ts`): só dígitos, 10 ou 11, DDD ≥ 11, celular começa com 9 | `varchar(13)`, normalizado |
| `partners`, financiador | só "não pode ser vazio" + `trim` | `varchar(30)`, como digitado |
| `partners`, perfil de usuário | só "não pode ser vazio" + `trim` | `varchar(30)`, como digitado |
| `partners`, colaborador (`telephone` e `emergencyContactTelephone`) | nenhuma | `varchar(30)`, qualquer texto |
| `contracts`, contrato | só `max(32)` na borda HTTP | `varchar(32)`, qualquer texto |
| `partners`, chave Pix `phone` | só "não pode ser vazio" + `trim` | como digitado |

O único VO existente está preso ao `auth`. Os outros módulos não podem importá-lo: o [ADR-0006](./0006-modular-monolith-core-api.md) proíbe importar o `domain/` de outro módulo. Como ele nunca foi promovido ao kernel, cada módulo seguiu com `string`. Consequências:

- o mesmo dado aceita coisas diferentes conforme a porta de entrada (`"abc"` é um telefone válido de colaborador);
- o telefone de um usuário não se compara com o do mesmo dono cadastrado como parceiro, porque os formatos diferem;
- a chave Pix de telefone vai para o banco em formato que o DICT não reconhece.

### O que a norma diz sobre o número

A regra herdada do `auth` não tem fonte citada e diverge da norma. A Resolução Anatel nº 749/2022 (Regulamento de Numeração dos Serviços de Telecomunicações) define o Código Nacional (CN, o DDD) com dois dígitos de 1 a 9 (Art. 15, I) e o Código de Acesso de Usuário por serviço:

| Serviço | Dígitos depois do CN | Primeiro dígito | Fonte |
| --- | --- | --- | --- |
| Fixo (STFC e SCM) | 8 | 2 a 6 | Art. 11, caput e I, "a" |
| Móvel (SMP) | 9 | 7, 8 ou 9 | Art. 12, caput e I, "a" |

Os demais primeiros dígitos ficam em reserva técnica (Art. 11, I, "b"; Art. 12, I, "b"). O `auth` aceita fixo começando com qualquer dígito e exige `9` no celular.

### A lacuna de forma dos VOs do kernel

Os VOs de `src/shared/kernel/` são módulos ES: o tipo com brand e funções soltas, consumidos como namespace (`import * as Cpf from …` → `Cpf.parse(raw)`). A convenção é tácita. Nada obriga dois VOs a terem a mesma forma: o `Cpf` tem `parse`, o `Money` tem `fromCents`. Um VO novo pode nascer sem `equals` ou com um construtor que lança, e só a revisão humana percebe.

## Decisão

### 1. `Telephone` passa a ser VO do kernel

`src/shared/kernel/telephone.ts`, fonte única cross-BC, no mesmo formato de `Cpf` e `Cnpj`: tipo com brand, `TelephoneError` como união de strings kebab-case, smart constructor `parse(raw): Result<Telephone, TelephoneError>`. O módulo do `auth` deixa de declarar o VO e passa a consumir o do kernel.

As invariantes de hoje são preservadas, para que o `auth` não mude de comportamento nem de dado gravado: só dígitos, 10 (fixo) ou 11 (celular), DDD ≥ 11, celular começa com 9.

### 2. Duas representações, uma identidade

O valor guarda o número nacional (DDD + número, só dígitos). O VO expõe as saídas de que os consumidores precisam:

| Saída | Exemplo | Quem usa |
| --- | --- | --- |
| nacional | `85999999999` | persistência e borda HTTP, o que o `auth` grava hoje |
| E.164 | `+5585999999999` | a chave Pix de telefone, pelo formato do DICT |
| é celular? | `true` / `false` | quem exige celular, como a chave Pix |

A chave Pix `phone` só aceita telefone que é celular. Um fixo é um `Telephone` válido, mas não é chave Pix.

### 2a. Invariantes pela Resolução Anatel nº 749/2022

No passo 2, as invariantes herdadas dão lugar às da norma, com um código de erro por guarda, na convenção `<vo>-<problema>` do kernel:

| Guarda | Invariante | Erro |
| --- | --- | --- |
| 0 | só dígitos e máscara (espaço, parênteses, ponto, hífen); `+` só no início | `telephone-invalid-character` |
| 1 | ao menos um dígito | `telephone-empty` |
| 2 | `+` só com o código de país 55 | `telephone-unsupported-country-code` |
| 3 | 10 ou 11 dígitos depois de retirar o 55 | `telephone-invalid-length` |
| 4 | CN entre os DDDs atribuídos | `telephone-unknown-area-code` |
| 5 | 11 dígitos: o terceiro é 7, 8 ou 9 | `telephone-invalid-mobile` |
| 6 | 10 dígitos: o terceiro é 2 a 6 | `telephone-invalid-landline` |

O erro genérico `telephone-invalid` deixa de existir.

### 2b. Celular e fixo são especializações do `Telephone`, pelo tipo

Cada especialização tem a sua marca, e o tipo geral é a união delas:

```ts
type MobileTelephone = Brand<string, 'MobileTelephone'>;
type LandlineTelephone = Brand<string, 'LandlineTelephone'>;
type Telephone = Brand<string, 'MobileTelephone' | 'LandlineTelephone'>;
```

A interseção (`Telephone & Brand<string, 'Mobile'>`) não serve: o `Brand` usa uma chave só, e a marca resultante seria `'Telephone' & 'Mobile'`, ou seja `never`, tornando o fixo atribuível ao celular.

- Quem aceita qualquer telefone pede `Telephone`, e um `MobileTelephone` entra sem conversão (substituição de Liskov pelo sistema de tipos).
- Quem exige celular pede `MobileTelephone`: a chave Pix `phone`. Passar um fixo vira erro de `typecheck`, não recusa da VAN.
- O VO expõe o predicado `isMobile(t): t is MobileTelephone` (e o simétrico para fixo). É o padrão Specification de Evans, um predicado sobre o valor, escrito como _type guard_.
- O valor em runtime continua a string nacional: `equals`, persistência e mapper não mudam.

O tipo de um telefone é consequência das invariantes 5 e 6, e não muda depois do `parse`: não há comportamento que varie entre celular e fixo, só a classificação do valor.

### 3. O contrato de objeto de valor

`src/shared/primitives/value-object-contract.ts` declara `ValueObjectContract<T, E, Raw>`, um tipo com as operações que todo VO do kernel oferece: `parse` (smart constructor que devolve `Result`) e `equals`. É um tipo, sem existência em runtime, então não se instancia.

A conformidade é verificada pelo compilador, aplicando `satisfies` ao namespace do módulo:

```ts
import * as Telephone from '#src/shared/kernel/telephone.ts';
Telephone satisfies ValueObjectContract<Telephone.Telephone, Telephone.TelephoneError>;
```

Se o módulo perde o `parse` ou muda a assinatura, o `typecheck` reprova. O VO continua sendo um módulo com funções soltas: o contrato formaliza a convenção existente e não cria um segundo estilo.

O impedimento de fabricar o valor fora do smart constructor já existe e não muda: o brand, com o cast restrito ao arquivo que declara o tipo por `tests/cleanup/brand-cast-ownership.test.ts`.

O contrato nasce com o `Telephone`. Aplicá-lo aos VOs que já existem no kernel fica fora deste ADR: o `Money`, por exemplo, não tem `parse`, e adequá-lo é decisão própria.

### 4. Ordem de adoção, um commit por passo, testes antes da implementação

1. Contrato em `primitives/` e `Telephone` no kernel, com testes. O `auth` passa a consumi-lo, sem mudança de comportamento.
2. Invariantes da norma e códigos de erro por guarda (2a), especializações `MobileTelephone` e `LandlineTelephone` (2b) e saídas E.164 e "é celular?". O `auth` passa a devolver os códigos novos.
3. A chave Pix `phone` passa pelo VO: o cadastro valida e o emissor grava em E.164 (detalhe em 4a).
4. `partners` (financiador, perfil de usuário, colaborador) e `contracts` passam a usar o VO, depois do levantamento do dado gravado (consequência abaixo).

### 4a. O passo 3: a chave Pix no G101

O retorno da VAN trouxe a ocorrência `PM` (chave de pagamento inválida) só em Pix com chave de telefone celular. O Manual de Procedimentos Multipag Bradesco — Pix (versão 6, jul/2023, a edição disponível localmente) fixa a posição do G101 (128-226, 99 posições Alfa) e não define o formato interno da chave; a régua é a do DICT.

- **Telefone:** `pixKeyForTransmission` (`financial/domain/payout/pix-key.ts`) converte a chave `phone` para E.164 pelo `Telephone`. O pré-voo (`checkPayoutReadiness`) recusa como `malformed` a chave de telefone que não é celular válido, antes de o NSA ser consumido.
- **Caixa:** a chave sai como foi cadastrada. A `alpha()`, que punha toda a chave em maiúsculas, deixa de ser aplicada ao G101; o arquivo aprovado pelo banco (Inquiry-0037) traz a chave aleatória em minúsculas. Validar o formato da chave aleatória e do e-mail é da entrada, não do emissor. O inspetor deixa de acusar minúscula só no G101 do Segmento B Pix (G100 de `01` a `04`).
- **Caractere fora do ASCII imprimível:** sem a transliteração da `alpha()`, a chave com esse caractere é recusada no pré-voo e no emissor, em vez de virar branco em silêncio.
- **Cadastro:** `createPixKey` (`partners`) exige celular válido na chave `phone` e grava em E.164. Também recusa a chave com caractere fora do ASCII imprimível ou com mais de 99 caracteres, para recusar o mesmo que o pré-voo. A reidratação do banco usa `rehydratePixKey`, sem a régua de entrada, para que a chave gravada antes desta mudança continue carregando; o pré-voo é quem a barra antes da VAN.
- **Correção da chave gravada:** decidido em reunião em 2026-12-11. A chave fica no próprio campo de chave Pix, sem campo separado nem conversão em lote, e quem corrige é o usuário, no cadastro. O detalhe de fornecedor, financiador, ato e colaborador devolve `pixKey.needsCorrection`, que é `true` quando o cadastro recusaria a chave gravada (`pixKeyNeedsCorrection`). O web-app usa esse campo para avisar o usuário e levá-lo à edição.

## Consequências

### Positivas

- Uma regra de telefone para o sistema inteiro. Telefone malformado passa a ser recusado na entrada, em vez de descoberto no retorno do banco.
- A chave Pix de telefone chega à VAN no formato que o DICT conhece.
- Todo VO novo do kernel passa a ter forma verificada pelo compilador, não por revisão.

### Negativas

- **Muda o contrato da API.** `partners` e `contracts` hoje aceitam qualquer texto; depois do passo 4, telefone malformado vira erro. O web-app precisa estar pronto antes.
- **Há dado gravado fora do padrão**, e uma parte não tem conversão (texto livre num campo de telefone). O passo 4 exige levantar o volume e decidir o destino de cada caso antes de ligar a validação. A conversão é migration de dado gerada pelo fluxo do repositório, nunca escrita à mão.
- As colunas têm tamanhos diferentes (13, 30, 32). Com o VO, o tamanho passa a ser um só, e alinhar as colunas é migration de schema no passo 4.
- **O passo 3 muda a API do `partners` e o que o pré-voo aprova.** Chave Pix `phone` que não é celular válido passa a ser recusada no cadastro (`invalid-pix-key`), e o título Pix com essa chave já gravada passa a sair do pré-voo como incompleto, com a chave `malformed`.
- **O passo 2 muda o comportamento do `auth`.** Fixo começando com 0, 1, 7, 8 ou 9 passa a ser recusado. Celular começando com 7 ou 8 passa a ser aceito. O status HTTP continua 422, mas o código de erro devolvido muda de `telephone-invalid` para o da guarda violada, e o web-app precisa conhecer os novos. O telefone já gravado continua carregando: o mapper do `auth` usa `Telephone.rehydrate`, que aceita também o que a régua anterior aceitava (só dígitos, 10 ou 11, DDD a partir de 11, celular começando com 9). A régua nova vale só para o que entra.

### Neutras

- No passo 1, o `auth` muda o import e mais nada: o valor gravado continua o número nacional.
- Telefone internacional (fora do `+55`) continua sem suporte, como hoje no `auth`.

## Alternativas Consideradas

### A. Normalizar só no emissor do CNAB

Converter a chave para E.164 dentro de `segmentBPix`. Corrige o sintoma da VAN com o menor diff. Rejeitada: o dado ruim continua sendo aceito e gravado, a regra fica num adapter e as outras quatro portas de entrada seguem sem regra.

### B. Um VO de telefone por módulo

Cada módulo declara o seu. Rejeitada pelo mesmo motivo do [ADR-0044](./0044-cnpj-alphanumeric-kernel.md) para o CNPJ: duplica a regra e deixa os BCs divergirem, que é exatamente o estado atual.

### C. Contrato como objeto literal (`const Telephone = { parse, equals } satisfies …`)

Dá a mesma garantia de compilação e a mesma leitura (`Telephone.parse`). Rejeitada por criar um segundo padrão de VO ao lado de `Cpf`, `Cnpj` e `Money`, que são módulos.

### D. `abstract class` como contrato

É o recurso de TypeScript que literalmente não se instancia, com atributos e construtor. Rejeitada: `class` é proibida no domínio (barrada por `tests/cleanup/lint-gaps.test.ts`) e traria herança onde o projeto usa composição de funções.

### E. Celular e fixo por herança, Strategy ou State

Hierarquia de classes, ou uma estratégia de validação por tipo. Rejeitada: `class` é proibida no domínio. Strategy e State existem para variar algoritmo ou comportamento, e State pressupõe transição entre estados (Shvets, _Mergulho nos Padrões de Projeto_, "Strategy" e "State"). Celular e fixo não se comportam de modo diferente, e um nunca vira o outro. Subclasse que só classifica é o caso que Fowler manda remover (_Refactoring_, 2ª ed., cap. 12, "Remove Subclass").

### F. Faixas por DDD num arquivo de configuração

Um YAML ou JSON, trocado no deploy, com a faixa de cada DDD. Rejeitada: a validade de um VO passaria a depender do ambiente. O mesmo número seria válido num e inválido noutro, e um telefone gravado deixaria de reidratar depois de um deploy. Ler arquivo também tira o kernel da pureza: exigiria porta, adapter e injeção da configuração em todo `parse`, uma variação que não existe, porque a norma é nacional. Se um dia for preciso regra por DDD, ela entra como constante versionada em código, como a lista de DDDs.

### G. União de objetos (`{ kind: 'mobile', digits }`)

Dá a mesma distinção no tipo. Rejeitada: muda a forma gravada e o `equals` sem ganho sobre a marca por especialização.

## Quando Re-avaliar

- Se a Anatel alterar os Arts. 11, 12 ou 15 da Resolução nº 749/2022.
- Se algum fluxo passar a exigir telefone internacional.
- Se o DICT mudar o formato da chave de telefone (Manual Operacional, Seção 1).
- Se a P.O. decidir que o dado gravado sem conversão deve ser preservado como texto livre, o que exigiria um campo separado e mudaria o passo 4.

## Referências

- Banco Central do Brasil, _Manual Operacional do DICT_, versão 8.5, Seção 1 "Chaves Pix", p. 4.
- ITU-T, Recomendação E.164.
- Anatel, [Resolução nº 749, de 15 de março de 2022](https://informacoes.anatel.gov.br/legislacao/resolucoes/2022/1641-resolucao-749), Regulamento de Numeração dos Serviços de Telecomunicações, Arts. 10, 11, 12 e 15 (texto consultado em 2026-12-10).
- Eric Evans, _Domain-Driven Design_, cap. 9, "Specification".
- Martin Fowler, _Refactoring_, 2ª ed., cap. 12, "Remove Subclass".
- [ADR-0006](./0006-modular-monolith-core-api.md) — kernel compartilhado e fronteira entre módulos.
- [ADR-0031](./0031-partners-registry-module.md) §4 — VO promovido ao kernel como fonte cross-BC.
- [ADR-0044](./0044-cnpj-alphanumeric-kernel.md) — precedente da forma desta decisão.
- [Inquiry-0037](../../inquiries/0037-laudo-multipag-pix-e-validador-cego.md) — laudo do banco para o Pix; o arquivo aprovado traz a chave aleatória em minúsculas.
- Issues [#801](https://github.com/ERP-Bem-Comum/core-api/issues/801) e [#987](https://github.com/ERP-Bem-Comum/core-api/issues/987) — a lacuna de formato da chave Pix, fechadas como não planejadas em 2026-10-21.
