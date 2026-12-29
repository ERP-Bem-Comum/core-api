---
inquiry: 0042
title: 'Bun no lugar de Node e pnpm — o que roda hoje, o que falta e o que se perde'
state: decided
opened: 2026-12-29
decided: 2026-12-29
last_reviewed: 2026-12-29
---

[← Voltar ao Índice de Inquiries](./INDEX.md)

# Inquiry-0042: Bun no lugar de Node e pnpm — o que roda hoje, o que falta e o que se perde

- **Opened by:** Gabriel Aderaldo
- **Asked to:** medição local e documentação oficial do Bun
- **Impact:** [ADR-0083](../architecture/adr/0083-bun-mvp-swift-final-route-by-route.md) · [ADR-0084](../architecture/adr/0084-bun-runtime-supersedes-0002.md) · [ADR-0085](../architecture/adr/0085-bun-package-manager-supersedes-0076.md)

---

## 1. Contexto

O dono do repositório quer migrar o `core-api` inteiro para o Bun. O [ADR-0058](../architecture/adr/0058-runtime-tracks-recommended-lts.md) §3 exige, para troca de runtime, uma inquiry que **meça** a alternativa antes do ADR.

Duas decisões anteriores recusaram o Bun: o [ADR-0002](../architecture/adr/0002-keep-nodejs-runtime.md) (runtime) e a [Inquiry-0006](./0006-package-manager-pnpm-vs-bun.md) (gerenciador de pacotes), que marcou reavaliação para o primeiro trimestre de 2027.

## 2. Perguntas

1. O código atual roda no Bun sem mudança?
2. O `bun install` preserva as proteções de supply chain do [ADR-0011](../architecture/adr/0011-supply-chain-hardening.md)?
3. O que ainda depende de `node` ou de `pnpm`?

## 3. Investigação

Medições de 2026-12-29, sobre o commit `194c3736`, com Bun 1.5.0 em macOS (8 núcleos, 8 GB), num clone descartável. A máquina **não tinha** `node`, `pnpm` nem Docker no PATH.

### Runtime

| Medição | Resultado |
| :-- | :-- |
| `tests/modules` (819 arquivos) sob `bun test`, sem alterar código | 6.020 passam, 19 pulados, **0 falham** |
| demais testes (200 arquivos) | 7.353 passam, 1 pulado, 52 falham, 8 erros |
| `tsc --noEmit` sob Bun | verde |
| `oxlint` | falha: o `tsgolint` executa `env node`, ausente na máquina |
| `src/server.ts` sem configuração | encerra com 78 e lista as variáveis ausentes, como projetado |

As 52 falhas têm duas causas:

- **45 pela API `typescript/unstable`**, usada em `tests/support/ts-ast.ts` e `tests/shared/kernel/index.test.ts`. Ela lê `stdout._handle.fd`, campo interno do Node que o Bun não tem. A branch `epic/bun-runtime` já resolveu o primeiro arquivo com o `oxc-parser` (commit `9771f3fe`).
- **7 pela ausência de `node` ou `pnpm`** na máquina: a guarda `only-allow-pnpm` (5), o gerador de artefatos de env (1) e o gate de commit (1).

### `.env` automático

Medido: o Bun carrega o `.env` do diretório sem que ninguém peça. Isso contraria o [ADR-0068](../architecture/adr/0068-env-fail-fast-every-environment.md), porque um `.env` esquecido satisfaria a validação em silêncio. Tanto `--no-env-file` quanto `env = false` no `bunfig.toml` desligam o comportamento.

### Gerenciador de pacotes

O `bun install` leu o `pnpm-lock.yaml`, gerou o `bun.lock` (texto) e copiou os `overrides` para o `package.json`: 173 pacotes em 2,7 s.

| Proteção vigente no pnpm | No Bun 1.5.0 | Evidência |
| :-- | :-- | :-- |
| `minimumReleaseAge` | existe, em **segundos** | documentação |
| `minimumReleaseAgeStrict` | falha quando nenhuma versão atende | medido: saída 1, com versão exata e com faixa |
| scripts de instalação bloqueados | existe; `trustedDependencies` substitui a lista padrão | documentação |
| auditoria por severidade | `bun audit --prod --audit-level=high` | medido: saída 1 com vulnerabilidade |
| `blockExoticSubdeps` | **não encontrado** | medido: dependência transitiva por tarball instalou sem aviso |
| `trustPolicy: no-downgrade` | **não encontrado** na documentação lida | o registry expõe `dist.attestations`, e o Bun oferece uma API de scanner que pode cancelar a instalação |

As objeções da Inquiry-0006 sobre lockfile binário e falta de auditoria deixaram de valer. A de verificação de procedência continua.

### Achado fora do escopo

A auditoria acusou `mysql2` 3.23.1 com uma advisory `high` ([GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9), versões até 3.24.6). A versão já está na `main` e independe do Bun.

### O que não foi medido

- Suítes de integração com MySQL, S3 e e-mail, e os testes que se pulam sem essa infraestrutura.
- Comparação com o Node no mesmo commit, nome a nome.
- Carga, consumo de memória e encerramento gracioso no Bun.
- TLS do `mysql2` com o banco real: a documentação do Bun classifica `node:tls` como parcial.
- Build e execução da imagem Docker.

## 4. Análise interna

| Alternativa | A favor | Contra | Veredito |
| :-- | :-- | :-- | :-- |
| Runtime e pacotes no Bun, com proteções nossas | uma ferramenta só; política preservada | código próprio de segurança para manter | ✅ Escolhida |
| Runtime no Bun, pnpm mantido | nenhuma proteção a recriar | duas ferramentas | ❌ Rejeitada |
| Bun sem as duas proteções | mais rápido | afrouxa o ADR-0011 num sistema financeiro | ❌ Rejeitada |

## 5. Decisão final

Decidido pelo Gabriel em 2026-12-29:

1. Adotar o Bun como runtime e gerenciador de pacotes, recriando as duas proteções que faltam.
2. Usar a versão estável mais recente, começando pela 1.5.0, sem período de carência.
3. Tratar a versão em Bun como MVP em produção. A versão definitiva será escrita em Swift, com rotas dos dois backends servindo o front durante a transição.

## 6. Saídas

- [ADR-0083](../architecture/adr/0083-bun-mvp-swift-final-route-by-route.md): Bun como MVP e Swift como destino.
- [ADR-0084](../architecture/adr/0084-bun-runtime-supersedes-0002.md): runtime.
- [ADR-0085](../architecture/adr/0085-bun-package-manager-supersedes-0076.md): gerenciador de pacotes.

O que não foi medido virou critério de aceite no ADR-0084 e no ADR-0085.

## 7. Referências

- Compatibilidade com o Node: <https://bun.com/docs/runtime/nodejs-compat>
- Instalação e quarentena: <https://bun.com/docs/pm/cli/install>
- API de scanner: <https://bun.com/docs/pm/security-scanner-api>
- Variáveis de ambiente: <https://bun.com/docs/runtime/environment-variables>
- Branch `epic/bun-runtime`: migração anterior da suíte para `bun:test`.
