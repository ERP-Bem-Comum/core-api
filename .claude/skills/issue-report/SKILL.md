---
name: issue-report
description: Registra um achado fora do escopo atual (bug, gap de contrato, débito, smell, risco de segurança) como GitHub Issue padronizada, testável e sem duplicata. Use em vez de consertar na hora ou perder o achado.
---

# issue-report — registrar um achado como GitHub Issue testável

O melhor detector de problema do projeto é o próprio agente, codando. Esta skill captura o achado no momento certo, com qualidade para outro agente consertar sem reabrir a investigação, sem duplicar e sem virar scope-creep. O destino é GitHub Issues do `ERP-Bem-Comum/core-api` ([ADR-0040](../../../handbook/architecture/adr/0040-agent-findings-as-github-issues.md)).

## Quando usar

- **Use** ao achar um problema **fora do escopo da tarefa atual** e decidir **não consertar agora** (anti-padrão nº 7 do `CLAUDE.md`).
- **Não use** para o trabalho corrente nem para algo que você vai consertar nos próximos minutos.
- **Não abra** se não conseguir escrever **critério de aceite testável**: o problema ainda não está entendido; investigue mais.

## Por que o template é assim

Critério de aceite é o que dá testabilidade a um requisito (o "T" do INVEST, em _Histórias de Usuário_), e a interpretação de um requisito precisa ser a mesma para quem quer que o leia. Daí as três exigências: **(1)** problema numa frase sem ambiguidade; **(2)** critério **Dado/Quando/Então** com exemplo concreto e **caminho de erro** (slug ou status); **(3)** Definition of Done amarrada ao gate de qualidade do `CLAUDE.md`.

## Procedimento

### 0. Confirme que entende o problema

Você consegue escrever ao menos um critério de aceite que um teste confirmaria? Se não, investigue mais. Não abra issue de palpite.

### 1. Defina a `dedup-key` e procure duplicata

A `dedup-key` é estável: `<modulo>:<area>:<slug-curto>` (ex.: `contracts:create:program-id`).

```bash
gh issue list --repo ERP-Bem-Comum/core-api --state all --search "<slug-ou-termos>" \
  --json number,title,state,body --limit 20
```

- **Aberta com a mesma `dedup-key`** → não duplique; comente o novo contexto: `gh issue comment <n> --body "Reincidência em <contexto>: <detalhe>."`
- **Fechada e o problema voltou** → `gh issue reopen <n>` e comente a evidência da regressão.
- **Nada parecido** → crie.

### 2. Garanta as labels (só na primeira vez)

```bash
for l in "agent-found:0e8a16:Achado por agente IA" "needs-triage:fbca04:Aguardando triagem" \
         "bug:d73a4a:Defeito" "gap-contrato:1d76db:Lacuna de contrato API" "smell:cfd3d7:Code smell" \
         "debito-tecnico:c5def5:Dívida técnica" "seguranca:b60205:Risco de segurança"; do
  IFS=: read -r name color desc <<< "$l"
  gh label create "$name" --color "$color" --description "$desc" --force --repo ERP-Bem-Comum/core-api
done
```

### 3. Preencha o template e crie a issue

Copie `.github/ISSUE_TEMPLATE/agent-finding.md`, preencha **todas** as seções e grave o corpo num arquivo **no scratchpad da sessão**, nunca no repositório nem num caminho fixo de temporário (regra do `.claude/settings.json`):

```bash
gh issue create --repo ERP-Bem-Comum/core-api \
  --title "[<modulo>] <resumo imperativo>" \
  --body-file "<scratchpad>/issue-<dedup-key>.md" \
  --label "agent-found,needs-triage,<tipo>"
```

O título leva o prefixo `[<modulo>]`. O corpo **MUST** conter a linha `dedup-key: <key>` (vem do template): é o que a busca do passo 1 encontra da próxima vez.

**Repositório público.** Corpo, título e comentário não repetem dado real de cadastro (convênio, conta, agência, documento) nem segredo — ver anti-padrão nº 9 do `CLAUDE.md`. Descreva o defeito pela forma, não pelo valor.

### 4. Reporte ao usuário

Devolva número e URL da issue (ou "atualizei a #N existente") e uma frase do que foi registrado. Volte à tarefa original: o achado não se conserta agora, a menos que o usuário peça.

## Checklist da issue

- [ ] Título `[<modulo>] <verbo + objeto>` — específico, não "erro no contrato".
- [ ] Problema numa frase sem ambiguidade, com arquivo e símbolo.
- [ ] Causa-raiz (não sintoma), regra ou ADR violado e impacto.
- [ ] Ao menos um critério **Dado/Quando/Então** testável, **com caminho de erro**.
- [ ] Definition of Done com o gate: `typecheck` + `format:check` + `lint` + `test`.
- [ ] `dedup-key` presente; busca de duplicata feita.
