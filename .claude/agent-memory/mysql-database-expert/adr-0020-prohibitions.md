---
name: adr-0020-prohibitions
description: ADR-0020 (§"Continuam proibidas") proíbe stored procedures, triggers e eventos agendados MySQL — lógica de negócio vive no TS; qualquer desvio exige novo ADR
metadata:
  type: project
---

O ADR-0020, na lista "❌ Continuam proibidas" da §"Lista normativa atualizada", é explícito: "Stored procedures / triggers / eventos agendados — Lógica de negócio vive no código TS, não no SGBD (regra invariante do `CLAUDE.md`). Stored proc é 'mágica invisível, impossível de testar' — anti-padrão da skill `database-engineer` §10."

**Why:** a regra não é de paridade de dialeto (o ADR-0018 era assim). É uma posição arquitetural sobre onde a lógica vive — no domínio TS, não no SGBD. Isso torna qualquer `CREATE EVENT` MySQL uma violação imediata do ADR.

**How to apply:** ao avaliar hipóteses de "fazer no banco" (UPDATE direto, MySQL Event), o ponto de partida é que qualquer lógica de negócio embutida no SGBD viola o ADR-0020 e exige novo ADR para ser considerada. Apresente essas hipóteses como "tecnicamente possível mas bloqueado pelo ADR" antes de detalhar prós e contras.
