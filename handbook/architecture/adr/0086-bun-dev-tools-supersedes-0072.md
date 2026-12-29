[← Voltar para ADRs](./README.md)

# ADR-0086: Lint, tipos e formatação pelas ferramentas do Bun — supersedes ADR-0072

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** Gabriel Aderaldo
- **Supersedes:** [ADR-0072](./0072-oxc-lint-supersedes-inquiry-0029-and-0067-d2.md) por inteiro, com D2 e D6 reafirmados abaixo; [ADR-0084](./0084-bun-runtime-supersedes-0002.md) só nos critérios de aceite.
- **Relacionado:** [ADR-0083](./0083-bun-mvp-swift-final-route-by-route.md) · [ADR-0085](./0085-bun-package-manager-supersedes-0076.md)

---

## Contexto

O ADR-0072 fixou o `oxlint`, manteve o Prettier e criou gates de AST sobre a API `typescript/unstable`. No Bun, essa API falha, e o lint com tipos do `oxlint` precisa do binário `node`.

A [Inquiry-0043](../../inquiries/0043-lint-tipos-e-formatador-do-bun.md) mediu as ferramentas embutidas no Bun. O linter lê a configuração atual, executa as 154 regras nativamente e tem as três regras que o `oxlint` não tinha.

## Decisão

### 1. `bun lint` é o linter

O `.oxlintrc.json` continua sendo a configuração. Do ADR-0072 seguem valendo três regras:

- as categorias ficam desligadas, e regra nova entra por decisão, uma por vez;
- achado é corrigido, não silenciado;
- exceção de nome é lista com motivo, e exceção que deixou de ser necessária reprova.

`naming-convention`, `member-ordering` e a proibição de `class` passam de gate de AST a regra nativa.

### 2. `bun check` é a checagem de tipos

O `tsconfig.json` continua sendo a configuração. O pacote `typescript` permanece como dependência de desenvolvimento, em versão exata, porque é ele que fornece o LSP do editor. O Bun ainda não tem um.

### 3. `bun fmt` é o formatador

O `.prettierrc.json` e o `.prettierignore` continuam valendo. A reformatação entra num commit separado, sem mudança de comportamento.

### 4. Regra própria é plugin do `bun lint`

Os gates que leem a árvore do código deixam a API `typescript/unstable`. Cada um migra sozinho e só substitui o anterior depois de reprovar os mesmos casos ruins e aceitar os mesmos casos bons. Regra que cruza arquivos usa o plugin para coletar e um teste para decidir.

### 5. Os scripts chamam a ferramenta embutida

Os scripts do `package.json` usam `--no-script`, para que `bun lint` não execute o próprio script `lint`.

### 6. O gate de commit roda em Bun

O hook de pre-commit executa formatação, tipos, lint e testes com o Bun. Sem o Bun no PATH, ele recusa o commit, como já fazia sem o pnpm. Para isso, o script `test` passa a usar o `bun test`, que executa os arquivos escritos para `node:test`. A troca dos imports para `bun:test` continua regida pelo ADR-0084 §6.

### 7. Só ferramentas de desenvolvimento

Trocar Fastify, `mysql2` ou o SDK da AWS por APIs do Bun continua exigindo ADR próprio, como no ADR-0084 §5.

### 8. Critérios de aceite do ADR-0084

- Eles deixam de ser condição para entrar na `dev` e passam a ser condição para ir a **produção**, com validação em QA.
- A comparação com o Node deixa de ser exigida. Sai o critério 4 (paridade nome a nome), e o critério 6 passa a medir memória e latência só no Bun. Na §6 daquele ADR, a paridade na migração para `bun:test` se prova contra a execução dos mesmos testes no Bun.

## Consequências

### Positivas

- Saem três dependências: `oxlint`, `oxlint-tsgolint` e `prettier`.
- Nenhum gate depende mais da API instável do TypeScript.
- Lint e tipos deixam de precisar do binário `node`.

### Negativas

- As três ferramentas são recentes e sobem junto com o runtime. Uma atualização do Bun pode mudar achados de lint, erros de tipo e formatação ao mesmo tempo.
- O editor usa o LSP do TypeScript, e o gate usa o `bun check`. Os dois podem divergir.
- A equivalência do lint foi provada por violações plantadas, não por diferencial completo contra o `oxlint`.
- Sem linha de base em Node, uma diferença de comportamento entre os runtimes só aparece se um teste ou o QA a exercitar.

### Neutras

- O `.oxlintrc.json` e o `.prettierrc.json` mantêm nome e formato, o que facilita voltar atrás.

## Alternativas Consideradas

### A. Manter `oxlint` e Prettier, e migrar os gates para o `oxc-parser`

Rejeitada. Troca uma dependência por outra e mantém o lint preso ao `node`.

### B. Remover também o pacote `typescript`

Rejeitada enquanto o Bun não tiver LSP.

## Quando Re-avaliar

- O Bun publicar um LSP: o pacote `typescript` pode sair.
- `bun check` e o LSP do TypeScript divergirem num caso real.
- Uma atualização do Bun mudar achados de lint sem explicação nas notas de versão.

## Referências

- [Inquiry-0043](../../inquiries/0043-lint-tipos-e-formatador-do-bun.md)
- Linter: <https://bun.com/docs/lint>
- Plugins: <https://bun.com/docs/lint/plugins>
- Checagem de tipos: <https://bun.com/docs/runtime/check>
- Formatador: <https://bun.com/docs/format>
