---
paths:
  - 'src/modules/financial/adapters/cnab/**/*.ts'
  - 'tests/modules/financial/adapters/cnab/**/*.ts'
verify:
  - claim: 'a instrução 09 (pagamento retido) é constante do emissor, não parâmetro'
    root: 'src/modules/financial/adapters/cnab'
    pattern: "MOVEMENT_INSTRUCTION_BLOCKED = '09'"
    expect:
      - 'src/modules/financial/adapters/cnab/multipag-segments.ts'
  - claim: 'a câmara tem valor explícito para fora das formas de TED — não há default'
    root: 'src/modules/financial/adapters/cnab'
    pattern: "CLEARING_NONE = '000'"
    expect:
      - 'src/modules/financial/adapters/cnab/batch-profile.ts'
  - claim: 'o port do tradutor ainda NÃO modela endereço do favorecido (#858) — corrigir aqui obriga a atualizar esta rule'
    root: 'src/modules/financial/application/ports'
    pattern: 'street'
    expect: []
  - claim: 'o inspetor JÁ acusa não-ASCII — e acusa DEPOIS do NSA consumido, por isso normalizar é de alpha()'
    root: 'src/modules/financial/adapters/cnab'
    pattern: "'non-ascii-character'"
    expect:
      - 'src/modules/financial/adapters/cnab/remittance-inspector.ts'
  - claim: 'a transliteração para ASCII vive só na primitiva — uma segunda cópia no montador é o drift (#862)'
    root: 'src/modules/financial/adapters/cnab'
    pattern: 'TRANSLITERATIONS'
    expect:
      - 'src/modules/financial/adapters/cnab/positional.ts'
---

Emissor e parser do CNAB 240 Multipag Bradesco. É **ACL** ([ADR-0006](../../handbook/architecture/adr/0006-modular-monolith-core-api.md)): recebe dado resolvido, não conhece agregado nem repositório. A norma do banco vive na skill [`cnab240-bradesco`](../skills/cnab240-bradesco/SKILL.md) e o procedimento no agente [homônimo](../agents/cnab240-bradesco.md) — nada dos dois se repete aqui.

**A fonte é o PDF do layout, e a edição importa.** O PDF fica em `handbook/guidelines/` (gitignored, leitura local autorizada). Localize a página por [`00-indice-campos.md`](../skills/cnab240-bradesco/referencias/00-indice-campos.md), derivado do próprio PDF por `pnpm run cnab:index`. Citação de página vinda de outra edição não converte por fórmula: o deslocamento varia por seção.

- **Como o banco responde está na [#804](https://github.com/ERP-Bem-Comum/core-api/issues/804)**, o laudo literal do Validador Universal. Nem o PDF nem o código contam o que o validador de fato recusa, e **o validador vence os dois**. Antes de supor o que o banco aceita, leia a #804; depois de submeter um arquivo, **capture a mensagem** — sem ela, o próximo diagnóstico vira inferência.

- **Código do Bacen não se cita de memória: consulte, e leia a vigência.** Finalidade da TED (`P011`), moeda, país, canal e meio de pagamento são domínio do SPB, não do Multipag. A consulta é `bun .claude/skills/cnab240-bradesco/dominios/dominio.ts <tipo> <dominio>` (exige Bun; modos e proveniência na skill). Parte dos domínios está desativada, e um código extinto produz arquivo bem formado que o banco recusa sem que o `remittance-inspector.ts` perceba, porque não é defeito de forma. Só `vig: "vigente"` vai num arquivo, e nada dessa tabela é posição do manual Bradesco.

- **Parâmetro opcional é o defeito, não a solução.** Forma de lançamento, câmara, `yourNumber` e finalidade da TED saíram de parâmetro para derivados do conteúdo (#711, #751, #752, #813): com formas mistas, um parâmetro de entrada vira uma afirmação que o conteúdo do arquivo pode contradizer. Antes de aceitar campo novo na borda, pergunte de onde o chamador tiraria o valor; se for "do que ele já passou", o campo é derivado.

  O caso aberto é pior: o endereço opcional do favorecido em `multipag-segments.ts` produz **silêncio**. O port não modela endereço, ninguém tem o que passar, e o branco sai em toda remessa ([#858](https://github.com/ERP-Bem-Comum/core-api/issues/858)).

- **`09` na instrução e `000` na câmara são decisões, não descuidos.** A instrução (`016-017`) fixa pagamento retido para liberação master no Net Empresa — quem monta a remessa não é quem autoriza o pagamento —, e vale para Segmento A e J. A câmara sai `000` fora das formas de TED, porque um default só acerta uma modalidade e a que ele erra o banco recusa. Reverter qualquer uma reabre porta fechada.

- **Não conte caracteres dentro de corrida homogênea para afirmar deslocamento.** Um bloco de zeros ou brancos não tem marco, e contar posição dentro dele produz laudo confiante e falso. A testemunha honesta é a borda: onde a classe de caractere muda, e o que o layout diz que muda ali. Toda afirmação de deslocamento cita as duas.

- **`remittance-inspector.ts` valida forma.** Cobre comprimento, sequência, par A+B, totalizadores, ASCII e caixa alta, acumulando todos os defeitos numa passada. Fora do alcance dele: campo Alfa preenchido com zeros, DV de CPF/CNPJ e o endereço do Segmento B (#858). "Zero defeitos" no inspetor significa "o banco não recusa por forma", nunca "o pagamento está correto".

  **A checagem de ASCII acende tarde.** `generate-remittance.ts` consome o NSA sob lock antes de montar o arquivo, e o número não volta por desenho. Um caractere não-ASCII do cadastro vira `cnab-malformed-file` com NSA já queimado. Por isso normalizar é de `alpha()`, na entrada; o inspetor é a rede contra regressão. O invariante é **todo caractere fora de `\x20-\x7E`** — `normalize('NFD')` não decompõe caracteres sem decomposição canônica como `º ª – ½` ([#862](https://github.com/ERP-Bem-Comum/core-api/issues/862)).

- **A receita dos arquivos que o banco aceitou está na [inquiry-0033](../../handbook/inquiries/0033-cnab-multipag-bisseccao-validador.md)**, uma variável por submissão. O que ela prova e o layout não diz:

  | Posição | TED (`41`) | Crédito em conta (`01`) |
  | :--- | :--- | :--- |
  | `220-224` `P011` | finalidade obrigatória | **brancos** — zeros é recusa |
  | `225-226` `P013` | `CC` ou `PP`, obrigatório | **brancos** — preenchido é recusa |

  Em qualquer forma: `128-135` (`G044`) exige data válida, anterior ou posterior à de pagamento; `136-150` (`G042`) exige valor idêntico ao `120-134` do Segmento A pareado; `218-219` aceita brancos e zeros, e só código do domínio DOC recusa; `105-119` e o trailer `042-059` saem zerados, contra o que `G058` e `G059 'AQ'` mandam. Endereço do favorecido (`033-127`) é aceito vazio; multi-lote com formas mistas é aceito. **Campo sem asterisco no layout e sem código G059 é território não mapeado, não território livre.**

- **O Validador Universal trava em dois casos, e travar esconde defeito:** CEP inexistente e crítica em lote não-primeiro. "Quebrou" nunca significa "arquivo válido". O relatório dele é prosa sem código G059 e repete a crítica por registro afetado: contar linhas não é contar defeitos, e a G059 não cobre tudo o que o validador cobra.

- **Gravar objeto no prefixo de saída da VAN é enfileirar pagamento** ([ADR-0060](../../handbook/architecture/adr/0060-van-transport-via-s3-bucket-supersedes-0008-relay.md)). O estado da transmissão está no [ADR-0075](../../handbook/architecture/adr/0075-van-transmission-exercised-supersedes-0061-pilot-pending.md); este repositório registra esse estado e não o mede. Quem transmite é o cliente, sobre título real, por decisão da P.O.: **nenhum agente aciona transmissão por iniciativa própria**, exista ou não homologação, porque o arquivo é dinheiro. Para o Pix, o laudo escrito do banco ([inquiry-0037](../../handbook/inquiries/0037-laudo-multipag-pix-e-validador-cego.md)) arbitra acima do validador.

- **Fixture de CNAB não recebe dado real de cadastro** — a regra está no `CLAUDE.md` (anti-padrão 9), e o convênio é barrado por `tests/cleanup/bank-fixture-masking.test.ts`.

Layout, domínios e a tabela G059: [`referencias/`](../skills/cnab240-bradesco/referencias/) da skill. Máquina de estados da remessa e elegibilidade do título: [`financial-module.md`](./financial-module.md) e [ADR-0065](../../handbook/architecture/adr/0065-remittance-responsibility-boundary-supersedes-0060-0061-transmitted.md). O transporte à VAN não vive neste repositório.
