---
name: feedback-late-round-defer-type-refactor
description: Na reta final de uma revisão, adiar refactor de tipo público (mesmo comprovadamente gratuito no compilador) para issue de follow-up é a decisão certa quando o achado é defensivo
metadata:
  type: feedback
---

Quando um achado de revisão é **defensivo** (fecha estado impossível, endurece contrato) e não corrige
bug ativo, e a revisão está na **última rodada antes de escalar ao humano**, a decisão correta é
**issue de follow-up**, não aplicar agora — mesmo quando o probe já provou que o refactor compila sem
mudar o corpo das funções.

Caso que fixou a regra (#368): provei com `@ts-expect-error` que transformar um tipo de veredito em
union discriminada por `status` era gratuito (zero mudança nos literais de retorno). O coordenador
adiou porque o tipo tinha dezenas de testes e um consumidor fora do TypeScript. **Endossei o
adiamento.**

**Why:** "o refactor é gratuito no compilador" ≠ "o refactor é gratuito na rodada". O custo real de
uma rodada tardia é o risco de introduzir regressão sem rodada sobrando para detectá-la — e um achado
defensivo, por definição, não está causando dano hoje. A prioridade da rodada tardia é o achado com
dano ativo comprovado.

**How to apply:** ao classificar achados numa revisão, separar explicitamente **"dano ativo hoje"** de
**"endurecimento de contrato"**, e dizer qual entra na rodada corrente. Se o coordenador adiar um
endurecimento, endossar em vez de reinsistir — e registrar o achado na issue com o probe que o
sustenta, para não ser redescoberto do zero. Ver [[feedback-prove-green-by-merit]] para o formato do
probe.
