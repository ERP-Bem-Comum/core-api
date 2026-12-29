# syntax=docker/dockerfile:1
#
# ⚠️ `:1` e NUNCA um minor fixo. A doc oficial é explícita: `docker/dockerfile:1` acompanha a
# última 1.x.x e o BuildKit checa atualização a cada build, enquanto "if a specific version is
# used, such as `1.2` or `1.2.1`, the Dockerfile needs to be updated manually to continue
# receiving bugfixes and new features" (https://docs.docker.com/build/buildkit/frontend/).
# Este arquivo ficou em `1.10` até 06/10/2026 — 17 minors atrás da ponta (`1.27.1`), sem receber
# correção desde que a `1.11` saiu, e ninguém tinha como notar.
#
# Por que isto NÃO contraria o digest pin do ADR-0011, que vale para a imagem base abaixo: o
# frontend do `# syntax` é baixado em tempo de BUILD e não entra na imagem final — ele não afeta a
# reprodutibilidade do que roda em produção, que é o que aquele ADR protege. Um minor fixo aqui
# não era nem imutável (recebe patches `1.10.x`) nem atualizado: era o pior dos dois mundos.
#
# core-api — módulo Contracts
# ─────────────────────────────────────────────────────────────────────────────
# Stack: Bun + TypeScript (ADR-0084), versão lida do `.bun-version`.
# Persistência: MySQL 8 (ADR-0020). `mysql2` é JS puro, sem binário nativo —
# stage `deps` não precisa de toolchain C++.
#
# Camadas:
#   1. base    — pin do oven/bun slim por digest (ADR-0011 supply chain)
#   2. deps    — instala dependências (sem toolchain C++)
#   3. runtime — imagem final mínima, non-root, signal-safe
#
# Por que a variante slim (Debian) e não alpine?
#   - `drizzle-kit` puxa `esbuild` como dependência transitiva. O esbuild distribui
#     binários nativos pré-compilados para linux/x64 ligados contra glibc (gnu libc).
#     Alpine usa musl libc — ABI incompatível. O pnpm não encontra variant musl no
#     lockfile (que só tem entradas linux-x64 glibc) e falha com
#     ERR_PNPM_NO_RESOLUTION_MATCHED. A slim é Debian 13, glibc nativa —
#     elimina essa classe de erro definitivamente.
#   - ADR-0011 exige digest pin e frozen-lockfile; não exige Alpine.
#   - `tini` está disponível via apt (pacote `tini`) — mesma função de PID 1.
#   - `addgroup`/`adduser` Alpine → `groupadd`/`useradd` Debian (ajuste de sintaxe).
#
# Por que esta arquitetura?
#   - Multi-stage isola pnpm install no estágio `deps` (cache mount BuildKit),
#     mantendo o estágio `runtime` enxuto.
#   - Digest pin garante reproducibilidade — não pega rebuild silencioso da tag.
#   - --ignore-scripts barra postinstall scripts maliciosos (Inquiry-0005).
# ─────────────────────────────────────────────────────────────────────────────

# ────────────────────────────────────────────────────────────────────────────
# Stage 1 — base
# Pin: digest do índice multi-arch (amd64 + arm64) da variante slim, Debian 13.
# Para atualizar: `docker buildx imagetools inspect oven/bun:<versão>-slim --format '{{.Manifest.Digest}}'`
# Digest lido no registry em 2026-12-29.
#
# A versão da tag é cobrada contra o `.bun-version` por
# `tests/cleanup/bun-version-single-source.test.ts`. O digest em si o teste NÃO cobra: digest errado
# já falha o build com `manifest unknown`.
#
# A imagem oficial traz um atalho `node` → `bun` no fim do PATH: definição de tarefa que ainda chame
# `node src/…` roda em Bun.
# ────────────────────────────────────────────────────────────────────────────
# pnpm vem da imagem oficial `ghcr.io/pnpm/pnpm`, pinada por digest como a base (ADR-0011).
# O corepack saiu do Node a partir do 25 — a imagem node:26 não o traz —, e a doc do pnpm 12
# (https://pnpm.io/docker) recomenda copiar `/opt/pnpm` da imagem oficial. O diretório vai
# inteiro porque também carrega o `node-gyp`. A tag repete `PNPM_VERSION`, que
# `tests/cleanup/supply-chain-settings.test.ts` cobra contra `packageManager`.
# A imagem é Debian (glibc): o executável em `/opt/pnpm` carrega com `ld-linux-x86-64.so.2` /
# `ld-linux-aarch64.so.1` e só pede libc, libm, libdl, libpthread e libgcc_s — todas presentes na
# bookworm-slim. Conferido na bookworm-slim, com a 12.22.0, em 2026-11-23;
# a base atual é Debian 13 (trixie), de glibc mais nova.
FROM ghcr.io/pnpm/pnpm:12.22.0@sha256:81346f048d668195928d441b80efc0df300474ed8bf81789e4554ec0079079d0 AS pnpm

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS base

# tini é o init mínimo (PID 1) para reaping de zumbis e forward de SIGTERM/SIGINT.
# Disponível via apt em Debian — equivalente ao `apk add tini` do Alpine anterior.
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*

# Versão pinada (ADR-0076). Precisa bater com a tag do stage `pnpm` acima.
ENV PNPM_VERSION=12.22.0
COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN for bin in pnpm pn pnpx pnx; do ln -s "/opt/pnpm/$bin" "/usr/local/bin/$bin"; done \
 && pnpm --version | grep -qx "${PNPM_VERSION}"

WORKDIR /app

# ────────────────────────────────────────────────────────────────────────────
# Stage 2 — deps
# Sem toolchain C++ (CTR-CLEANUP-SQLITE #5 removeu better-sqlite3). Cache mount
# BuildKit acelera builds repetidos em CI.
# esbuild (transitiva de drizzle-kit) resolve corretamente em glibc/linux-x64.
# ────────────────────────────────────────────────────────────────────────────
FROM base AS deps

# pnpm-workspace.yaml é necessário aqui: carrega `overrides` (security fixes —
# Dependabot/esbuild) que o `--frozen-lockfile` valida contra o lock. Sem ele o
# build falha com ERR_PNPM_LOCKFILE_CONFIG_MISMATCH (override no lock sem config).
# O pnpm (desde o 11) ignora package.json#pnpm.overrides quando há pnpm-workspace.yaml.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# --frozen-lockfile (ADR-0011) + --ignore-scripts (zero allowlist necessária
# após remoção de better-sqlite3 — `mysql2` e `drizzle-orm` são JS puros).
# Cache mount do BuildKit acelera builds repetidos em CI.
# `--store-dir` explícito: no pnpm 12, quando nenhum diretório acima do projeto aceita hardlink
# (o cache mount é outro filesystem), o store padrão cai em `node_modules/.pnpm-store` — e iria
# para dentro da imagem em vez de ficar no cache.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install \
      --store-dir=/root/.local/share/pnpm/store \
      --frozen-lockfile \
      --prod \
      --ignore-scripts

# ────────────────────────────────────────────────────────────────────────────
# Stage 3 — runtime
# Imagem final: Bun + tini + node_modules + src + external. Non-root, signal-safe.
# glibc nativa — sem shim de compatibilidade necessário.
# ────────────────────────────────────────────────────────────────────────────
FROM base AS runtime

# OCI labels para descoberta/auditoria — usados por scanners (Docker Scout,
# Trivy, Snyk) e registries (Harbor, GitHub Container Registry).
LABEL org.opencontainers.image.title="core-api" \
      org.opencontainers.image.description="ERP Bem Comum — Modular Monolith. Fase 1: módulo Contracts." \
      org.opencontainers.image.vendor="Envolve / Bem Comum" \
      org.opencontainers.image.source="https://github.com/envolve/bem-comum-core-api" \
      org.opencontainers.image.licenses="proprietary" \
      org.opencontainers.image.base.name="docker.io/oven/bun:1.5.0-slim"

# `NODE_ENV` é lido pela aplicação e pelas bibliotecas. O Bun lê source map sem flag.
ENV NODE_ENV=production

# Copia node_modules do estágio deps.
COPY --from=deps /app/node_modules ./node_modules
# pnpm-workspace.yaml também no runtime: `pnpm <script>` (ex.: `pnpm job:auth:sync-permissions`
# no deploy) roda o deps-status-check do pnpm, que revalida `overrides` (esbuild) contra o lock.
# Sem o workspace aqui, `overrides` fica vazio vs. lock → ERR_PNPM_LOCKFILE_CONFIG_MISMATCH.
# (O exemplo era `pnpm seed:admin` — comando que não existe na imagem, já que `scripts/` não é
# copiado. Era o sintoma do #462: a intenção estava documentada e quebrada.)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Código de produção. `tsconfig.json` fica pra suportar tooling; os configs do
# drizzle-kit (dev-only, devDependency) vivem em db/drizzle/ e não vão pro runtime.
COPY src ./src
COPY external ./external
# O `bunfig.toml` desliga o carregamento automático de `.env` (ADR-0084 §4).
COPY tsconfig.json bunfig.toml ./

# Usuário não-root com UID explícito (estabilidade entre rebuilds — Docker
# Building best practices §USER). Sintaxe Debian: groupadd/useradd.
# UID/GID 10001 fora do range padrão Debian para evitar conflito.
ARG APP_UID=10001
ARG APP_GID=10001
RUN groupadd -r app --gid ${APP_GID} \
 && useradd -r -g app --uid ${APP_UID} -d /app -s /sbin/nologin app \
 && chown -R app:app /app
USER app:app

# Sinal de parada limpa. O servidor responde a SIGTERM via `process.on('SIGTERM')`.
STOPSIGNAL SIGTERM

# HTTP-first (ADR-0037): a borda primária é o servidor HTTP (`src/server.ts`).
# Endpoint /health: src/shared/http/app.ts:185 → retorna {"status":"ok"}.
# Porta: DEFAULT_PORT=3000 (src/shared/http/config.ts); override via env PORT.
# Probe via bun (fetch global) — a imagem base NÃO tem
# curl nem wget, então `CMD wget ...` seria exit 127. O probe é puro runtime.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:3000/health').then(r=>{process.exit(r.ok?0:1)}).catch(()=>process.exit(1))"

# `tini` como PID 1, depois `bun` executando o `.ts` direto.
# ENTRYPOINT é o binário do Bun direto (sem shell) — encaminha sinais corretamente sem shell-trap.
#
# CLI-RETIRE-EMBEDDED (ADR-0037): a CLI embutida foi removida; o entrypoint é o servidor HTTP.
# O worker de outbox roda em processo dedicado: `bun src/modules/contracts/worker/run.ts`
# (override do command no orquestrador / `pnpm run worker:outbox`).
ENTRYPOINT ["tini", "--", "bun", "src/server.ts"]
