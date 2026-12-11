# language: pt
#
# Objeto de valor Telephone — src/shared/kernel/telephone.ts
# Teste: tests/shared/kernel/telephone.test.ts — os pendentes são it.todo numerados na ordem de
# implementação, cada um no describe da Regra que implementa; antes do merge, nenhum todo fica.
#
# Convenções deste arquivo
#   - Cada "Regra" é uma característica do objeto de valor; o describe do teste repete o título dela.
#   - Cada linha de tabela é um teste: um limite ou o vizinho de um limite.
#   - Célula de tabela é literal e perde os espaços das pontas; entrada com espaço nas pontas
#     ou só de espaços vai em cenário nomeado, com o texto entre aspas no passo.
#   - Pergunta sem resposta não vira cenário: fica na seção "Perguntas" no fim.
#
# Fontes
#   [DICT]   Bacen, Manual Operacional do DICT v8.5, Seção 1, p. 4 — chave de celular em E.164.
#   [E164]   ITU-T E.164 — "+" seguido do código do país.
#   [RN]     Anatel, Resolução nº 749/2022 (Regulamento de Numeração):
#            Art. 15, I — Código Nacional (DDD) de 2 dígitos;
#            Art. 11 — fixo: 8 dígitos depois do DDD, o primeiro de 2 a 6;
#            Art. 12 — celular: 9 dígitos depois do DDD, o primeiro 7, 8 ou 9.
#   [CN]     Anatel, Códigos Nacionais — os 67 DDDs:
#            11–19 · 21 22 24 27 28 · 31–35 37 38 · 41–49 · 51 53 54 55 ·
#            61–69 · 71 73 74 75 77 79 · 81–89 · 91–99
#
# Ordem das guardas (a primeira que falha decide o erro)
#   0 caractere              telephone-invalid-character
#   1 sobra dígito           telephone-empty
#   2 código do país         telephone-unsupported-country-code
#   3 comprimento 10 ou 11   telephone-invalid-length
#   4 DDD existe             telephone-unknown-area-code
#   5 celular começa 7 a 9   telephone-invalid-mobile
#   6 fixo começa 2 a 6      telephone-invalid-landline

Funcionalidade: Telefone brasileiro como objeto de valor
  Para que todo telefone do sistema seja um número brasileiro real e comparável
  Como kernel compartilhado
  Quero que Telephone só exista pelo parse, sempre na forma canônica de dígitos nacionais

  Regra: Forma canônica — dígitos nacionais, sem máscara, sem espaço e sem código do país

    Esquema do Cenário: Entrada aceita vira o valor canônico
      Quando faço o parse de "<entrada>"
      Então o valor é "<valor>"

      Exemplos: máscaras
        | entrada         | valor       |
        | 85999998888     | 85999998888 |
        | (85) 99999-8888 | 85999998888 |
        | 85.99999.8888   | 85999998888 |
        | (85) 3333-4444  | 8533334444  |

      Exemplos: primeiro dígito depois do DDD, nos limites de cada faixa [RN]
        | entrada         | valor       |
        | (85) 79999-8888 | 85799998888 |
        | (85) 89999-8888 | 85899998888 |
        | (85) 2333-4444  | 8523334444  |
        | (85) 6333-4444  | 8563334444  |

      Exemplos: código do país 55 [E164] [RN]
        | entrada             | valor       |
        | +55 (85) 99999-8888 | 85999998888 |
        | +5585999998888      | 85999998888 |
        | 5585999998888       | 85999998888 |
        | 558533334444        | 8533334444  |

      Exemplos: 55 como DDD, sem código do país
        | entrada         | valor       |
        | (55) 99999-8888 | 55999998888 |
        | (55) 3333-4444  | 5533334444  |

    Cenário: Espaços nas pontas não fazem parte do valor
      Quando faço o parse de "  (85) 99999-8888  "
      Então o valor é "85999998888"

    Cenário: Tab e quebra de linha nas pontas contam como espaço
      Quando faço o parse de "\t(85) 99999-8888\n"
      Então o valor é "85999998888"
      # No meio do número, tab e quebra de linha seguem recusados pela guarda 0.

  Regra: Recusa — cada guarda recusa com o próprio erro, no limite e no vizinho

    Esquema do Cenário: Entrada recusada
      Quando faço o parse de "<entrada>"
      Então o parse falha com "<erro>"

      Exemplos: guarda 0 — só dígitos, espaço, ( ) - . e "+" como primeiro caractere
        | entrada              | erro                        |
        | 85abc99999888        | telephone-invalid-character |
        | contato@exemplo.com  | telephone-invalid-character |
        | ８５９９９９９８８８８    | telephone-invalid-character |
        | 85+999998888         | telephone-invalid-character |
        | 85 99999-8888 ramal2 | telephone-invalid-character |

      Exemplos: guarda 1 — sobra pelo menos um dígito
        | entrada | erro            |
        | ( ) -   | telephone-empty |
        | +       | telephone-empty |

      Exemplos: guarda 2 — "+" exige o código do país 55
        | entrada          | erro                               |
        | +44 20 7946 0958 | telephone-unsupported-country-code |
        | +1 2025550123    | telephone-unsupported-country-code |

      Exemplos: guarda 3 — 10 ou 11 dígitos nacionais
        | entrada          | erro                     |
        | 999998888        | telephone-invalid-length |
        | 859999988887     | telephone-invalid-length |
        | +55 99999-8888   | telephone-invalid-length |
        | 55859999988887   | telephone-invalid-length |

      Exemplos: guarda 4 — DDD entre os 67 [CN]
        | entrada     | erro                        |
        | 1099998888  | telephone-unknown-area-code |
        | 20999998888 | telephone-unknown-area-code |

      Exemplos: guarda 5 — celular de 11 dígitos começa com 7, 8 ou 9 depois do DDD [RN]
        | entrada     | erro                     |
        | 85699998888 | telephone-invalid-mobile |
        | 85199998888 | telephone-invalid-mobile |

      Exemplos: guarda 6 — fixo de 10 dígitos começa com 2 a 6 depois do DDD [RN]
        | entrada    | erro                       |
        | 8513334444 | telephone-invalid-landline |
        | 8573334444 | telephone-invalid-landline |
        | 8593334444 | telephone-invalid-landline |

    Cenário: Entrada vazia
      Quando faço o parse de ""
      Então o parse falha com "telephone-empty"

    Cenário: Entrada só com espaços
      Quando faço o parse de "   "
      Então o parse falha com "telephone-empty"

    Esquema do Cenário: Com duas guardas violadas, vence a primeira da ordem
      Quando faço o parse de "<entrada>"
      Então o parse falha com "<erro>"

      Exemplos:
        | entrada     | erro                        | violadas |
        | +44 abc     | telephone-invalid-character | 0 e 2    |
        | 20699998888 | telephone-unknown-area-code | 4 e 5    |
        | 1093334444  | telephone-unknown-area-code | 4 e 6    |

    Cenário: O parse nunca lança exceção
      Quando faço o parse de qualquer entrada da Regra "Recusa"
      Então recebo um Result de erro, sem exceção

  Regra: DDD — os aceitos são exatamente os 67 códigos nacionais [CN]

    Cenário: Varredura de 00 a 99
      Quando faço o parse de um celular válido com cada DDD de 00 a 99
      Então são aceitos exatamente os 67 DDDs da lista do cabeçalho
      E todos os outros falham com "telephone-unknown-area-code"

  Regra: Igualdade por valor

    Esquema do Cenário: Comparação de dois telefones construídos separadamente
      Dado o Telephone do parse de "<a>"
      E o Telephone do parse de "<b>"
      Então equals devolve <iguais>

      Exemplos:
        | a                 | b               | iguais |
        | (85) 99999-8888   | 85 99999 8888   | true   |
        | +55 85 99999-8888 | (85) 99999-8888 | true   |
        | 85999998888       | 85999998887     | false  |
        | 8533334444        | 85933334444     | false  |

  Regra: Idempotência — o parse da própria saída devolve o mesmo telefone

    Esquema do Cenário: Parse do valor canônico
      Dado o Telephone do parse de "<entrada>"
      Quando faço o parse do valor dele
      Então o valor é idêntico

      Exemplos:
        | entrada             |
        | (85) 3333-4444      |
        | +55 (85) 99999-8888 |

    Esquema do Cenário: Parse do toE164
      Dado o Telephone do parse de "<entrada>"
      Quando faço o parse do toE164 dele
      Então equals com o original devolve true

      Exemplos:
        | entrada     |
        | 85999998888 |
        | 8533334444  |
        | 55999998888 |

  Regra: Especialização — todo Telephone é exatamente um celular ou um fixo [RN]

    Esquema do Cenário: O comprimento decide a especialização
      Dado o Telephone do parse de "<entrada>"
      Então isMobile é <celular>
      E isLandline é <fixo>

      Exemplos:
        | entrada         | celular | fixo  |
        | (85) 99999-8888 | true    | false |
        | (85) 79999-8888 | true    | false |
        | (85) 3333-4444  | false   | true  |
        | (85) 6333-4444  | false   | true  |

    Cenário: Celular é um Telephone, e um Telephone só é celular depois do predicado
      Então MobileTelephone é atribuível a Telephone
      E Telephone não é atribuível a MobileTelephone
      E depois de isMobile devolver true, o mesmo valor é MobileTelephone
      # Provado em compilação pelo teste de tipo; o mesmo vale para LandlineTelephone e isLandline.

    Cenário: Celular e fixo não se confundem
      Então LandlineTelephone não é atribuível a MobileTelephone
      E MobileTelephone não é atribuível a LandlineTelephone
      # É o que impede um fixo de chegar à chave Pix, que pede MobileTelephone [DICT].

  Regra: Getters — derivados do valor canônico [DICT] [E164]

    Esquema do Cenário: Valores derivados
      Dado o Telephone do parse de "<entrada>"
      Então toE164 é "<e164>"
      E areaCode é "<ddd>"

      Exemplos:
        | entrada         | e164           | ddd |
        | (85) 99999-8888 | +5585999998888 | 85  |
        | (85) 3333-4444  | +558533334444  | 85  |
        | (11) 91234-5678 | +5511912345678 | 11  |

  Regra: Superfície e contrato

    Cenário: O módulo expõe exatamente estas operações
      Então as chaves de runtime do módulo são "areaCode, equals, isLandline, isMobile, parse, toE164"

    Cenário: O módulo satisfaz o contrato de objeto de valor
      Então o namespace do módulo satisfaz ValueObjectContract<Telephone, TelephoneError>

    Cenário: Telephone não nasce fora do parse
      Então uma string crua não é atribuível a Telephone
      # Provado em compilação pelo teste de tipo e por tests/cleanup/brand-cast-ownership.test.ts.

# Perguntas (sem resposta, portanto sem cenário)
#
#   Nenhuma em aberto.
#
# Respondidas
#   P1. Fixo começa com 2 a 6 e celular com 7, 8 ou 9 depois do DDD [RN]: viraram as guardas 5 e 6.
#   P2. Tab e quebra de linha nas pontas (dado colado de planilha) contam como espaço: viraram o
#       cenário "Tab e quebra de linha nas pontas contam como espaço".
#
# Fora de escopo, de propósito
#   - Imutabilidade: o valor é uma string primitiva; o tipo já garante, e o módulo não tem mutador.
#   - Telefone internacional: o "+" com outro código de país é recusado (guarda 2).
