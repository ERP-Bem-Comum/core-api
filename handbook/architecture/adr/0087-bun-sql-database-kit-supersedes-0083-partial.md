[← Voltar para ADRs](./README.md)

# ADR-0087: `Bun.SQL` com kit próprio no lugar de Drizzle e `mysql2` — supersedes ADR-0083 §4 (parcial)

- **Status:** Proposed
- **Date:** 2026-12-29
- **Deciders:** Gabriel Aderaldo
- **Supersedes (quando aceito):** [ADR-0083](./0083-bun-mvp-swift-final-route-by-route.md) só na §4, no trecho que mantém Drizzle e `mysql2`; [ADR-0013](./0013-mysql-database-engine.md) só na escolha de driver, ORM e ferramenta de migration; [ADR-0020](./0020-mysql-only-supersedes-dual-dialect.md) só em "1 adapter Drizzle". MySQL 8.4 continua sendo o único banco, e a lista de recursos SQL do ADR-0020 continua valendo.
- **Relacionado:** [ADR-0084](./0084-bun-runtime-supersedes-0002.md) §5 (a troca de biblioteca exige este ADR) · [ADR-0015](./0015-mysql-outbox-pattern.md) e [ADR-0064](./0064-outbox-fanout-per-consumer-progress.md) (outbox) · [ADR-0011](./0011-supply-chain-hardening.md)

---

## Contexto

O ADR-0083 §4 manteve Drizzle e `mysql2` porque a versão em Bun é transitória. O dono do repositório reviu esse ponto: o que for construído aqui será validado em produção e servirá de base para o desenho da versão em Swift.

O Bun traz um cliente MySQL embutido, o `Bun.SQL`. Ele cobriu as consultas, transações e regras de banco testadas, mas vários comportamentos mudam **sem dar erro**. Usá-lo direto nos repositórios espalharia esses cuidados pelos 104 arquivos de `src/` que hoje citam `drizzle-orm` ou `mysql2`.

Um protótipo, o `database-kit`, reúne esses cuidados num lugar só. Ele foi comparado com o Drizzle em 2026-12-29, com Bun 1.5.0 e MySQL 8.4.9 na mesma máquina.

### O que foi medido

| Medida | Kit | Hoje (Drizzle + `mysql2`) |
| --- | --- | --- |
| 500 pedidos simultâneos, 10 conexões | cerca de 20 mil/s, p99 de 49 ms | cerca de 9 mil/s, p99 de 100 ms |
| Pico de memória na mesma carga | 60 MB | 131 MB |
| Uma consulta por vez | empate | empate |
| Entrega do outbox por evento, sem atraso de rede | 0,23 ms | 0,40 ms |
| Entrega do outbox por evento, 1 ms por sentido | 2,0 ms | 4,3 ms |
| Entrega do outbox por evento, 3 ms por sentido | 5,8 ms | 11,6 ms |

Cliente e servidor dividiam a máquina: os números servem para comparar, não para prever produção. A entrega do outbox foi medida com um consumidor que não grava no banco.

- **Equivalência:** a listagem de documentos do `financial` deu o mesmo resultado que a atual em 800 filtros sorteados. O repositório de `programs`, reescrito, passa na suíte de contrato sem alteração.
- **Queda do banco:** com o MySQL reiniciado e morto com `kill -9` durante a gravação, tudo que foi confirmado estava gravado, e cada programa tinha o seu evento.

### O que o `Bun.SQL` muda sem dar erro

| Comportamento | Efeito se ninguém tratar |
| --- | --- |
| O erro não tem `sqlMessage` | CPF, e-mail ou documento repetido deixa de ser reconhecido como conflito |
| O texto do erro de chave repetida traz o valor | CPF e e-mail podem ir para o log |
| Inteiro grande chega como texto | centavos viram texto a partir de R$ 21.474.836,48 |
| `NaN` grava 0, e fração é arredondada em `BIGINT` | valor errado gravado |
| `sql.begin` simples usa `REPEATABLE READ` | o claim do outbox perde o `READ COMMITTED` que o ADR-0064 exige |
| `affectedRows` conta só linhas alteradas | "não encontrado" falso ao salvar sem mudança |
| Conexão ociosa nunca fecha por padrão | conexões se acumulam até faltar vaga |

## Decisão

### 1. O acesso ao MySQL passa a ser `Bun.SQL`

`drizzle-orm`, `drizzle-kit` e `mysql2` saem do manifesto ao fim da migração, não antes.

### 2. Só o `database-kit` toca no `Bun.SQL`

O kit fica em `external/database-kit`, na raiz do repositório, com um núcleo que não conhece Bun nem MySQL e um adaptador para `Bun.SQL`. Um gate barra o uso de `Bun.SQL` fora dele.

O kit é ferramental, não produto: não conhece módulo, tabela nem regra do ERP. Domínio e aplicação continuam sem saber que ele existe, e só `adapters/` o importa.

### 3. O kit garante, e quem usa não precisa lembrar

1. Todo erro do banco vira `Result` com etiqueta própria, sem valor de cadastro no texto.
2. Qualquer falha dentro da transação impede o commit. A exceção é `tx.isolate`, que desfaz só o passo isolado.
3. O isolamento `READ COMMITTED` é pedido por transação.
4. Tipos de coluna são convertidos de forma explícita, a partir do schema declarado.
5. Conexão perdida durante o `COMMIT` vira `commit-unknown` e nunca é repetida sozinha.
6. Conexão ociosa fecha em 270 s.

### 4. O outbox mantém o modelo do ADR-0064

A tabela é a verdade, e o progresso é por consumidor. O kit confere o progresso **depois** da trava, entrega em lotes de 10 por transação e não gasta tentativa quando o banco está fora do ar.

Efeito no banco vale uma vez só. Efeito externo, como e-mail, continua podendo repetir, agora até o tamanho do lote. Consumidor com efeito externo precisa tolerar repetição ou usar lote de um.

### 5. A migração é por módulo, um de cada vez

1. A ordem é `programs`, `notifications`, `budget-plans`, `auth`, `partners`, `contracts` e, por último, `financial`. Começa pelo que já foi reescrito e termina no maior e mais sensível.
2. Os ports não mudam. Um repositório só troca quando a versão nova passa na **mesma** suíte de contrato que a atual.
3. Enquanto os dois convivem, a soma dos pools precisa caber no `max_connections`.
4. Uma transação nunca mistura os dois clientes.
5. Cada módulo entra em PR próprio, e a volta é reverter esse PR. O schema não muda por causa da troca.

### 6. Migrations existentes não são reescritas

As 146 migrations continuam como estão, e o executor novo lê as mesmas tabelas de controle do Drizzle. O `drizzle-kit` segue gerando migrations até o substituto ser escolhido (ver "Em aberto").

## Critérios de aceite

**Antes do primeiro módulo na `dev`:**

1. Kit no repositório, com testes no gate, `external/` coberto por tipos, lint e formatação, e o gate da §2 ativo.
2. Suíte de integração contra MySQL real rodando em Bun.
3. O que falta no kit para o módulo em questão: `delete`, trava otimista por versão, laço do worker e limpeza do outbox.

**Antes de produção, em QA:**

4. TLS com o RDS, com o certificado conferido.
5. Failover do RDS durante gravação, repetindo as conferências da queda local.
6. Carga longa, de horas, sem crescimento de memória nem de conexões.
7. Entrega do outbox medida com consumidor que grava no banco, na rede real.
8. `sql_mode` do RDS conferido.
9. Prazo por consulta: hoje, nem o kit nem o `mysql2` respondem em 10 s quando o servidor fica mudo.

## Consequências

### Positivas

- Mais vazão e menos memória na carga medida, e entrega do outbox em cerca de metade do tempo.
- Saem três dependências diretas, duas delas de produção.
- Os cuidados com o banco ficam num lugar só, com teste, em vez de depender de cada repositório.
- As garantias da §3 podem orientar o desenho da versão em Swift.

### Negativas

- Passamos a manter uma camada de banco própria, com cerca de 1.900 linhas hoje. Defeito nela atinge todos os módulos.
- O `Bun.SQL` é mais novo que o `mysql2` e sobe junto com o runtime: atualizar o Bun passa a atualizar o driver.
- A troca toca os 104 arquivos de `src/` e testes que dependem do Drizzle, num backend que será substituído.
- Dois clientes de banco convivem até o último módulo.
- Quem chega ao projeto encontra uma ferramenta sem documentação pública.

### Neutras

- O SQL gravado, o schema e o contrato HTTP não mudam.
- O gate `tests/cleanup/docs-update.test.ts`, que hoje exige `mysql2` no manifesto, muda no PR que remover a dependência.

## Alternativas Consideradas

### A. Manter Drizzle e `mysql2`

É a opção de menor risco e a que o ADR-0083 §4 tinha escolhido. Rejeitada pelo dono, que quer validar em produção o desenho que servirá de base para o Swift.

### B. `Bun.SQL` direto nos repositórios

Rejeitada: cada repositório teria de lembrar dos comportamentos silenciosos listados acima.

### C. Drizzle sobre `Bun.SQL`

Não foi medida. Evitaria reescrever os repositórios, mas manteria a dependência que se quer remover.

## Em aberto

- **Ferramenta de migrations:** escolher o substituto do `drizzle-kit` antes de remover o Drizzle do último módulo. O protótipo tem executor, mas não gerador.
- **Réplica de leitura:** `contracts` e `partners` aceitam `readerUrl`. O kit precisa cobrir isso antes desses dois módulos.

## Quando Re-avaliar

- Um critério de aceite não puder ser cumprido, em especial TLS ou failover no RDS.
- Uma atualização do Bun mudar o comportamento do `Bun.SQL` e causar incidente.
- O primeiro módulo custar muito mais que o previsto: vale rever a migração antes de seguir para o próximo.
- O plano do Swift mudar (ADR-0083).

## Referências

- Protótipo, experimentos e resultados: repositório local `spike-bun-sql` (`RESULTADOS.md`), ainda sem remoto. Por isso as medidas que sustentam a decisão estão copiadas acima.
- `Bun.SQL`: <https://bun.com/docs/runtime/sql>
