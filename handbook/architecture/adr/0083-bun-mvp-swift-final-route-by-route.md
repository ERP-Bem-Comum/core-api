[← Voltar para ADRs](./README.md)

# ADR-0083: Bun como MVP em produção, Swift como versão definitiva, migração rota a rota

- **Status:** Accepted (§4 superseded em parte por [ADR-0087](./0087-bun-sql-database-kit-supersedes-0083-partial.md) em 2026-12-29: Drizzle e `mysql2` deixam de ficar)
- **Date:** 2026-12-29
- **Deciders:** Gabriel Aderaldo
- **Relacionado:** [ADR-0001](./0001-strangler-fig-over-rewrite.md) (Strangler Fig) · [ADR-0049](./0049-core-api-bff-boundary.md) e [ADR-0059](./0059-bff-aggregates-without-business-rules.md) (fronteira com o BFF) · [ADR-0084](./0084-bun-runtime-supersedes-0002.md) · [ADR-0085](./0085-bun-package-manager-supersedes-0076.md)

---

## Contexto

O `core-api` vai migrar de Node.js para Bun. Essa não é a forma final do sistema: o dono do repositório decidiu que a versão definitiva será escrita em **Swift**. A versão em Bun atende a produção até lá.

Sem esse registro, a escolha do Bun seria lida como aposta de longo prazo, e o esforço iria para o lugar errado. Também faltaria regra para o período em que os dois backends estiverem no ar.

## Decisão

### 1. O backend em Bun é um MVP em nível de produção

"MVP" descreve o **tempo de vida**, não a qualidade. O sistema move dinheiro real, então os gates, a segurança, a LGPD e a política de regressão zero continuam valendo por inteiro.

### 2. A versão definitiva será em Swift

A estabilidade de longo prazo é objetivo da versão em Swift. Framework, persistência e hospedagem em Swift ficam para inquiry e ADR próprios.

### 3. A troca acontece rota a rota

O front consome rotas dos dois backends durante a transição, no modelo do ADR-0001. Para isso ser seguro:

1. **O front não sabe quem responde.** O endereço público é único, e a escolha do backend é configuração de roteamento, reversível sem publicar o front.
2. **O contrato não muda na troca.** A rota em Swift atende o mesmo OpenAPI, com os mesmos status e códigos de erro, e passa na mesma suíte Hurl ([ADR-0074](./0074-hurl-replaces-bruno-http-edge-suite.md)).
3. **Cada agregado tem um só backend que escreve.** Rotas de escrita do mesmo agregado migram juntas. Dois backends escrevendo nas mesmas tabelas quebrariam invariantes, controle de concorrência e outbox.
4. **A autenticação é a mesma.** Os dois validam o mesmo token e aplicam as mesmas permissões.

### 4. O investimento em Bun é proporcional ao tempo de vida

Nesta fase, as bibliotecas ficam: Fastify, Drizzle e `mysql2` não são trocados por APIs exclusivas do Bun. O que atravessa para o Swift é o contrato HTTP, o modelo de domínio, o esquema do banco e os cenários de teste, e é neles que vale investir.

## Consequências

### Positivas

- O tempo de vida do Bun fica explícito e orienta cada decisão de investimento.
- Cada rota pode voltar ao backend anterior se a nova falhar.
- A suíte de contrato serve de critério de aceite para o Swift.

### Negativas

- Dois backends em produção durante a transição, com deploy, monitoramento e correções em dobro.
- As regras de negócio serão reescritas em outra linguagem, com risco de divergência.
- Uma transição sem prazo pode tornar o MVP permanente.

### Neutras

- O ADR-0006 continua valendo para o backend em Bun. A estrutura do backend em Swift está em aberto.

## Alternativas Consideradas

### A. Ir direto de Node para Swift

Rejeitada pelo dono, que quer o Bun em produção antes. É a alternativa que evita uma das duas migrações.

### B. Bun como destino final

Rejeitada: a estabilidade de longo prazo é esperada da versão em Swift.

### C. Trocar tudo de uma vez quando o Swift ficar pronto

Rejeitada pelos motivos do ADR-0001: o risco se concentra num único dia e a volta é difícil.

## Em aberto

Precisa de resposta antes da primeira rota em Swift, não antes da migração para Bun:

- Quem faz o roteamento: o BFF, um proxy ou o balanceador.
- Qual é a primeira rota. Uma de leitura, sem dinheiro envolvido, reduz o risco.
- Se a troca para PostgreSQL ([Inquiry-0039](../../inquiries/0039-postgresql-no-lugar-do-mysql.md)) acontece antes, durante ou depois.

## Quando Re-avaliar

- A primeira rota em Swift entrar em produção.
- O plano para o Swift ser abandonado ou adiado sem data: o Bun deixaria de ser transitório, e o ADR-0084 precisaria ser revisto.

## Referências

- [Inquiry-0042](../../inquiries/0042-bun-como-runtime-e-gerenciador-de-pacotes.md)
