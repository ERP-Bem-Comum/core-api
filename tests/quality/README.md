[← Voltar para tests](../)

# `tests/quality/` — o quanto a suíte realmente protege

Teste verde não diz se o teste presta. Esta pasta mede isso: **injeta defeitos realistas no código
e conta quantos a suíte pega**. A métrica é a **taxa de detecção de falha (TDF)**.

## Como medir

```bash
MYSQL_PORT=3307 perl scripts/quality/fault-inject.pl \
  --catalog tests/quality/faults-e2e.pl --smoke auth --run 'perl scripts/e2e/auth.pl'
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
