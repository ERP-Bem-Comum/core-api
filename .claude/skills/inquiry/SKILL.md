---
name: inquiry
description: Consultar ou abrir uma inquiry, o acervo de investigações técnicas em handbook/inquiries/. Use antes de pesquisar do zero uma decisão técnica, quando doc e código divergem ou quando é preciso pesar alternativas. Não é para bug (issue-report).
---

# inquiry — o acervo de investigação do core-api

Antes de pesquisar qualquer decisão técnica, **verifique se ela já foi investigada**: muita pergunta que parece nova já tem resposta com evidência no acervo. O índice, com estado e o que cada inquiry espera, é `handbook/inquiries/INDEX.md` — leia-o em vez de supor quantas existem ou quais estão abertas.

## Consultar

```bash
grep -ril "<termo>" handbook/inquiries/0*.md
grep -l "^state: open" handbook/inquiries/0*.md
grep -l "^state: blocked" handbook/inquiries/0*.md
```

O frontmatter de cada inquiry é a fonte de verdade do estado; o `INDEX.md` é derivado dele.

## Os estados

| Estado | Significa | Quem destrava |
| :-- | :-- | :-- |
| `open` | investigação em curso | quem trabalha nela |
| `blocked` | espera terceiro (banco, upstream, P.O.) | o terceiro |
| `decided` | respondida — o que sobrou virou ADR ou issue | ninguém; está fechada |
| `deferred` | adiar foi a decisão, com gatilho declarado | o gatilho |
| `superseded` | revisada por outra inquiry | — |

`tests/cleanup/inquiry-hygiene.test.ts` trava estado inválido e índice fora de sincronia.

## Como o acervo se relaciona com o resto

| Artefato | Captura | Mutável? |
| :-- | :-- | :-- |
| `handbook/architecture/adr/` | a decisão tomada e seu porquê | **não** — supersede-se com ADR novo |
| `handbook/inquiries/` | o raciocínio até a decisão | sim, enquanto investiga |
| `handbook/specs/` | o que foi especificado por feature | histórico, congelado |
| `.claude/rules/` · `CLAUDE.md` | a instrução vigente | sim |

Inquiry decidida que virou norma aponta para o ADR que gerou. A inquiry guarda o caminho; o ADR guarda o destino. Nada do acervo vira premissa sem conferir no código (`handbook/` é acervo, não norma — ver `CLAUDE.md`).

## Abrir uma nova

Copie `handbook/inquiries/_template.md`, pegue o próximo número livre e preencha o frontmatter. O `INDEX.md` é regenerado pelo hook `regen-inquiry-index.pl` ao escrever a inquiry (ou à mão, por `pnpm run docs:index`); não o edite.

**Abra** quando houver dúvida arquitetural que exige pesquisa antes de decidir, doc oficial divergente da implementação, duas ou mais alternativas a pesar, ou uma decisão que alguém vai precisar entender depois.

**Não abra** para bug ou ticket operacional ([`issue-report`](../issue-report/SKILL.md)), regra de negócio com a P.O. (`handbook/domain_questions/`) nem decisão já estável (ADR direto).

## Duas disciplinas que o acervo cobra

**Insumo externo é conferido antes de virar registro.** Texto de terceiro — documento da P.O., artigo, outro artefato do repositório — é verificado alegação por alegação contra o código e contra a fonte primária. Texto que cita arquivo e linha não pede confiança: pede conferência.

**Saída pendente vira issue, não fica no documento.** Inquiry `decided` com checkbox aberto é decisão que ninguém executou se passando por trabalho concluído. Ao fechar, converta o que sobrou em issue e deixe o link.
