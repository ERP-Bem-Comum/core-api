[← Voltar para ADRs](./README.md)

# ADR-0083: o modo de autorização é configuração do sistema, obrigatória e decidida uma vez

- **Status:** Proposed
- **Date:** 2026-12-18
- **Deciders:** Gabriel (tech lead / arquiteto).
- **Supersedes (parcial):** [ADR-0052](./0052-rbac-bypass-flag.md) — onde o modo vive e qual é o default. A flag, o banner e o alcance do `bypass` seguem como lá, com a extensão do [ADR-0069](./0069-approval-policy-follows-rbac-bypass-supersedes-0052-partial.md).

---

## Contexto

O ADR-0052 criou `AUTH_RBAC_MODE` (`enforced` | `bypass`) com default `enforced`. Medido em 2026-12-18, o modo estava aplicado assim:

- **A env não tinha efeito.** O `server.ts` lia `AUTH_RBAC_MODE` e descartava o valor: `const rbacMode: RbacMode = 'bypass'`. O aviso de boot e o `env-catalog` atribuíam a religação à #634, que está fechada, e citavam "duas linhas marcadas `← religar`" que o commit `aba5b2c8` já tinha removido.
- **O mesmo modo aparecia duas vezes, sem ligação.** O `auth` recebia `rbacMode`; o `financial` recebia um `rbacBypass: true` literal. Religar um e esquecer o outro deixaria o sistema meio aberto.
- **O conceito morava no `auth`.** `RbacMode` era tipo do domínio do `auth`, e o `financial` não podia usá-lo sem atravessar a fronteira; por isso ganhou o boolean.
- **O default declarado contradizia o real.** O `resolveRbacMode`, o `.env.example` e o `env-catalog` diziam `enforced`; rodava sempre `bypass`.
- **A decisão se repetia em `if`.** O guard HTTP, quatro casos de uso (`authorizeActor`), a listagem de permissões e a composição do `financial` perguntavam cada um `mode === 'bypass'`.

A variável é definida pela infraestrutura, fora deste repositório.

## Decisão

### 1. O modo é configuração do sistema, lida uma vez

`AuthorizationMode` e a leitura de `AUTH_RBAC_MODE` vivem em `src/shared/runtime/authorization-mode-config.ts`. O composition root (`src/server.ts`) lê o modo uma única vez. O nome da variável não muda.

### 2. A variável é obrigatória e não tem default

Ausente, vazia ou fora de `enforced`/`bypass` (comparação exata, sem normalizar caixa nem espaço), a borda não sobe, e a mensagem diz a variável e os valores aceitos (ADR-0068). `AUTH_RBAC_MODE` sai do `envWithDefault` e entra no `env` da unidade `backend`.

O default some porque nenhum dos dois serve. Com `enforced`, um deploy que esquecesse a variável fecharia o acesso de todo usuário sem papel. Com `bypass`, o esquecimento abriria tudo. Sem default, o esquecimento derruba o boot e aparece para quem tem a mão no problema.

### 3. O modo não circula: o composition root escolhe o comportamento

Nenhum módulo recebe o modo. O composition root traduz a escolha em comportamento injetado:

- no `auth`, uma política de autorização com duas implementações, RBAC e libera-tudo (Strategy), que substitui o parâmetro `rbacMode` dos casos de uso e da listagem de permissões;
- na borda HTTP, um decorator sobre `HttpGuards`, que substitui o `if` do guard;
- no `financial`, o proxy de proteção que já existe sobre o leitor de alçada, escolhido pelo composition root no lugar do `rbacBypass: boolean`.

A recusa `cannot-self-lockout` do `revoke-role` continua chamando o RBAC direto, fora da política.

### 4. Contrato de ambiente para a infraestrutura

O `pnpm run env:generate` passa a gerar também `handbook/infrastructure/environment-contract.yaml`: para cada unidade de deploy, as variáveis com exigência (`required`, `required-in-production`, `optional`), valores aceitos, exemplo e descrição. O catálogo ganha o campo `allowedValues`, que o Markdown e o `.env.example` também mostram.

### 5. O `bypass` é flag operacional de vida longa

Ele atende à decisão da P.O. de 2026-08-05 (acesso total na entrega inicial). Dono: tech lead. Critério de remoção: as permissões por perfil do cliente estarem definidas e o seed de papéis reconciliado; aí a infraestrutura troca o valor para `enforced`.

### 6. Gate contra o modo decidido fora do lugar

Um gate em `tests/cleanup` reprova o literal `'bypass'` em `src/` fora da configuração e do composition root.

## Consequências

### Positivas

- O modo vira o que a infraestrutura declarou, e não uma constante no código.
- `auth` e `financial` não podem mais divergir: o mesmo valor escolhe as três peças.
- A infraestrutura recebe um contrato por unidade, gerado e conferido por gate.

### Negativas

- **O deploy precisa definir `AUTH_RBAC_MODE`.** Sem ela a borda não sobe. Hoje o `compose.yaml` define `bypass`; o ambiente de produção (ERP-INFRA) precisa ser conferido antes do deploy desta mudança.
- Valor com outra caixa (`BYPASS`) ou espaço, que antes caía em `enforced`, agora derruba o boot.

### Neutras

- O comportamento sob cada modo não muda: o que o ADR-0052 e o ADR-0069 decidiram sobre o alcance do `bypass` continua valendo.

## Alternativas Consideradas

### A. Default `enforced`, com bypass opt-in

É o "default deny" (SWEBOK 2024, seção 4.4; Newman, *Building Microservices*, cap. 11). Rejeitada como default, não como princípio: a variável é definida por outra equipe, e um esquecimento trocaria o modo de produção em silêncio. A obrigatoriedade mantém o princípio, porque nada abre sem declaração explícita.

### B. Manter o modo fixado no código

Rejeitada: configuração no código exige rebuild para mudar e contradiz o artefato único por ambiente (Arundel e Domingus, *DevOps Nativo de Nuvem com Kubernetes*, p. 287; Newman, *Building Microservices*, p. 250).

### C. Passar o modo a todos os módulos

Um tipo único resolveria a divergência, mas manteria o `if` em cada ponto. Rejeitada: o ganho de trocar a condicional repetida por polimorfismo cresce com o número de pontos (Shvets, *Dive Into Refactoring*, "Replace Conditional with Polymorphism").

## Quando Re-avaliar

- Quando as permissões do cliente estiverem definidas: a infraestrutura troca para `enforced`, e o `bypass` pode sair do código num ADR que o aposente.
- Se surgir um terceiro modo: a lista de valores aceitos e as implementações da política crescem juntas.

## Referências

- `src/shared/runtime/authorization-mode-config.ts` — leitura e mensagens.
- `src/deploy/env-catalog.ts`, `src/deploy/workloads.ts` — a variável no manifesto.
- `handbook/infrastructure/environment-contract.yaml` — o contrato gerado.
- Pesquisa na Biblioteca (2026-12-18): Stemmler, *SOLID*, cap. 38 (Composition Root); Valente, *Fundamentos de Manutenção de Software*, 4.4.4; Newman, *Migrando Sistemas Monolíticos para Microsserviços*, cap. 3, p. 183–185 (toggle num ponto único; flags antigas são dívida); Shvets, *Mergulho nos Padrões de Projeto* (Strategy, Proxy); Comitê Central de Governança de Dados, *Guia de Boas Práticas — LGPD*, p. 50–51.
