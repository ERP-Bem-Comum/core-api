---
inquiry: 0043
title: 'Lint, checagem de tipos e formatador do Bun — o que substituem e o que não cobrem'
state: decided
opened: 2026-12-29
decided: 2026-12-29
last_reviewed: 2026-12-29
---

[← Voltar ao Índice de Inquiries](./INDEX.md)

# Inquiry-0043: Lint, checagem de tipos e formatador do Bun — o que substituem e o que não cobrem

- **Opened by:** Gabriel Aderaldo
- **Asked to:** medição local e documentação oficial do Bun
- **Impact:** [ADR-0086](../architecture/adr/0086-bun-dev-tools-supersedes-0072.md)

---

## 1. Contexto

O [ADR-0084](../architecture/adr/0084-bun-runtime-supersedes-0002.md) adotou o Bun como runtime. O dono do repositório quer usar também as ferramentas de desenvolvimento que ele traz: linter, checagem de tipos, formatador e LSP.

O [ADR-0072](../architecture/adr/0072-oxc-lint-supersedes-inquiry-0029-and-0067-d2.md) fixou o `oxlint`, o Prettier e três gates de AST sobre a API `typescript/unstable`. Essa API não roda no Bun: a [Inquiry-0042](./0042-bun-como-runtime-e-gerenciador-de-pacotes.md) atribuiu a ela 45 das 52 falhas da suíte.

## 2. Perguntas

1. `bun lint`, `bun check` e `bun fmt` cobrem o que `oxlint`, `tsc` e Prettier cobrem hoje?
2. Os gates de AST podem sair da API `typescript/unstable`?
3. O Bun tem um LSP para o editor?

## 3. Investigação

Medições de 2026-12-29, com Bun 1.5.0 em macOS, sobre o commit `599dea14` (só documentação difere do `194c3736`), num clone descartável.

### Lint

| Medição | Resultado |
| :-- | :-- |
| `bun lint` com o `.oxlintrc.json` atual | saída 0, 2.160 arquivos, 0,64 s |
| `bun lint --doctor` | 154 regras nativas, nenhuma em JavaScript; o `oxlint-tsgolint` pode sair |
| `options.typeAware` do `.oxlintrc.json` | respeitado sem flag |
| violações plantadas de regras com tipo (`no-floating-promises`, `switch-exhaustiveness-check`, `no-unsafe-*`, entre outras) | todas acusadas |

A comparação foi por violação plantada, não por diferencial regra a regra contra o `oxlint`. O `oxlint` type-aware não executa nesta máquina, porque o `tsgolint` chama `env node`.

### Regras que o `oxlint` não tinha

O `bun lint` traz `naming-convention`, `member-ordering` e `no-restricted-syntax`. Ligadas no repositório inteiro, com a configuração do gate atual:

- fora de `tests/`, acusam só `__brand` e `__nonZeroMoney`, as mesmas duas exceções do gate atual;
- em `tests/`, os achados são de `naming-convention`, que já não valia ali. `member-ordering` e a proibição de `class` não acusam nada.

### Regras próprias

O Bun não expõe uma API pública de AST. O caminho oferecido é a regra de lint, que recebe a árvore ESTree e os comentários do arquivo. Um plugin pode ser declarado em `jsPlugins`, no próprio `.oxlintrc.json`.

| Caso | Resultado |
| :-- | :-- |
| plugin acusa violação | saída 1 |
| regra do plugin lança erro | saída 1, com o nome do arquivo |
| arquivo do plugin não existe | saída 1 |

Limite: cada arquivo é visto sozinho, e o plugin roda em várias threads. Regra que cruza arquivos precisa juntar os achados fora do plugin.

### Tipos

`bun check` leu o `tsconfig.json` e verificou 2.160 arquivos em 0,8 s, sem erros. Pela documentação, é um porte do TypeScript nativo. Ele não emite `.d.ts`, e o repositório não usa essa emissão.

### Formatador

`bun fmt --check` leu o `.prettierrc.json` e divergiu do Prettier em 92 arquivos (91 `.ts` e 1 `.md`), com 129 linhas a mais e 342 a menos. Na amostra lida, a diferença é a quebra de linha em tipos união.

### LSP

A documentação do linter diz que ainda não há language server. O TypeScript instalado no repositório tem um, no binário nativo, e ele respondeu sem Node. O uso dentro do editor não foi testado.

### Execução do script homônimo

`bun lint`, `bun check` e `bun fmt` podem executar o script de mesmo nome do `package.json`. A flag `--no-script` garante a ferramenta embutida e evita recursão.

## 4. Análise interna

| Alternativa | A favor | Contra | Veredito |
| :-- | :-- | :-- | :-- |
| Ferramentas do Bun, com regras próprias em plugin | três dependências a menos; sai a API instável; três gates viram regra nativa | ferramentas recém-lançadas; regra própria escrita para outra árvore | ✅ Escolhida |
| `oxlint` e Prettier no Bun, gates no `oxc-parser` | menos mudança | mantém as dependências e o `tsgolint` precisa de `node` | ❌ Rejeitada |
| Manter tudo como está | nenhuma mudança | não roda sem Node | ❌ Rejeitada |

## 5. Decisão final

Decidido pelo Gabriel em 2026-12-29:

1. Adotar `bun lint`, `bun check` e `bun fmt`.
2. Migrar os gates de AST um por vez, provando que cada um ainda reprova os casos ruins.
3. Limitar a adoção às ferramentas de desenvolvimento. APIs do Bun no código de produção ficam para depois.
4. Validar em QA, antes de produção, os critérios de aceite do ADR-0084, sem exigir comparação com o Node.

## 6. Saídas

- [ADR-0086](../architecture/adr/0086-bun-dev-tools-supersedes-0072.md): ferramentas de desenvolvimento do Bun.

## 7. Referências

- Linter: <https://bun.com/docs/lint>
- Plugins: <https://bun.com/docs/lint/plugins>
- Checagem de tipos: <https://bun.com/docs/runtime/check>
- Formatador: <https://bun.com/docs/format>
