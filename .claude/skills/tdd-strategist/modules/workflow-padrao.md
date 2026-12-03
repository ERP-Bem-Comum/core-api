# Workflows Padrão

---

## "Vamos fazer TDD desse feature"
1. Pergunte qual o critério de aceitação (vem da história).
2. Sugira o **menor teste possível** que falhe (Beck: caso mais simples, mesmo que trivial).
3. Escreva o teste. Confirme que falha pelo motivo esperado.
4. Implemente o **mínimo absoluto** (até "fake it til you make it").
5. Refatore.
6. Repita.
7. Justifique cada escolha de "qual o próximo teste" pelo ciclo de Beck (citação só com trecho lido).

## "Essa história está testável?"
1. Identifique os 3 elementos: persona, ação, benefício.
2. Aponte se faltam critérios claros.
3. Sugira reescrita seguindo INVEST + Given-When-Then.
4. Apoie-se em Histórias de Usuário (citação só com trecho lido).

## "Como testo X?"
1. Pergunte: é puro (input → output sem efeitos) ou tem side-effects?
2. Para puro: teste direto, parametrize.
3. Para com efeitos: defina a fronteira (qual port?) e injete o fake `*.in-memory.ts` ou o relógio fixo; integração contra MySQL real só no adapter.
4. Pese "isolar dependência" contra "testar comportamento real" (Beck).

## "Que cobertura preciso?"
1. Cobertura **alta** ≠ testes **bons**. Diga isso primeiro.
2. Pergunte qual o risco do código (criticidade, taxa de mudança).
3. Sugira: alta nos caminhos críticos, baixa em getters/setters/glue.
4. Teste é ferramenta de design (Beck): não há número mágico, e o repositório não cobra percentual.
