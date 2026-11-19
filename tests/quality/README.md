[← Voltar para tests](../)

# `tests/quality/` — o quanto a suíte realmente protege

Teste verde não diz se o teste presta. Esta pasta mede isso com duas réguas, a partir de edições
reais no código:

- **Sensibilidade** — a edição introduz um defeito; a suíte tem que falhar (`PEGOU`). É a **taxa de
  detecção de falha (TDF)**.
- **Fragilidade** — a edição é uma reescrita que não muda comportamento (`expect => 'pass'`); a
  suíte tem que passar (`TOLEROU`). Se falha, é **alarme falso**: o teste trava refatoração legítima
  e ensina o time a ignorar vermelho.

## Como medir

```bash
# E2E (um smoke):
MYSQL_PORT=3307 perl scripts/quality/fault-inject.pl \
  --catalog tests/quality/faults-e2e.pl --smoke auth --run 'perl scripts/e2e/auth.pl'

# gates estruturais (todos, um por vez — {smoke} vira o nome do gate):
perl scripts/quality/fault-inject.pl --catalog tests/quality/faults-gates.pl \
  --run 'node --enable-source-maps --test tests/cleanup/{smoke}.test.ts'
```

O harness roda a suíte **sem defeito** primeiro — se ela já falha limpa, nenhum número depois
significa algo, e ele para. Depois, para cada defeito do catálogo: aplica a edição, roda, restaura o
arquivo e registra `PEGOU` (a suíte falhou) ou `ESCAPOU` (passou com o defeito dentro). Resultado em
`.tmp/quality/<data>-<smoke>-<label>/result.json`.

`MYSQL_PORT` só é preciso quando a 3306 do host está ocupada (MySQL/MariaDB local). `E2E_SMOKE`
troca o arquivo do smoke — é como duas implementações são comparadas contra o mesmo catálogo.

## Regras do catálogo

- **Um defeito = uma edição pequena e realista**, visível a um cliente HTTP. O `find` precisa casar
  exatamente uma vez — refatoração que o quebra vira `INVÁLIDO`, nunca no-op silencioso.
- **`blocked`**: nenhum teste PODE pegar no estado atual do código. Listado, fora da conta.
- **`equivalent`**: o comportamento observável não muda (outra camada garante). Medido, não suposto.
  Listado, fora da conta.

## Placar

### E2E — 2026-11-19

Mesmo catálogo (`faults-e2e.pl`), mesmo orquestrador, MySQL 8.4 efêmero.

| Smoke         | Antes (`.e2e.ts`, node:test)        | Depois (`.e2e.pl`, caixa-preta) |
| :------------ | :---------------------------------- | :------------------------------ |
| auth          | **4/8 = 50%**                       | **8/8 = 100%**                  |
| contracts     | **inválido** — vermelho sem defeito | **2/2 = 100%**                  |
| collaborators | **inválido** — vermelho sem defeito | **4/4 = 100%**                  |

Fora da conta: 4 `blocked` (permissão — RBAC fixado em bypass em `src/server.ts`, #634) e
2 `equivalent` (duplicidade — o UNIQUE do banco devolve o mesmo 409 pelo adapter).

**O que o smoke antigo de auth deixava passar:** login com senha errada, rota autenticada aceitando
token inválido, replay de refresh sem revogar a cadeia (roubo de sessão) e política de senha
afrouxada.

**Por que os antigos de contracts e collaborators eram inválidos:** quebrados no HEAD sem que nada
avisasse, porque e2e não roda no gate. O de auth nem subia o servidor (faltavam `S3_*` e
`VAN_S3_*`, obrigatórias desde o ADR-0068); o de contracts criava contrato sem `contractor`, campo
obrigatório desde a FR-001, então o caminho de criação nunca era exercitado; e os dois falham no 403
desde que o RBAC foi fixado em bypass. Os orquestradores passaram a derivar o ambiente do
`.env.example` gerado — variável obrigatória nova não derruba mais os smokes em silêncio.

### Gates estruturais, grupo A (arquitetura e segurança) — 2026-11-19, linha de base

31 gates de `tests/cleanup/`, 110 sondas (`faults-gates.pl`). A sonda S1 de cada gate é a violação
"de livro"; as demais foram escolhidas por parecerem furo — por isso o número agregado precisa ser
lido decomposto:

| Régua                                      | Resultado                                |
| :----------------------------------------- | :--------------------------------------- |
| Violação óbvia (S1)                        | **31/31 pegas** — todo gate faz o básico |
| Variação plausível da mesma violação (S2+) | **4/54 pegas (7%)**                      |
| Reescrita inofensiva (F)                   | **23/25 alarmes falsos (92%)**           |

**Causa comum.** Os gates leem código como texto linha a linha (`tests/support/source-scan.ts`):
`importSpecifiers` acha `from '…'` por regex — não vê `import()` dinâmico, não resolve caminho
relativo, lê comentário como import; `filesUsing` casa palavra na linha — não distingue `throw` de
`'no-throw'` numa string, nem código de comentário no fim da linha. Quase todo alarme falso é
comentário, string ou comentário SQL citando a própria regra.

**Escapes que importam:** senha em connection string e chave privada em string de uma linha
(`no-versioned-credentials`); convênio em campo `convenio:` e em golden JSON
(`bank-fixture-masking`); a volta exata do #824 — `NOT EXISTS` sem filtro por consumidor
(`outbox-claim-per-consumer`); rota exigindo permissão inexistente no catálogo
(`permission-catalog-covers-modules`); import cross-módulo por caminho relativo
(`module-boundary`). O detalhe por sonda está nos lotes de `gates/`.
