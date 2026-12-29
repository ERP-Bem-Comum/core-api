[← Voltar para ADRs](./README.md)

# ADR-0084: Bun como runtime único — supersedes ADR-0002

- **Status:** Accepted
- **Date:** 2026-12-29
- **Deciders:** Gabriel Aderaldo
- **Supersedes:** [ADR-0002](./0002-keep-nodejs-runtime.md) por inteiro; [ADR-0009](./0009-node-24-typescript-6-with-7-roadmap.md) na escolha do Node; [ADR-0058](./0058-runtime-tracks-recommended-lts.md) na §1 (acompanhar o LTS); [ADR-0073](./0073-nvmrc-single-source-supersedes-0058-partial.md) no arquivo-fonte (`.nvmrc`). Seguem vigentes a §2 do 0058 (ADR não fixa versão), a §3 (troca exige inquiry) e o princípio de fonte única do 0073.
- **Relacionado:** [ADR-0083](./0083-bun-mvp-swift-final-route-by-route.md) · [ADR-0085](./0085-bun-package-manager-supersedes-0076.md) · [ADR-0068](./0068-env-fail-fast-every-environment.md)

---

## Contexto

O ADR-0002 manteve o Node.js por causa das bibliotecas bancárias e da maturidade do Bun, e previu reavaliação por ADR novo.

A [Inquiry-0042](../../inquiries/0042-bun-como-runtime-e-gerenciador-de-pacotes.md) mediu o código atual no Bun: os 819 arquivos de teste dos módulos de negócio, que incluem CNAB, passam **sem alteração**. As falhas ficaram em ferramentas do repositório, com causas conhecidas.

O ADR-0058 manda seguir a linha LTS. A documentação consultada do Bun não descreve uma, o que aciona o gatilho 2 de reavaliação daquele ADR.

## Decisão

### 1. O Bun é o runtime único

Servidor, workers, jobs, scripts, testes, CI e imagem Docker rodam em Bun. Ao fim da migração, nenhum deles depende do binário `node`.

### 2. A versão é a estável mais recente

A subida é deliberada, em PR próprio e com o gate verde. Não há período de carência, por decisão do dono: a estabilidade de longo prazo é papel da versão em Swift (ADR-0083). Versões canary não entram.

### 3. O `.bun-version` é a fonte única da versão

Ele guarda a versão exata. `package.json`, Dockerfile, CI e `@types/bun` derivam dele, com conferência por gate, como o ADR-0073 fazia com o `.nvmrc`.

> **Observação, não norma:** na data desta decisão, a versão adotada é a 1.5.0.

### 4. O `.env` automático fica desligado

O `bunfig.toml` declara `env = false`, e um gate cobra a presença da linha. Sem isso, um `.env` esquecido satisfaria em silêncio a validação que o ADR-0068 exige.

### 5. Primeiro o runtime, sem reescrever o código

As bibliotecas ficam. Trocar uma delas por API nativa do Bun exige ADR próprio.

### 6. Os testes migram para `bun:test`

A troca vem depois do runtime. A paridade se prova comparando os testes **nome a nome** entre os dois runners, e não pela ausência de falhas. Cuidado já medido na branch `epic/bun-runtime`, no Bun 1.4.4: o `bun:test` ignorava `{ skip }` no estilo do Node, e o teste rodava.

## Critérios de aceite

A migração só entra na `dev` com:

1. Gate completo verde em Bun, numa máquina sem `node`.
2. Suítes de integração (MySQL, S3 e e-mail) verdes.
3. Conexão TLS com o MySQL validada em homologação, porque a documentação do Bun classifica `node:tls` como parcial.
4. Paridade nome a nome com a linha de base em Node.
5. Encerramento gracioso de servidor e workers verificado.
6. Memória e latência comparadas com o Node nas rotas principais.
7. Imagem Docker construída, com usuário sem privilégios e base fixada por digest.
8. Roteiro de volta para a última imagem em Node, ensaiado.

## Consequências

### Positivas

- Uma ferramenta cobre runtime, testes e pacotes.
- TypeScript roda direto, como já acontecia no Node.
- A suíte completa rodou em cerca de um minuto na máquina medida.

### Negativas

- Sem linha LTS documentada, correções podem vir junto com mudanças de comportamento.
- Sem carência, uma regressão recém-lançada chega antes que outros a encontrem. A defesa é o gate e o roteiro de volta.
- Parte das APIs `node:*` é parcial no Bun, e bibliotecas podem depender do que falta.
- Diagnóstico muda: o motor é o JavaScriptCore, não o V8.

### Neutras

- O runtime continua usando os módulos `node:*` que o código importa. O que sai é o binário do Node.

## Alternativas Consideradas

### A. Permanecer no Node

Rejeitada pelo dono. É a opção de menor risco operacional e tem linha LTS.

### B. Bun com carência de 30 dias

Rejeitada pelo dono, que aceita o risco por ser uma versão transitória.

### C. Deno

Não reavaliada aqui. Há um repositório próprio, `core-api-deno`, para essa linha.

## Quando Re-avaliar

- Um critério de aceite não puder ser cumprido.
- Uma regressão do Bun causar incidente em produção.
- O Bun publicar uma linha LTS.

## Referências

- [Inquiry-0042](../../inquiries/0042-bun-como-runtime-e-gerenciador-de-pacotes.md)
- Compatibilidade com o Node: <https://bun.com/docs/runtime/nodejs-compat>
