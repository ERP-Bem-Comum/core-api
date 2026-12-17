# language: pt
#
# Gravação do documento fiscal — src/modules/financial/domain/document/repository.ts (port) e
#   src/modules/financial/adapters/persistence/repos/document-repository.{in-memory,drizzle}.ts
# Testes
#   contrato, em memória e no MySQL  tests/modules/financial/adapters/persistence/
#                                    document-repository.suite.ts
#   datas gravadas, só no MySQL      .../document-repository.drizzle-mysql.test.ts
#   datas já perdidas (migration)    .../document-identity-backfill.drizzle-mysql.test.ts
#
# "Criar" e "atualizar" são operações separadas do port (ADR-0079): quem sabe se o documento é novo é o
# caso de uso. A conclusão do rascunho falhou no MySQL porque pedia para atualizar e, por um parâmetro
# esquecido, criava.

Funcionalidade: Gravação do documento fiscal
  O documento é o mesmo do rascunho ao pagamento, e nasce uma vez só.

  Regra: Criar e atualizar são operações diferentes

    Cenário: criar um documento que já existe
      Dado um documento Aberto já gravado
      Quando um rascunho é criado com o mesmo id
      Então a criação é recusada por "documento já existe"
      E o documento gravado continua Aberto

    Cenário: atualizar um documento que não existe
      Dado que nenhum documento foi gravado com o id
      Quando ele é atualizado
      Então a atualização é recusada
      E nenhum documento é criado

  Regra: A data de criação é a do dia em que o documento nasceu

    Cenário: salvar de novo não muda a data de criação
      Dado um rascunho criado em 01/03/2026
      Quando ele é salvo de novo e depois concluído
      Então a data de criação continua 01/03/2026

    Cenário: o título que continua existindo mantém a data de criação
      Dado um documento Aberto com retenção de ISS, criado em 01/03/2026
      Quando uma retenção de IRRF é acrescentada
      Então o título principal e o de ISS continuam criados em 01/03/2026

  Regra: As datas perdidas pelas versões anteriores voltam a ser as da trilha

    Cenário: a data gravada é posterior ao primeiro registro da trilha
      Dado um documento com data de criação posterior ao primeiro registro da trilha
      Quando a migration roda
      Então a data de criação passa a ser a do primeiro registro

    Cenário: cada título volta à data do próprio primeiro registro
      Dado um documento criado em 01/03/2026 com o título principal
      E um título de retenção acrescentado em 10/05/2026
      E que os dois títulos têm data de criação posterior
      Quando a migration roda
      Então o principal volta a 01/03/2026 e o de retenção a 10/05/2026

    Esquema do Cenário: sem data melhor na trilha, nada muda
      Dado um documento <situação>
      Quando a migration roda
      Então a data de criação continua a mesma

      Exemplos:
        | situação                                              |
        | sem trilha                                            |
        | com data de criação anterior ao primeiro registro     |

    Cenário: a nota em disputa fica com quem nasceu primeiro
      Dado dois documentos lançados da mesma nota, sem reserva
      E que o mais antigo foi salvo por último
      Quando a migration roda
      Então a nota fica com o mais antigo
