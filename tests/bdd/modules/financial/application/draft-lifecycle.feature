# language: pt
#
# Ciclo de vida do rascunho — src/modules/financial/application/use-cases/
#   save-draft.ts (criar) · update-draft.ts (salvar de novo) · submit-draft.ts (concluir) ·
#   cancel-document.ts (excluir)
# Teste: tests/modules/financial/adapters/http/draft-lifecycle.suite.ts, pela porta HTTP, rodado sobre
#   o repositório em memória (draft-lifecycle.http.test.ts) e sobre o MySQL
#   (draft-lifecycle.drizzle-mysql.test.ts).
#
# Convenções deste arquivo
#   - Cada "Regra" é um describe do teste, com o mesmo título.
#   - [+] marca o que entrou depois do BDD original, por decisão do dono do produto.
#   - Pergunta sem resposta não vira cenário: fica na seção "Perguntas" no fim.
#
# Rotas (as três exigem a versão que o usuário abriu)
#   salvar de novo  PUT    /financial/documents/:id/draft   formulário inteiro; aceita de volta o GET
#   concluir        POST   /financial/documents/:id/submit  só a versão conclui como está gravado; com
#                                                           outro campo, vale o formulário inteiro
#   excluir         DELETE /financial/documents/:id
#   ler um arquivo  POST   /financial/documents/ingest      cria o rascunho; "duplicate" traz o aviso
#
# Como cada motivo de recusa chega ao front (nunca é preciso ler a mensagem)
#   nota já lançada      409  conflictReason "duplicate", com duplicateReason e existingDocumentId
#   alterado por outro   409  conflictReason "changed-by-other"
#   já concluído         409  conflictReason "already-submitted"
#   nunca foi rascunho   409  sem conflictReason: a tela abriu a rota errada, ninguém concluiu nada
#   excluído             404
#   dados incompletos    422  rejectionReason "incomplete", com missingFields
#   conta encerrada      422  rejectionReason "debit-account-closed"
#   conta inexistente    422  rejectionReason "debit-account-not-found"
#   versão não informada 400
#   falha do sistema     503

Funcionalidade: Ciclo de vida do rascunho
  Rascunho e lançamento são o mesmo documento em momentos diferentes.

  Regra: Reabrir devolve tudo o que foi salvo

    Cenário: nenhum campo se perde ao reabrir
      Dado um rascunho salvo com todos os campos preenchidos
      Quando eu o reabro
      Então todos os campos voltam como foram salvos
      # inclui descontos, juros, retenções e CBS/IBS

    Cenário: [+] salvar sem mudar nada não perde nada
      Dado um rascunho salvo com todos os campos preenchidos
      Quando eu o reabro e salvo exatamente o que recebi
      Então todos os campos continuam como foram salvos

  Regra: Salvar de novo atualiza o mesmo rascunho

    Cenário: continuar um rascunho
      Dado um rascunho da nota "1234" sem vencimento
      Quando eu informo o vencimento e salvo
      Então o mesmo rascunho passa a ter o vencimento
      E continua existindo um só rascunho dessa nota

    Cenário: apagar um campo
      Dado um rascunho com descrição
      Quando eu apago a descrição e salvo
      Então o rascunho fica sem descrição

    Cenário: nota já lançada não impede salvar
      Dado que a nota "1234" já foi lançada
      Quando eu salvo um rascunho da nota "1234"
      Então o rascunho é gravado
      # vale também para o rascunho criado pela leitura de um arquivo

    Cenário: [+] a conta-débito só é conferida ao concluir
      Dado um rascunho com uma conta-débito encerrada
      Quando eu salvo o rascunho
      Então o rascunho é gravado

  Regra: [+] Ler o arquivo de uma nota já lançada avisa, sem impedir

    Cenário: a nota do arquivo já foi lançada
      Dado que a nota "1234" já foi lançada
      Quando eu envio o arquivo da nota "1234"
      Então o rascunho é criado
      E sou avisado de que a nota já foi lançada
      E recebo qual é o documento existente

    Cenário: só existe um rascunho da nota do arquivo
      Dado que só existe um rascunho da nota "1234"
      Quando eu envio o arquivo da nota "1234"
      Então o rascunho é criado sem aviso

    Esquema do Cenário: sem como conferir, o rascunho é criado sem aviso
      Dado que a nota "1234" já foi lançada
      E que <situação>
      Quando eu envio o arquivo da nota "1234"
      Então o rascunho é criado sem aviso
      # a falta de aviso não prova que a nota é nova: quem recusa é a conclusão

      Exemplos:
        | situação                                          |
        | o fornecedor do arquivo não está cadastrado       |
        | a consulta aos documentos lançados está fora do ar |

  Regra: Concluir transforma o rascunho em documento Aberto

    Cenário: concluir com correções
      Dado um rascunho completo com valor de R$ 100,00
      Quando eu mudo o valor para R$ 150,00 e concluo
      Então o mesmo documento fica Aberto com valor de R$ 150,00
      E os títulos a pagar são gerados
      E nenhum rascunho dessa nota sobra

    Cenário: nenhum campo se perde ao concluir
      Dado um rascunho com todos os campos e um comprovante
      Quando eu o concluo
      Então o documento Aberto mantém todos os campos e o comprovante
      # inclui emissão, competência e conta-débito

    Cenário: [+] concluir sem conta-débito
      Dado um rascunho completo sem conta-débito
      Quando eu o concluo
      Então o documento fica Aberto

  Regra: Só o documento concluído ocupa a nota

    Cenário: rascunho de um colega não me impede
      Dado que só existe um rascunho da nota "1234"
      Quando eu lanço a nota "1234"
      Então o lançamento é aceito

    Cenário: dois rascunhos da mesma nota
      Dado que eu e um colega temos rascunhos da nota "1234"
      E o colega concluiu o dele
      Quando eu concluo o meu
      Então sou recusado por "nota já lançada"
      E recebo qual é o documento existente

    Esquema do Cenário: zeros à esquerda não diferenciam
      Dado que a nota "<número lançado>", série "<série lançada>", já foi lançada
      Quando eu concluo um rascunho da nota "<número>", série "<série>"
      Então sou recusado por "nota já lançada"

      Exemplos:
        | número lançado | série lançada | número | série |
        | 123            | 1             | 00123  | 1     |

      Exemplos: [+] a série segue a mesma regra do número
        | número lançado | série lançada | número | série |
        | 123            | 1             | 123    | 001   |

  Regra: Na recusa, nada é gravado

    Esquema do Cenário: concluir é recusado
      Dado um rascunho com valor de R$ 100,00
      E que <situação>
      Quando eu mudo o valor para R$ 150,00 e concluo
      Então sou recusado por "<motivo>"
      E o valor de R$ 150,00 não foi gravado
      E nenhum título foi gerado

      Exemplos:
        | situação                                | motivo                  |
        | a nota dele já foi lançada              | nota já lançada         |
        | falta o vencimento                      | dados incompletos       |
        | um colega o alterou depois que eu abri  | alterado por outro      |
        | um colega já o concluiu                 | já concluído            |
        | um colega o excluiu                     | excluído                |
        | o banco falha no meio da gravação       | falha do sistema        |

      Exemplos: [+] mesma verificação de conta-débito do lançamento direto
        | situação                                | motivo                  |
        | a conta-débito dele foi encerrada       | conta encerrada         |
        | a conta-débito dele não existe          | conta inexistente       |

    Cenário: [+] dados incompletos dizem quais campos faltam
      Dado um rascunho de DANFE sem vencimento, sem fornecedor e sem chave de acesso
      Quando eu o concluo
      Então sou recusado por "dados incompletos"
      E recebo que faltam o vencimento, o fornecedor e a chave de acesso

    Cenário: [+] alterado por outro vem antes de dados incompletos
      Dado que eu abri um rascunho
      E que um colega o alterou
      Quando eu o concluo sem o vencimento
      Então sou recusado por "alterado por outro"

    Esquema do Cenário: salvar é recusado
      Dado que eu abri um rascunho
      E que um colega <ação>
      Quando eu salvo as minhas alterações
      Então sou recusado por "<motivo>"
      E o que o colega fez é mantido

      Exemplos:
        | ação        | motivo             |
        | o alterou   | alterado por outro |
        | o concluiu  | já concluído       |
        | o excluiu   | excluído           |

    Esquema do Cenário: [+] excluir é recusado
      Dado que eu abri um rascunho
      E que um colega <ação>
      Quando eu excluo o rascunho
      Então sou recusado por "<motivo>"
      E o que o colega fez é mantido

      Exemplos:
        | ação        | motivo             |
        | o alterou   | alterado por outro |
        | o concluiu  | já concluído       |
        | o excluiu   | excluído           |

    Cenário: dois cliques em Concluir
      Dado um rascunho completo
      Quando a conclusão chega duas vezes ao mesmo tempo
      Então só uma é aceita
      E os títulos são gerados uma única vez

    Esquema do Cenário: [+] mexer no rascunho sem dizer a versão que abri
      Dado um rascunho completo
      Quando eu tento <ação> sem informar a versão
      Então sou recusado por "versão não informada"
      E o rascunho continua como estava

      Exemplos:
        | ação                    |
        | salvar                  |
        | concluir                |
        | concluir, sem corpo     |
        | excluir                 |

    Esquema do Cenário: [+] tratar como rascunho um documento que nunca foi rascunho
      Dado um documento lançado direto
      Quando eu tento <ação> o documento
      Então sou recusado por "nunca foi rascunho"
      E não me dizem que um rascunho foi concluído
      E o documento continua como estava

      Exemplos:
        | ação     |
        | salvar   |
        | concluir |

# Perguntas (sem resposta, portanto sem cenário)
#
#   Nenhuma em aberto.
#
# Respondidas
#   P1. Salvar de novo recebe o formulário inteiro com a versão: campo ausente ou nulo fica vazio.
#   P2. Conta-débito encerrada ou inexistente recusa a conclusão com a mesma verificação do
#       lançamento direto; salvar o rascunho não confere a conta.
#   P3. Zeros à esquerda são ignorados no número e na série.
#   P4. Rascunho concluído antes de a versão da conclusão ser gravada não existe: até então concluir
#       no MySQL falhava sempre, com a criação repetida do mesmo id. Por isso nenhum dado é corrigido.
