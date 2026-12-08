[← Voltar para ADRs](./README.md)

# ADR-0079: Criação de agregado por `INSERT` direto, com `create` separado de `save` no port

- **Status:** Accepted
- **Date:** 2026-12-07
- **Deciders:** Gabriel Aderaldo (Tech Lead)
- **Relacionado:** [Inquiry-0040](../../inquiries/0040-save-que-trava-o-vao-antes-de-inserir.md) (o problema, as medições e as alternativas) · [Inquiry-0031](../../inquiries/0031-deadlock-na-reserva-atomica-de-remessa.md) (o mesmo ciclo, na remessa) · [Inquiry-0035](../../inquiries/0035-norma-de-migration-e-proibicao-de-odku.md) (o custo que ficou sem medir) · [ADR-0020](./0020-mysql-only-supersedes-dual-dialect.md) (`REPEATABLE READ` como isolamento padrão)

---

## Contexto

O `save` padrão dos repositórios decidia entre `INSERT` e `UPDATE` com uma leitura travada pela chave primária: `SELECT … WHERE id = ? FOR UPDATE` e, se não achasse a linha, `INSERT`.

Para linha que não existe, o InnoDB em `REPEATABLE READ` trava o vão do índice onde a chave cairia. Locks de vão coexistem: todas as criações simultâneas passam pela leitura juntas, e o `INSERT` de cada uma espera o lock de vão das outras. O resultado é deadlock (errno 1213) por construção, sempre que duas entidades **distintas** são criadas ao mesmo tempo no mesmo vão. Quanto menor a tabela, menos vãos e mais colisão.

A [Inquiry-0040](../../inquiries/0040-save-que-trava-o-vao-antes-de-inserir.md) mediu o defeito na conta cedente (deadlock em 40 de 40 execuções da suíte de integração, vermelho em 6 de 40) e achou o mesmo idioma em doze repositórios de cinco módulos. O defeito já tinha sido consertado uma vez, em `budget-plans` (commit `609a8c74`), e voltou 29 dias depois noutro módulo, porque nada o barrava.

## Decisão

1. **O port separa `create` de `save`.** Quem sabe se o agregado é novo é o caso de uso, e ele o diz chamando o método certo.
   - `create` faz `INSERT` direto, com filhos e outbox na mesma transação, sem leitura antes. Chave já gravada volta como erro do port, sem alterar a linha existente.
   - `save` só atualiza. Não lê antes para decidir: o próprio `UPDATE` trava a linha. Quando nenhuma linha casa, devolve um erro de "não encontrado" e não grava nada.
2. **Onde o chamador já sinaliza a criação, vale a mesma regra.** O repositório de documento fiscal recebe `expectedVersion` ausente na criação; ele deixou de fazer a leitura travada e o port não mudou.
3. **Gravação por chave que o chamador não sabe se existe materializa a linha antes de travá-la.** É o caso do contador de bloqueio de login (a chave é o usuário) e da sequência de NSA (a chave é o convênio): primeiro garante-se que a linha existe, depois trava-se a linha, que agora é lock de linha e exclui o vizinho. A leitura, a decisão e a gravação ficam na mesma transação.
4. **Ficam proibidos**, em qualquer repositório:
   - leitura travada seguida de `INSERT` na mesma tabela, na mesma transação;
   - `UPDATE` primeiro e `INSERT` se ele não afetou linha. O `UPDATE` de linha ausente trava o mesmo vão (Inquiry-0040, E9).
5. **Teste de criação concorrente afirma zero deadlock**, lendo o contador `lock_deadlocks` do InnoDB antes e depois (`tests/support/innodb-deadlocks.ts`). Afirmar só o resultado deixa o retry esconder o defeito.
6. **`withDeadlockRetry` registra cada deadlock que absorve**, com o rótulo da operação, e registra quando as execuções se esgotam. A política de espera não muda nesta decisão.
7. **Um gate barra a volta do idioma:** `tests/cleanup/locked-read-before-insert.test.ts` reprova `INSERT` numa tabela depois de leitura travada da mesma tabela, dentro da mesma transação.

## Alternativas consideradas

As medições estão na §3 e na §4 da Inquiry-0040.

- **Só mudar o retry (espera aleatória ou mais tentativas).** Reduz o vermelho e mantém o defeito: o InnoDB continua registrando mais de três deadlocks por rodada de oito criações. Rejeitada como conserto; o log do item 6 é o que dá base para rever a política depois.
- **Rodar o `save` em `READ COMMITTED`.** Zera o deadlock no laboratório, mas é resposta a um comportamento que só o InnoDB tem e mantém o `save` que descobre sozinho se cria ou atualiza.
- **Leitura sem trava antes de decidir.** É a menor mudança e também zera o deadlock. Volta a ser "conferir e depois agir": se a existência mudar entre a leitura e a escrita, o `UPDATE` que não afeta linha passa em silêncio.
- **Voltar a `ON DUPLICATE KEY UPDATE` no `save`.** Quatro defeitos medidos no commit `bd85e252`, numa tabela com dois índices únicos.

## Consequências

### Positivas

- A criação concorrente de entidades distintas deixa de entrar em deadlock, e a recusa por chave duplicada chega na primeira tentativa, sem passar por deadlock e repetição.
- O port diz o que cada chamada faz. `save` de agregado que nunca foi criado vira erro visível, em vez de `INSERT` silencioso.
- A regra não depende do engine: vale igual se a troca discutida na [Inquiry-0039](../../inquiries/0039-postgresql-no-lugar-do-mysql.md) acontecer.
- Deadlock absorvido pelo retry passa a aparecer no log.

### Negativas

- Todo port de agregado ganha um método, e todo adapter em memória e toda semente de teste precisa dizer se cria ou atualiza.
- O gate lê a transação num arquivo só: leitura travada numa função e `INSERT` noutra, chamada por ela, escapam. O teste de zero deadlock do item 5 é a segunda rede.
- `UPDATE` primeiro e `INSERT` depois (item 4) não tem gate; depende de revisão.
